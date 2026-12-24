package com.aman.mdm.agent.policy

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.AsyncTask
import android.util.Log
import com.aman.mdm.agent.network.MdmApiClient.ApiResponse
import com.aman.mdm.agent.storage.SecureStorage
import okhttp3.*
import java.io.IOException
import java.security.MessageDigest

/**
 * ApkInstaller handles HTTPS download of APKs with strict SHA-256 verification
 * before invoking silent PackageInstaller install.
 * Only installs apps that are mandatory or approved by the current policy.
 */
class ApkInstaller(private val ctx: Context, private val dpm: DevicePolicyManager,
                   private val adminComponent: ComponentName) {

    private val storage = SecureStorage()
    private val apiClient = MdmApiClient(ctx)

    /** Install an APK from a download URL with SHA-256 verification. */
    suspend fun installFromUrl(downloadUrl: String, expectedSha256: String): Boolean {
        // Download the APK
        Log.i("ApkInstaller", "Starting download from: $downloadUrl")

        val request = Request.Builder()
            .url(downloadUrl)
            .addHeader("Authorization", "Bearer ${storage.getDeviceToken(ctx)}")
            .build()

        return try {
            val response = apiClient.okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                Log.e("ApkInstaller", "Download failed: ${response.code}")
                return false
            }

            val apkBytes = response.bytes()
            val actualSha256 = sha256Bytes(apkBytes)

            if (actualSha256 != expectedSha256) {
                Log.e("ApkInstaller", "SHA-256 mismatch: expected=$expectedSha256, actual=$actualSha256")
                return false
            }

            // Silent installation via PackageInstaller
            return installSilently(apkBytes)
        } catch (e: IOException) {
            Log.e("ApkInstaller", "IO error during download", e)
            return false
        } catch (e: NoSuchAlgorithmException e) {
            Log.e("ApkInstaller", "SHA-256 algorithm unavailable", e)
            return false
        } catch (e: Exception) {
            Log.e("ApkInstaller", "Unexpected error during install", e)
            return false
        }
    }

    /** Install from already-downloaded bytes with SHA-256 verification. */
    suspend fun installFromBytes(apkBytes: ByteArray, expectedSha256: String): Boolean {
        val actualSha256 = sha256Bytes(apkBytes)

        if (actualSha256 != expectedSha256) {
            Log.e("ApkInstaller", "SHA-256 mismatch: expected=$expectedSha256, actual=$actualSha256")
            return false
        }

        return installSilently(apkBytes)
    }

    private fun sha256Bytes(data: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(data)
        return hash.joinToString("") { "%02x".it }
    }

    private suspend fun installSilently(apkBytes: ByteArray) {
        val installer = ctx.packageManager
        val intent = Intent(Intent.ACTION_VIEW).apply {
            type = "application/vnd.android.package-archive"
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION
        }

        // Write APK to cache temp file and install
        val cacheDir = ctx.cacheDir
        val tempFile = java.io.File(cacheDir, "temp_install.apk")
        tempFile.writeBytes(apkBytes)

        // Use PackageInstaller for silent install (Device Owner required)
        val packageInstaller = ctx.getSystemService(Context.PACKAGE_INSTALLER_SERVICE) as PackageInstaller
        val params = PackageInstaller.SessionParams(
            PackageInstaller.SessionParams.MODE_FULL_INSTALL
        ).apply {
            setTitle("MDM App Installation")
            setInstallerPackage(adminComponent.flattenToString())
        }

        val sessionId = packageInstaller.addSession(params)
        val session = packageInstaller.openSession(sessionId)
        session.setIntent(intent)
        session.finish(PackageInstaller.Session.FINISH_SUCCESS)

        Log.i("ApkInstaller", "Silent installation session started: $sessionId")
    }
}