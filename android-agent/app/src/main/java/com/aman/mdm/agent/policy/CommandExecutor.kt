package com.aman.mdm.agent.policy

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log

/**
 * CommandExecutor handles real DevicePolicyManager actions:
 * LOCK, REBOOT, SYNC_POLICY, WIPE
 */
class CommandExecutor(private val dpm: DevicePolicyManager,
                      private val adminComponent: ComponentName) {

    /** Lock the screen immediately */
    fun lockNow() {
        try {
            dpm.lockNow()
            Log.i("CommandExecutor", "Screen locked immediately")
        } catch (e: SecurityException) {
            Log.e("CommandExecutor", "No permission to lock screen", e)
        } catch (e: Exception) {
            Log.e("CommandExecutor", "Failed to lock screen", e)
        }
    }

    /** Reboot the device (requires Device Owner) */
    fun reboot() {
        try {
            val powerMgr = PowerManager.from(dpm.context)
                ?: throw IllegalStateException("PowerManager not available")
            powerMgr.reboot(null, null, 0)
            Log.i("CommandExecutor", "Reboot command issued")
        } catch (e: SecurityException) {
            Log.e("CommandExecutor", "No permission to reboot device", e)
        } catch (e: Exception) {
            Log.e("CommandExecutor", "Failed to reboot device", e)
        }
    }

    /** Sync policy - re-apply the current policy payload */
    fun syncPolicy(payload: Map<String, Any?>) {
        try {
            val enforcer = PolicyEnforcer(dpm.context, dpm, adminComponent)
            enforcer.applyPolicy(payload)
            Log.i("CommandExecutor", "Policy synced and applied")
        } catch (e: Exception) {
            Log.e("CommandExecutor", "Failed to sync policy", e)
        }
    }

    /** Wipe the device (factory reset via DPC) */
    fun wipeData() {
        try {
            dpm.wipeData()
            Log.i("CommandExecutor", "Device wipe initiated")
        } catch (e: SecurityException) {
            Log.e("CommandExecutor", "No permission to wipe data", e)
        } catch (e: Exception) {
            Log.e("CommandExecutor", "Failed to wipe device", e)
        }
    }
}