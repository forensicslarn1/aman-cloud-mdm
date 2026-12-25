package com.aman.mdm.agent.policy

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log
import com.aman.mdm.agent.storage.SecureStorage
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Downloads APKs over HTTPS, verifies lowercase SHA-256 digest strictly,
 * and invokes silent PackageInstaller installation (requires Device Owner).
 */
class ApkInstaller(private val context: Context) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()

    fun installFromUrl(apkUrl: String, expectedSha256: String): Boolean {
        if (!apkUrl.startsWith("https://", ignoreCase = true)) {
            Log.e(TAG, "Refusing non-HTTPS APK URL: $apkUrl")
            return false
        }

        val normalizedExpected = expectedSha256.trim().lowercase()
        if (normalizedExpected.length != 64) {
            Log.e(TAG, "Invalid expected SHA-256 digest length")
            return false
        }

        val reqBuilder = Request.Builder().url(apkUrl)
        SecureStorage.getDeviceToken(context)?.let { token ->
            reqBuilder.addHeader("Authorization", "Bearer $token")
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { response ->
                if (!response.isSuccessful) {
                    Log.e(TAG, "APK download failed with HTTP ${response.code}")
                    return false
                }
                val bytes = response.body?.bytes() ?: return false
                installFromBytes(bytes, normalizedExpected)
            }
        } catch (e: IOException) {
            Log.e(TAG, "Network error while downloading APK", e)
            false
        } catch (e: Exception) {
            Log.e(TAG, "Unexpected error while installing APK", e)
            false
        }
    }

    fun installFromBytes(apkBytes: ByteArray, expectedSha256: String): Boolean {
        val actualSha256 = sha256Hex(apkBytes)
        val normalizedExpected = expectedSha256.trim().lowercase()
        if (actualSha256 != normalizedExpected) {
            Log.e(TAG, "SHA-256 mismatch: expected=$normalizedExpected actual=$actualSha256")
            return false
        }

        return try {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            val sessionId = installer.createSession(params)
            installer.openSession(sessionId).use { session ->
                session.openWrite("base.apk", 0, apkBytes.size.toLong()).use { out ->
                    out.write(apkBytes)
                    session.fsync(out)
                }
                val intent = Intent(ACTION_INSTALL_RESULT).setPackage(context.packageName)
                val pendingIntent = PendingIntent.getBroadcast(
                    context,
                    sessionId,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                session.commit(pendingIntent.intentSender)
            }
            Log.i(TAG, "Silent APK install session committed (sha256=$actualSha256)")
            true
        } catch (e: Exception) {
            Log.e(TAG, "PackageInstaller commit failed", e)
            false
        }
    }

    private fun sha256Hex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val TAG = "ApkInstaller"
        const val ACTION_INSTALL_RESULT = "com.aman.mdm.agent.ACTION_INSTALL_RESULT"
    }
}
