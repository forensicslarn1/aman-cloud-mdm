package com.aman.mdm.agent.admin

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Device Owner administration receiver.
 * Handles device administration events and provides methods for policy enforcement.
 */
class AmanDeviceAdminReceiver : DeviceAdminReceiver() {

    private lateinit var dpm: DevicePolicyManager
    private lateinit var appContext: Context

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        appContext = context.applicationContext
        dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        Log.i("AmanDPC", "Device Admin enabled - Device Owner active")
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
        return "Disabling Aman MDM administrator is restricted while Device Owner is active."
    }

    override fun onDisabled(context: Context, intent: Intent) {
        super.onDisabled(context, intent)
        Log.w("AmanDPC", "Device Admin disabled")
    }

    /** Check if Device Owner is active */
    fun isDeviceOwnerActive(): Boolean {
        if (!::dpm.isInitialized || !::appContext.isInitialized) return false
        return dpm.isDeviceOwnerApp(appContext.packageName)
    }

    /** Get the DevicePolicyManager instance */
    fun getDevicePolicyManager(): DevicePolicyManager {
        return dpm
    }
}
