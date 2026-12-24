package com.aman.mdm.agent.work

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.aman.mdm.agent.network.MdmApiClient.ApiResponse
import com.aman.mdm.agent.storage.SecureStorage

/**
 * 15-min periodic sync worker that fetches policy and sends reports.
 * Runs via WorkManager tied to BOOT_COMPLETED.
 */
class MdmSyncWorker(appContext: Context, workerParams: WorkerParameters)
    : Worker(appContext, workerParams) {

    private val apiClient = MdmApiClient(appContext)
    private val storage = SecureStorage()

    override fun doWork(): Result {
        try {
            // Fetch policy sync
            val syncResult = apiClient.sync()
            when (syncResult) {
                is MdmApiClient.ApiResponse.ApiResponseSuccess -> {
                    val syncData = syncResult.data as MdmApiClient.SyncResponse
                    // Report sync state
                    reportSyncCompleted(syncData.serverTime)
                    
                    // Apply policy if we have one
                    if (syncData.policy?.isActive == true) {
                        val payload = syncData.policy.payload
                        if (!payload.isEmpty()) {
                            val dpm = appContext.getSystemService(
                                android.content.Context.DEVICE_POLICY_SERVICE
                            ) as DevicePolicyManager
                            val admin = android.content.ComponentName(
                                appContext,
                                AmanDeviceAdminReceiver::class.java
                            )
                            PolicyEnforcer(appContext, dpm, admin).applyPolicy(payload)
                        }
                    }
                    
                    Result.success()
                }
                is MdmApiClient.ApiResponse.ApiResponseError -> {
                    Log.e("MdmSyncWorker", "Sync failed: ${syncResult.message}")
                    Result.failure()
                }
            }
        } catch (e: Exception) {
            Log.e("MdmSyncWorker", "Sync worker exception", e)
            Result.failure()
        }
    }

    private fun reportSyncCompleted(serverTime: String) {
        val batteryLevel = getBatteryLevel()
        val isCharging = isDeviceCharging()
        val deviceToken = storage.getDeviceToken(appContext)

        deviceToken?.let { token ->
            apiClient.report(
                batteryLevel = batteryLevel,
                isCharging = isCharging,
                androidVersion = android.os.Build.VERSION.RELEASE,
                apiLevel = android.os.Build.VERSION.SDK_INT,
                agentVersion = "1.0.0",
                appliedPolicyVersion = SecureStorage().getAppliedPolicyVersion(appContext) ?: 0,
                commandResults = emptyList() // Would have real command results
            ).also { reportResp ->
                Log.i("MdmSyncWorker", "Report sent: ${reportResp.data?.reportId ?: "unknown"}")
            }
        }
    }

    private fun getBatteryLevel(): Int {
        val intent = android.content.Intent(android.intent.ACTION_BATTERY_CHANGED)
        val ctx = applicationContext
        ctx.registerReceiver(null, intent)?.also { batteryIntent ->
            val level = batteryIntent.getIntExtra("level", -1)
            val scale = batteryIntent.getIntExtra("scale", -1)
            if (level >= 0 && scale > 0) {
                return ((level / scale) * 100).coerceIn(0, 100)
            }
        }
        return 50 // default
    }

    private fun isDeviceCharging(): Boolean {
        val intent = android.content.Intent(android.intent.ACTION_BATTERY_CHANGED)
        val ctx = applicationContext
        ctx.registerReceiver(null, intent)?.also { batteryIntent ->
            return batteryIntent.getIntExtra("status", -1) == android.content.BatteryManager.BATTERY_STATUS_CHARGING
        }
        return false
    }
}