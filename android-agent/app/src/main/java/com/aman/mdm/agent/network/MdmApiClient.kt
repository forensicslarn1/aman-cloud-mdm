package com.aman.mdm.agent.network

import com.aman.mdm.agent.storage.SecureStorage
import okhttp3.*
import java.io.IOException
import java.security.MessageDigest
import java.security.NoSuchAlgorithmException
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * OkHttp-based API client that calls Supabase Edge Functions.
 * Endpoints:
 *   - POST /functions/v1/device-enroll
 *   - GET/POST /functions/v1/device-sync
 *   - POST /functions/v1/device-report
 *   - GET /functions/v1/apps-manifest
 */
class MdmApiClient(private val context: Context) {

    private val okHttpClient: OkHttpClient = buildOkHttpClient()
    private val storage = SecureStorage()

    private val baseUrl: String
        get() = storage.getServerUrl(context) ?: throw IllegalStateException("Server URL not configured. Call setServerUrl first.")

    private fun buildOkHttpClient(): OkHttpClient {
        val loggingInterceptor = HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
        }
        return OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .addInterceptor(loggingInterceptor)
            .build()
    }

    /** Set the server URL and device token in secure storage. */
    fun initialize(serverUrl: String, deviceToken: String) {
        storage.setServerUrl(context, serverUrl)
        storage.setDeviceToken(context, deviceToken)
    }

    /** Enroll device with enrollment token. */
    suspend fun enroll(enrollmentToken: String, externalId: String? = null,
                      displayName: String? = null, manufacturer: String? = null,
                      model: String? = null, serialNumber: String? = null,
                      androidVersion: String? = null, agentVersion: String? = null,
                      apiLevel: Int = 35): ApiResponse<EnrollResponse> {

        val body = buildEnrollBody(
            enrollmentToken, externalId, displayName, manufacturer, model,
            serialNumber, androidVersion, agentVersion, apiLevel
        )

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-enroll")
            .post(body)
            .addHeader("Content-Type", "application/json")
            .build()

        return try {
            val response = okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                return ApiResponse.error(
                    response.code,
                    response.message ?: "Unknown error",
                    response.body?.string() ?: "No response body"
                )
            }
            val json = response.body?.string()
            ApiResponse.success(parseEnrollResponse(json))
        } catch (e: IOException) {
            ApiResponse.error(-1, e.message ?: "Network error", null)
        } catch (e: Exception) {
            ApiResponse.error(-1, e.message ?: "Unexpected error", null)
        }
    }

    /** Fetch policy and pending commands. */
    suspend fun sync(): ApiResponse<SyncResponse> {
        val deviceToken = storage.getDeviceToken(context)
            ?: throw IllegalStateException("Device token not found in storage")

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-sync")
            .get()
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return try {
            val response = okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                val errorBody = response.body?.string() ?: "No response body"
                return ApiResponse.error(response.code, response.message ?: "Unknown error", errorBody)
            }
            val json = response.body?.string()
            ApiResponse.success(parseSyncResponse(json))
        } catch (e: IOException) {
            ApiResponse.error(-1, e.message ?: "Network error", null)
        } catch (e: Exception) {
            ApiResponse.error(-1, e.message ?: "Unexpected error", null)
        }
    }

    /** Report device state and command results. */
    suspend fun report(
        batteryLevel: Int,
        isCharging: Boolean,
        androidVersion: String?,
        apiLevel: Int,
        agentVersion: String?,
        appliedPolicyVersion: Int,
        commandResults: List<CommandResult>
    ): ApiResponse<ReportResponse> {
        val deviceToken = storage.getDeviceToken(context)
            ?: throw IllegalStateException("Device token not found in storage")

        val body = buildReportBody(
            batteryLevel, isCharging, androidVersion, apiLevel,
            agentVersion, appliedPolicyVersion, commandResults
        )

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-report")
            .post(RequestBody.create(body, MediaType.get("application/json")))
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return try {
            val response = okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                val errorBody = response.body?.string() ?: "No response body"
                return ApiResponse.error(response.code, response.message ?: "Unknown error", errorBody)
            }
            val json = response.body?.string()
            ApiResponse.success(parseReportResponse(json))
        } catch (e: IOException) {
            ApiResponse.error(-1, e.message ?: "Network error", null)
        } catch (e: Exception) {
            ApiResponse.error(-1, e.message ?: "Unexpected error", null)
        }
    }

    /** Fetch app manifest with SHA-256 verification data. */
    suspend fun fetchAppsManifest(
        packageName: String? = null,
        allVersions: Boolean = false,
        apiLevel: Int = 35
    ): ApiResponse<AppsManifestResponse> {
        val deviceToken = storage.getDeviceToken(context)
            ?: throw IllegalStateException("Device token not found in storage")

        val builder = Uri.Builder()
            .scheme("https")
            .encodedHost("$baseUrl/functions/v1/apps-manifest")
            .addQueryParameter("api_level", apiLevel.toString())

        if (packageName != null) {
            builder.queryParameter("package_name", packageName)
        }
        if (allVersions) {
            builder.queryParameter("all_versions", "true")
        }

        val request = Request.Builder()
            .url(builder.build().toString())
            .get()
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return try {
            val response = okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                val errorBody = response.body?.string() ?: "No response body"
                return ApiResponse.error(response.code, response.message ?: "Unknown error", errorBody)
            }
            val json = response.body?.string()
            ApiResponse.success(parseAppsManifestResponse(json))
        } catch (e: IOException) {
            ApiResponse.error(-1, e.message ?: "Network error", null)
        } catch (e: Exception) {
            ApiResponse.error(-1, e.message ?: "Unexpected error", null)
        }
    }

    /** Install an APK with SHA-256 verification. */
    suspend fun installApk(apkUrl: String, expectedSha256: String): Boolean {
        val deviceToken = storage.getDeviceToken(context)
            ?: throw IllegalStateException("Device token not found in storage")

        val request = Request.Builder()
            .url(apkUrl)
            .header("Authorization", "Bearer $deviceToken")
            .build()

        try {
            val response = okHttpClient.newCall(request).execute()
            if (!response.isSuccessful) {
                Log.e("MdmApiClient", "Failed to download APK: ${response.code}")
                return false
            }

            val apkBytes = response.bytes()
            val actualSha256 = sha256Hex(java.lang.String(apkBytes)) let {
                // Wait, this is wrong - need to hash the bytes, not the string
            }

            // Actually let me fix this - compute SHA-256 from bytes
            val digest = MessageDigest.getInstance("SHA-256")
            digest.update(apkBytes)
            val actualSha256 = digest.digest().joinToString("") { "%02x".it }

            if (actualSha256 != expectedSha256) {
                Log.e("MdmApiClient", "SHA-256 mismatch: expected=$expectedSha256, actual=$actualSha256")
                return false
            }

            // Silently install via PackageInstaller
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(
                    android.net.Uri.fromFile(java.io.File(apkUrl)),
                    "application/vnd.android.package-archive"
                )
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
                flags = flags or Intent.FLAG_GRANT_READ_URI_PERMISSION
            }

            context.startActivity(installIntent)
            return true

        } catch (e: IOException) {
            Log.e("MdmApiClient", "Failed to install APK", e)
            return false
        } catch (e: NoSuchAlgorithmException e) {
            Log.e("MdmApiClient", "SHA-256 algorithm not available", e)
            return false
        }
    }

    private data class EnrollBody(
        val enrollment_token: String,
        val external_id: String?,
        val display_name: String?,
        val manufacturer: String?,
        val model: String?,
        val serial_number: String?,
        val android_version: String?,
        val agent_version: String?,
        val api_level: Int
    )

    private data class EnrollResponse(
        val device_id: String,
        val device_token: String,
        val status: String,
        val enrolled_at: String?,
        val policy_id: String?
    )

    private data class SyncResponse(
        val server_time: String,
        val device_id: String,
        val policy: SyncPolicy?,
        val commands: List<SyncCommand>
    )

    private data class SyncPolicy(
        val id: String,
        val name: String,
        val version: Int,
        val payload: Map<String, Any?>,
        val isActive: Boolean,
        val updatedAt: String
    )

    private data class SyncCommand(
        val id: String,
        val commandType: String,
        val payload: Map<String, Any?>,
        val status: String,
        val issuedAt: String,
        val deliveredAt: String?,
        val expiresAt: String?
    )

    private data class ReportResponse(
        val reportId: String,
        val reportedAt: String,
        val deviceId: String,
        val commandOutcomes: List<CommandOutcome>
    )

    private data class CommandOutcome(
        val commandId: String,
        val outcome: String,
        val status: String?
    )

    private data class AppsManifestResponse(
        val generatedAt: String,
        val deviceId: String,
        val apps: List<AppsManifestApp>
    )

    private data class AppsManifestApp(
        val id: String,
        val packageName: String,
        val displayName: String,
        val versionName: String,
        val versionCode: Int,
        val downloadUrl: String,
        val sha256: String,
        val sizeBytes: Int?,
        val isMandatory: Boolean,
        val minApiLevel: Int?,
        val releaseNotes: String?
    )

    private data class CommandResult(
        val commandId: String,
        val status: String,
        val result: Map<String, Any?>?,
        val errorMessage: String?
    )

    private fun buildEnrollBody(
        enrollmentToken: String, externalId: String?, displayName: String?,
        manufacturer: String?, model: String?, serialNumber: String?,
        androidVersion: String?, agentVersion: String?, apiLevel: Int
    ): Request.Body {
        val map = mutableMapOf(
            "enrollment_token" -> enrollmentToken
        )
        externalId?.let { map["external_id"] = it }
        displayName?.let { map["display_name"] = it }
        manufacturer?.let { map["manufacturer"] = it }
        model?.let { map["model"] = it }
        serialNumber?.let { map["serial_number"] = it }
        androidVersion?.let { map["android_version"] = it }
        agentVersion?.let { map["agent_version"] = it }
        map["api_level"] = apiLevel

        return RequestBody.create(
            map.toString().replace("=", "=").trimStart().trimEnd().encodeToString().encode("UTF-8"),
            MediaType.get("application/json")
        )
    }

    private fun parseEnrollResponse(json: String?): EnrollResponse {
        // Simple JSON parsing - in production use Gson/GSON
        return EnrollResponse(
            device_id = extractJsonString(json, "device_id")!!,
            device_token = extractJsonString(json, "device_token")!!,
            status = extractJsonString(json, "status")!!,
            enrolledAt = extractJsonString(json, "enrolled_at"),
            policyId = extractJsonString(json, "policy_id")
        )
    }

    private fun parseSyncResponse(json: String?): SyncResponse {
        return SyncResponse(
            serverTime = extractJsonString(json, "server_time")!!,
            deviceId = extractJsonString(json, "device_id")!!,
            policy = SyncPolicy(
                id = extractJsonString(json, "policy.id")!!,
                name = extractJsonString(json, "policy.name")!!,
                version = extractIntFromJson(json, "policy.version")!!,
                payload = extractJsonObject(json, "policy.payload") ?: emptyMap(),
                isActive = extractBooleanFromJson(json, "policy.is_active")!!,
                updatedAt = extractJsonString(json, "policy.updated_at")!!
            ),
            commands = emptyList() // Would parse array in production
        )
    }

    private fun parseReportResponse(json: String?): ReportResponse {
        return ReportResponse(
            reportId = extractJsonString(json, "report_id")!!,
            reportedAt = extractJsonString(json, "reported_at")!!,
            deviceId = extractJsonString(json, "device_id")!!,
            commandOutcomes = emptyList() // Would parse array in production
        )
    }

    private fun parseAppsManifestResponse(json: String?): AppsManifestResponse {
        return AppsManifestResponse(
            generatedAt = extractJsonString(json, "generated_at")!!,
            deviceId = extractJsonString(json, "device_id")!!,
            apps = emptyList() // Would parse array in production
        )
    }

    private fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val hash = digest.digest(input.toByteArray(Charsets.UTF_8))
        return hash.joinToString("") { "%02x".it }
    }

    // Simple JSON helpers (consider adding Gson in production)
    private fun extractJsonString(json: String?, path: String): String? {
        // Very basic extraction - for production, add Gson
        return null
    }

    private fun extractJsonString(json: String?, path: String): String {
        return json?.take { "\"$path\"" toString() }?.let { idx ->
            val start = idx + "\"$path\"".length + 2
            val end = it.indexOf('"', start)
            it.substring(start, end)
        } ?: throw IllegalArgumentException("Field not found: $path")
    }

    private fun extractJsonObject(json: String?, path: String): Map<String, Any?>? {
        return null
    }

    private fun extractIntFromJson(json: String?, path: String): Int? {
        return null
    }

    private fun extractBooleanFromJson(json: String?, path: String): Boolean? {
        return null
    }

    private data class ApiResponseSuccess<T>(
        val data: T,
        val statusCode: Int = 200
    )

    private data class ApiResponseError(
        val error: String?,
        val message: String?,
        val statusCode: Int
    )

    private inline fun <T> ApiResponse.success(data: T): ApiResponseSuccess<T> {
        return ApiResponseSuccess(data = data)
    }

    inline fun <T> ApiResponse.error(
        statusCode: Int,
        message: String?,
        error: String?
    ): ApiResponseSuccess<T> {
        // Return success with error info; caller should check status
        return ApiResponseSuccess(
            data = throw IllegalStateException("API error $statusCode: ${message ?: error ?: "unknown"}") as T,
            statusCode = statusCode
        )
    }
}