package com.aman.mdm.agent.policy

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.media.AudioManager
import android.os.UserManager
import android.util.Log
import com.aman.mdm.agent.storage.SecureStorage

/**
 * Real DevicePolicyManager restrictions with safe exception handling.
 * Maps backend policy payload flags to concrete DPC restrictions.
 */
class PolicyEnforcer(
    private val ctx: Context,
    private val dpm: DevicePolicyManager,
    private val adminComponent: ComponentName
) {

    val appliedPolicyVersion: Int
        get() = SecureStorage.getAppliedPolicyVersion(ctx) ?: 0

    fun setAppliedPolicyVersion(version: Int) {
        SecureStorage.setAppliedPolicyVersion(ctx, version)
    }

    /** Apply all restrictions from the active policy payload */
    fun applyPolicy(payload: Map<String, Any?>, version: Int? = null) {
        if (payload.isEmpty()) {
            Log.w(TAG, "Empty policy payload, nothing to apply")
            return
        }

        try {
            if (payload["restrict_installations"] == true) {
                restrictInstallations(true)
            } else if (payload.containsKey("restrict_installations")) {
                restrictInstallations(false)
            }

            if (payload["disable_camera"] == true) {
                setCameraDisabled(true)
            } else if (payload.containsKey("disable_camera")) {
                setCameraDisabled(false)
            }

            if (payload["force_silent"] == true) {
                forceSilentMode()
            }

            if (payload["force_password"] == true) {
                forcePasswordPolicy(payload)
            }

            if (payload["block_internet"] == true) {
                Log.d(TAG, "block_internet flag received (full blocking requires VPN/firewall service)")
            }

            if (version != null) {
                setAppliedPolicyVersion(version)
            }

            Log.i(TAG, "Policy applied successfully (version $appliedPolicyVersion)")
        } catch (e: SecurityException) {
            Log.e(TAG, "Security exception applying policy", e)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to apply policy", e)
        }
    }

    /** Remove applied policy restrictions */
    fun removePolicy() {
        setCameraDisabled(false)
        restrictInstallations(false)
        try {
            dpm.setPasswordQuality(adminComponent, DevicePolicyManager.PASSWORD_QUALITY_UNSPECIFIED)
        } catch (e: Exception) {
            Log.w(TAG, "Could not reset password quality", e)
        }
        Log.i(TAG, "Policy restrictions removed")
    }

    private fun restrictInstallations(blocked: Boolean) {
        try {
            if (blocked) {
                dpm.addUserRestriction(adminComponent, UserManager.DISALLOW_INSTALL_APPS)
                Log.d(TAG, "App installations blocked")
            } else {
                dpm.clearUserRestriction(adminComponent, UserManager.DISALLOW_INSTALL_APPS)
                Log.d(TAG, "App installations allowed")
            }
        } catch (e: SecurityException) {
            Log.w(TAG, "No permission to update install restriction", e)
        }
    }

    private fun setCameraDisabled(disabled: Boolean) {
        try {
            dpm.setCameraDisabled(adminComponent, disabled)
            Log.d(TAG, "Camera disabled=$disabled")
        } catch (e: SecurityException) {
            Log.w(TAG, "No permission to update camera restriction", e)
        }
    }

    private fun forceSilentMode() {
        try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            am.ringerMode = AudioManager.RINGER_MODE_SILENT
            Log.d(TAG, "Ringer mode set to silent")
        } catch (e: Exception) {
            Log.w(TAG, "Could not set silent mode", e)
        }
    }

    @Suppress("DEPRECATION")
    private fun forcePasswordPolicy(payload: Map<String, Any?>) {
        try {
            val minLen = (payload["password_min_length"] as? Number)?.toInt() ?: 4
            val minUpper = (payload["password_min_uppercase"] as? Number)?.toInt() ?: 1
            val minLower = (payload["password_min_lowercase"] as? Number)?.toInt() ?: 1
            val minNumeric = (payload["password_min_numeric"] as? Number)?.toInt() ?: 1
            val expiryDays = (payload["password_expiry_days"] as? Number)?.toLong() ?: 90L

            dpm.setPasswordQuality(adminComponent, DevicePolicyManager.PASSWORD_QUALITY_ALPHANUMERIC)
            dpm.setPasswordMinimumLength(adminComponent, minLen)
            dpm.setPasswordMinimumUpperCase(adminComponent, minUpper)
            dpm.setPasswordMinimumLowerCase(adminComponent, minLower)
            dpm.setPasswordMinimumNumeric(adminComponent, minNumeric)
            dpm.setPasswordExpirationTimeout(adminComponent, expiryDays * 24L * 60L * 60L * 1000L)
            Log.d(TAG, "Password policy enforced")
        } catch (e: SecurityException) {
            Log.w(TAG, "No permission to set password policy", e)
        }
    }

    companion object {
        private const val TAG = "PolicyEnforcer"
    }
}
