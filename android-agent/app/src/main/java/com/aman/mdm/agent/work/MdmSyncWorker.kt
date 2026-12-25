package com.aman.mdm.agent.work

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.util.Log
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.aman.mdm.agent.admin.AmanDeviceAdminReceiver
import com.aman.mdm.agent.network.ApiResponse
import com.aman.mdm.agent.network.CommandResult
import com.aman.mdm.agent.network.MdmApiClient
import com.aman.mdm.agent.policy.CommandExecutor
import com.aman.mdm.agent.policy.PolicyEnforcer
import com.aman.mdm.agent.storage.SecureStorage

/**
 * 15-minute periodic sync worker that fetches policy, executes pending commands,
 * and reports device state back to Supabase Edge Functions.
 */
class MdmSyncWorker(
    private val appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    private val apiClient = MdmApiClient(appContext)

    override fun doWork(): Result {
        if (SecureStorage.getDeviceToken(appContext).isNullOrBlank() ||
            SecureStorage.getServerUrl(appContext).isNullOrBlank()
        ) {
            Log.w(TAG, "Device not enrolled yet; skipping sync")
            return Result.success()
        }

        return try {
            when (val syncResult = apiClient.sync()) {
                is ApiResponse.Success -> {
                    val syncData = syncResult.data
                    val dpm = appContext.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
                    val admin = ComponentName(appContext, AmanDeviceAdminReceiver::class.java)
                    val enforcer = PolicyEnforcer(appContext, dpm, admin)

                    if (syncData.policy?.isActive == true && syncData.policy.payload.isNotEmpty()) {
                        enforcer.applyPolicy(syncData.policy.payload, syncData.policy.version)
                    }

                    val executor = CommandExecutor(appContext, dpm, admin)
                    val commandResults = syncData.commands.map { cmd ->
                        val ok = when (cmd.commandType.uppercase()) {
                            "LOCK" -> executor.lockNow()
                            "REBOOT" -> executor.reboot()
                            "WIPE" -> executor.wipeData()
                            "SYNC_POLICY" -> {
                                val payload = syncData.policy?.payload ?: emptyMap()
                                executor.syncPolicy(payload, syncData.policy?.version)
                            }
                            else -> {
                                Log.w(TAG, "Unknown command type: ${cmd.commandType}")
                                false
                            }
                        }
                        CommandResult(
                            commandId = cmd.id,
                            status = if (ok) "succeeded" else "failed",
                            errorMessage = if (ok) null else "Command execution failed"
                        )
                    }

                    val reportResult = apiClient.report(
                        batteryLevel = getBatteryLevel(),
                        isCharging = isDeviceCharging(),
                        androidVersion = Build.VERSION.RELEASE,
                        apiLevel = Build.VERSION.SDK_INT,
                        agentVersion = "1.0",
                        appliedPolicyVersion = SecureStorage.getAppliedPolicyVersion(appContext) ?: 0,
                        commandResults = commandResults
                    )

                    when (reportResult) {
                        is ApiResponse.Success -> {
                            SecureStorage.setLastSyncAt(appContext, System.currentTimeMillis())
                            Log.i(TAG, "Report sent: ${reportResult.data.reportId}")
                        }
                        is ApiResponse.Error -> {
                            Log.w(TAG, "Report failed (${reportResult.statusCode}): ${reportResult.message}")
                        }
                    }

                    Result.success()
                }
                is ApiResponse.Error -> {
                    Log.e(TAG, "Sync failed (${syncResult.statusCode}): ${syncResult.message}")
                    Result.retry()
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Sync worker exception", e)
            Result.retry()
        }
    }

    private fun getBatteryLevel(): Int {
        val intent = appContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        return if (level >= 0 && scale > 0) {
            ((level.toFloat() / scale.toFloat()) * 100f).toInt().coerceIn(0, 100)
        } else {
            0
        }
    }

    private fun isDeviceCharging(): Boolean {
        val intent = appContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        return status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
    }

    companion object {
        private const val TAG = "MdmSyncWorker"
    }
}
