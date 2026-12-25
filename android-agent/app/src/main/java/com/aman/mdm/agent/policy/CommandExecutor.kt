package com.aman.mdm.agent.policy

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.util.Log

/**
 * Handles real DevicePolicyManager actions:
 * LOCK, REBOOT, SYNC_POLICY, WIPE
 */
class CommandExecutor(
    private val context: Context,
    private val dpm: DevicePolicyManager,
    private val adminComponent: ComponentName
) {

    /** Lock the screen immediately */
    fun lockNow(): Boolean {
        return try {
            dpm.lockNow()
            Log.i(TAG, "Screen locked immediately")
            true
        } catch (e: SecurityException) {
            Log.e(TAG, "No permission to lock screen", e)
            false
        } catch (e: Exception) {
            Log.e(TAG, "Failed to lock screen", e)
            false
        }
    }

    /** Reboot the device (requires Device Owner, API 24+) */
    fun reboot(): Boolean {
        return try {
            dpm.reboot(adminComponent)
            Log.i(TAG, "Reboot command issued")
            true
        } catch (e: SecurityException) {
            Log.e(TAG, "No permission to reboot device", e)
            false
        } catch (e: Exception) {
            Log.e(TAG, "Failed to reboot device", e)
            false
        }
    }

    /** Re-apply the current policy payload */
    fun syncPolicy(payload: Map<String, Any?>, version: Int? = null): Boolean {
        return try {
            val enforcer = PolicyEnforcer(context, dpm, adminComponent)
            enforcer.applyPolicy(payload, version)
            Log.i(TAG, "Policy synced and applied")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to sync policy", e)
            false
        }
    }

    /** Wipe the device (factory reset via DPC) */
    fun wipeData(): Boolean {
        return try {
            dpm.wipeData(0)
            Log.i(TAG, "Device wipe initiated")
            true
        } catch (e: SecurityException) {
            Log.e(TAG, "No permission to wipe data", e)
            false
        } catch (e: Exception) {
            Log.e(TAG, "Failed to wipe device", e)
            false
        }
    }

    companion object {
        private const val TAG = "CommandExecutor"
    }
}
