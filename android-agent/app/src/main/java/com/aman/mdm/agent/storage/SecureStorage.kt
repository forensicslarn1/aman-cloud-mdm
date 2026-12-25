package com.aman.mdm.agent.storage

import android.content.Context
import android.util.Log
import android.security.keystore.KeyGenParameterSpec
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.io.IOException
import java.security.KeyStoreException

/**
 * EncryptedSharedPreferences wrapper for storing sensitive device data.
 * Stores: server_url, device_id, device_token, applied_policy_version, last_sync_at.
 */
object SecureStorage {

    private const val PREFS_NAME = "com.aman.mdm.agent.preferences"

    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_DEVICE_ID = "device_id"
    private const val KEY_DEVICE_TOKEN = "device_token"
    private const val KEY_APPLIED_POLICY_VERSION = "applied_policy_version"
    private const val KEY_LAST_SYNC_AT = "last_sync_at"

    /**
     * Get the server URL from encrypted storage.
     */
    fun getServerUrl(context: Context): String? {
        return getString(context, KEY_SERVER_URL)
    }

    /**
     * Set the server URL in encrypted storage.
     */
    fun setServerUrl(context: Context, url: String) {
        putString(context, KEY_SERVER_URL, url)
    }

    /**
     * Get the device ID from encrypted storage.
     */
    fun getDeviceId(context: Context): String? {
        return getString(context, KEY_DEVICE_ID)
    }

    /**
     * Set the device ID in encrypted storage.
     */
    fun setDeviceId(context: Context, id: String) {
        putString(context, KEY_DEVICE_ID, id)
    }

    /**
     * Get the device registration token from encrypted storage.
     */
    fun getDeviceToken(context: Context): String? {
        return getString(context, KEY_DEVICE_TOKEN)
    }

    /**
     * Set the device registration token in encrypted storage.
     */
    fun setDeviceToken(context: Context, token: String) {
        putString(context, KEY_DEVICE_TOKEN, token)
    }

    /**
     * Get the applied policy version from encrypted storage.
     */
    fun getAppliedPolicyVersion(context: Context): Int? {
        return getInt(context, KEY_APPLIED_POLICY_VERSION)
    }

    /**
     * Set the applied policy version in encrypted storage.
     */
    fun setAppliedPolicyVersion(context: Context, version: Int) {
        putInt(context, KEY_APPLIED_POLICY_VERSION, version)
    }

    /**
     * Get the last sync timestamp from encrypted storage.
     */
    fun getLastSyncAt(context: Context): Long? {
        return getLong(context, KEY_LAST_SYNC_AT)
    }

    /**
     * Set the last sync timestamp in encrypted storage.
     */
    fun setLastSyncAt(context: Context, timestamp: Long) {
        putLong(context, KEY_LAST_SYNC_AT, timestamp)
    }

    private fun getString(context: Context, key: String): String? {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            return encryptedPrefs.getString(key, null)
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to read preference: $key", e)
            return null
        }
    }

    private fun putString(context: Context, key: String, value: String) {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            encryptedPrefs.edit().putString(key, value).apply()
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to write preference: $key", e)
        }
    }

    private fun getInt(context: Context, key: String): Int? {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            return encryptedPrefs.getInt(key, -1).also { v ->
                if (v == -1) null else v
            }
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to read int preference: $key", e)
            return null
        }
    }

    private fun putInt(context: Context, key: String, value: Int) {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            encryptedPrefs.edit().putInt(key, value).apply()
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to write int preference: $key", e)
        }
    }

    private fun getLong(context: Context, key: String): Long? {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            return encryptedPrefs.getLong(key, -1L).also { v ->
                if (v == -1L) null else v
            }
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to read long preference: $key", e)
            return null
        }
    }

    private fun putLong(context: Context, key: String, value: Long) {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val encryptedPrefs = EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            encryptedPrefs.edit().putLong(key, value).apply()
        } catch (e: Exception) {
            Log.e("SecureStorage", "Failed to write long preference: $key", e)
        }
    }
}