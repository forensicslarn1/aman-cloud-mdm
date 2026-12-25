package com.aman.mdm.agent.network

import android.content.Context
import android.net.Uri
import com.aman.mdm.agent.storage.SecureStorage
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.logging.HttpLoggingInterceptor
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

sealed class ApiResponse<out T> {
    data class Success<T>(val data: T, val statusCode: Int = 200) : ApiResponse<T>()
    data class Error(
        val statusCode: Int,
        val message: String,
        val errorBody: String? = null
    ) : ApiResponse<Nothing>()
}

data class EnrollResponse(
    val deviceId: String,
    val deviceToken: String,
    val status: String,
    val enrolledAt: String?,
    val policyId: String?
)

data class SyncPolicy(
    val id: String,
    val name: String,
    val version: Int,
    val payload: Map<String, Any?>,
    val isActive: Boolean,
    val updatedAt: String
)

data class SyncCommand(
    val id: String,
    val commandType: String,
    val payload: Map<String, Any?>,
    val status: String,
    val issuedAt: String,
    val deliveredAt: String?,
    val expiresAt: String?
)

data class SyncResponse(
    val serverTime: String,
    val deviceId: String,
    val policy: SyncPolicy?,
    val commands: List<SyncCommand>
)

data class CommandResult(
    val commandId: String,
    val status: String,
    val result: Map<String, Any?>? = null,
    val errorMessage: String? = null
)

data class CommandOutcome(
    val commandId: String,
    val outcome: String,
    val status: String?
)

data class ReportResponse(
    val reportId: String,
    val reportedAt: String,
    val deviceId: String,
    val commandOutcomes: List<CommandOutcome>
)

data class AppsManifestApp(
    val id: String,
    val packageName: String,
    val displayName: String,
    val versionName: String,
    val versionCode: Int,
    val downloadUrl: String,
    val sha256: String,
    val sizeBytes: Long?,
    val isMandatory: Boolean,
    val minApiLevel: Int?,
    val releaseNotes: String?
)

data class AppsManifestResponse(
    val generatedAt: String,
    val deviceId: String,
    val apps: List<AppsManifestApp>
)

/**
 * OkHttp-based API client connected to Supabase Edge Functions:
 * - POST /functions/v1/device-enroll
 * - GET  /functions/v1/device-sync
 * - POST /functions/v1/device-report
 * - GET  /functions/v1/apps-manifest
 */
class MdmApiClient(private val context: Context) {

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val okHttpClient: OkHttpClient = buildOkHttpClient()

    private val baseUrl: String
        get() = (SecureStorage.getServerUrl(context)
            ?: throw IllegalStateException("Server URL not configured. Call initialize() first."))
            .trimEnd('/')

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

    fun initialize(serverUrl: String, deviceToken: String) {
        SecureStorage.setServerUrl(context, serverUrl.trimEnd('/'))
        SecureStorage.setDeviceToken(context, deviceToken)
    }

    fun enroll(
        enrollmentToken: String,
        externalId: String? = null,
        displayName: String? = null,
        manufacturer: String? = null,
        model: String? = null,
        serialNumber: String? = null,
        androidVersion: String? = null,
        agentVersion: String? = null,
        apiLevel: Int = 35
    ): ApiResponse<EnrollResponse> {
        val jsonBody = JSONObject().apply {
            put("enrollment_token", enrollmentToken)
            externalId?.let { put("external_id", it) }
            displayName?.let { put("display_name", it) }
            manufacturer?.let { put("manufacturer", it) }
            model?.let { put("model", it) }
            serialNumber?.let { put("serial_number", it) }
            androidVersion?.let { put("android_version", it) }
            agentVersion?.let { put("agent_version", it) }
            put("api_level", apiLevel)
        }

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-enroll")
            .post(jsonBody.toString().toRequestBody(jsonMediaType))
            .addHeader("Content-Type", "application/json")
            .build()

        return executeJson(request) { json ->
            val obj = JSONObject(json)
            EnrollResponse(
                deviceId = obj.getString("device_id"),
                deviceToken = obj.getString("device_token"),
                status = obj.optString("status", "active"),
                enrolledAt = obj.optStringOrNull("enrolled_at"),
                policyId = obj.optStringOrNull("policy_id")
            )
        }
    }

    fun sync(): ApiResponse<SyncResponse> {
        val deviceToken = SecureStorage.getDeviceToken(context)
            ?: return ApiResponse.Error(401, "Device token not found in storage")

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-sync")
            .get()
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return executeJson(request) { json ->
            val obj = JSONObject(json)
            val policyObj = obj.optJSONObject("policy")
            val policy = policyObj?.let {
                SyncPolicy(
                    id = it.getString("id"),
                    name = it.optString("name", ""),
                    version = it.optInt("version", 0),
                    payload = jsonObjectToMap(it.optJSONObject("payload")),
                    isActive = it.optBoolean("is_active", true),
                    updatedAt = it.optString("updated_at", "")
                )
            }

            val commandsArr = obj.optJSONArray("commands") ?: JSONArray()
            val commands = buildList {
                for (i in 0 until commandsArr.length()) {
                    val c = commandsArr.optJSONObject(i) ?: continue
                    add(
                        SyncCommand(
                            id = c.getString("id"),
                            commandType = c.optString("command_type", ""),
                            payload = jsonObjectToMap(c.optJSONObject("payload")),
                            status = c.optString("status", ""),
                            issuedAt = c.optString("issued_at", ""),
                            deliveredAt = c.optStringOrNull("delivered_at"),
                            expiresAt = c.optStringOrNull("expires_at")
                        )
                    )
                }
            }

            SyncResponse(
                serverTime = obj.optString("server_time", ""),
                deviceId = obj.optString("device_id", ""),
                policy = policy,
                commands = commands
            )
        }
    }

    fun report(
        batteryLevel: Int,
        isCharging: Boolean,
        androidVersion: String?,
        apiLevel: Int,
        agentVersion: String?,
        appliedPolicyVersion: Int,
        commandResults: List<CommandResult> = emptyList()
    ): ApiResponse<ReportResponse> {
        val deviceToken = SecureStorage.getDeviceToken(context)
            ?: return ApiResponse.Error(401, "Device token not found in storage")

        val resultsArr = JSONArray().apply {
            commandResults.forEach { res ->
                put(JSONObject().apply {
                    put("command_id", res.commandId)
                    put("status", res.status)
                    res.result?.let { put("result", JSONObject(it)) }
                    res.errorMessage?.let { put("error_message", it) }
                })
            }
        }

        val jsonBody = JSONObject().apply {
            put("battery_level", batteryLevel)
            put("is_charging", isCharging)
            androidVersion?.let { put("android_version", it) }
            put("api_level", apiLevel)
            agentVersion?.let { put("agent_version", it) }
            put("applied_policy_version", appliedPolicyVersion)
            put("command_results", resultsArr)
        }

        val request = Request.Builder()
            .url("$baseUrl/functions/v1/device-report")
            .post(jsonBody.toString().toRequestBody(jsonMediaType))
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return executeJson(request) { json ->
            val obj = JSONObject(json)
            val outcomesArr = obj.optJSONArray("command_outcomes") ?: JSONArray()
            val outcomes = buildList {
                for (i in 0 until outcomesArr.length()) {
                    val o = outcomesArr.optJSONObject(i) ?: continue
                    add(
                        CommandOutcome(
                            commandId = o.optString("command_id", ""),
                            outcome = o.optString("outcome", ""),
                            status = o.optStringOrNull("status")
                        )
                    )
                }
            }

            ReportResponse(
                reportId = obj.optString("report_id", ""),
                reportedAt = obj.optString("reported_at", ""),
                deviceId = obj.optString("device_id", ""),
                commandOutcomes = outcomes
            )
        }
    }

    fun fetchAppsManifest(
        packageName: String? = null,
        allVersions: Boolean = false,
        apiLevel: Int = 35
    ): ApiResponse<AppsManifestResponse> {
        val deviceToken = SecureStorage.getDeviceToken(context)
            ?: return ApiResponse.Error(401, "Device token not found in storage")

        val uriBuilder = Uri.parse("$baseUrl/functions/v1/apps-manifest")
            .buildUpon()
            .appendQueryParameter("api_level", apiLevel.toString())

        if (!packageName.isNullOrBlank()) {
            uriBuilder.appendQueryParameter("package_name", packageName)
        }
        if (allVersions) {
            uriBuilder.appendQueryParameter("all_versions", "true")
        }

        val request = Request.Builder()
            .url(uriBuilder.build().toString())
            .get()
            .addHeader("Authorization", "Bearer $deviceToken")
            .addHeader("X-Device-Token", deviceToken)
            .build()

        return executeJson(request) { json ->
            val obj = JSONObject(json)
            val appsArr = obj.optJSONArray("apps") ?: JSONArray()
            val apps = buildList {
                for (i in 0 until appsArr.length()) {
                    val a = appsArr.optJSONObject(i) ?: continue
                    add(
                        AppsManifestApp(
                            id = a.optString("id", ""),
                            packageName = a.optString("package_name", ""),
                            displayName = a.optString("display_name", ""),
                            versionName = a.optString("version_name", ""),
                            versionCode = a.optInt("version_code", 0),
                            downloadUrl = a.optString("download_url", ""),
                            sha256 = a.optString("sha256", ""),
                            sizeBytes = if (a.has("size_bytes") && !a.isNull("size_bytes")) a.optLong("size_bytes") else null,
                            isMandatory = a.optBoolean("is_mandatory", false),
                            minApiLevel = if (a.has("min_api_level") && !a.isNull("min_api_level")) a.optInt("min_api_level") else null,
                            releaseNotes = a.optStringOrNull("release_notes")
                        )
                    )
                }
            }

            AppsManifestResponse(
                generatedAt = obj.optString("generated_at", ""),
                deviceId = obj.optString("device_id", ""),
                apps = apps
            )
        }
    }

    private fun <T> executeJson(request: Request, parser: (String) -> T): ApiResponse<T> {
        return try {
            okHttpClient.newCall(request).execute().use { response ->
                val bodyStr = response.body?.string()
                if (!response.isSuccessful) {
                    return ApiResponse.Error(
                        statusCode = response.code,
                        message = response.message.ifBlank { "HTTP ${response.code}" },
                        errorBody = bodyStr
                    )
                }
                if (bodyStr.isNullOrBlank()) {
                    return ApiResponse.Error(response.code, "Empty response body")
                }
                ApiResponse.Success(parser(bodyStr), response.code)
            }
        } catch (e: IOException) {
            ApiResponse.Error(-1, e.message ?: "Network error")
        } catch (e: Exception) {
            ApiResponse.Error(-1, e.message ?: "Unexpected error")
        }
    }

    private fun JSONObject.optStringOrNull(key: String): String? {
        return if (has(key) && !isNull(key)) optString(key) else null
    }

    private fun jsonObjectToMap(obj: JSONObject?): Map<String, Any?> {
        if (obj == null) return emptyMap()
        val map = mutableMapOf<String, Any?>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val value = obj.get(key)
            map[key] = when (value) {
                JSONObject.NULL -> null
                is JSONObject -> jsonObjectToMap(value)
                is JSONArray -> jsonArrayToList(value)
                else -> value
            }
        }
        return map
    }

    private fun jsonArrayToList(arr: JSONArray): List<Any?> {
        return buildList {
            for (i in 0 until arr.length()) {
                val value = arr.get(i)
                add(
                    when (value) {
                        JSONObject.NULL -> null
                        is JSONObject -> jsonObjectToMap(value)
                        is JSONArray -> jsonArrayToList(value)
                        else -> value
                    }
                )
            }
        }
    }
}
