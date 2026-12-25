package com.aman.mdm.agent.ui

import android.app.AlertDialog
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.util.Log
import android.util.TypedValue
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.aman.mdm.agent.R
import com.aman.mdm.agent.admin.AmanDeviceAdminReceiver
import com.aman.mdm.agent.network.ApiResponse
import com.aman.mdm.agent.network.MdmApiClient
import com.aman.mdm.agent.policy.PolicyEnforcer
import com.aman.mdm.agent.storage.SecureStorage
import com.aman.mdm.agent.work.BootCompletedReceiver

/**
 * MainActivity - Displays real Device Owner and enrollment state,
 * and triggers real Enroll and Sync Now actions against Supabase Edge Functions.
 */
class MainActivity : AppCompatActivity() {

    private var txtEnrollmentStatus: TextView? = null
    private var txtDeviceInfo: TextView? = null
    private var txtProgressMessage: TextView? = null
    private var btnEnroll: Button? = null
    private var btnSyncNow: Button? = null

    private lateinit var apiClient: MdmApiClient
    private lateinit var dpm: DevicePolicyManager
    private lateinit var adminComponent: ComponentName

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        findViewById<View>(android.R.id.content)?.setBackgroundColor(Color.parseColor("#F8FAFC"))

        txtEnrollmentStatus = findViewById(R.id.txtEnrollmentStatus)
        txtDeviceInfo = findViewById(R.id.txtDeviceInfo)
        txtProgressMessage = findViewById(R.id.txtProgressMessage)
        btnEnroll = findViewById(R.id.btnEnroll)
        btnSyncNow = findViewById(R.id.btnSyncNow)

        apiClient = MdmApiClient(this)
        dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        adminComponent = ComponentName(this, AmanDeviceAdminReceiver::class.java)

        btnEnroll?.setOnClickListener { showEnrollDialog() }
        btnSyncNow?.setOnClickListener { triggerSyncNow() }

        refreshStatusUi()
    }

    override fun onResume() {
        super.onResume()
        refreshStatusUi()
    }

    private fun refreshStatusUi() {
        val isDeviceOwner = dpm.isDeviceOwnerApp(packageName)
        val deviceId = SecureStorage.getDeviceId(this)
        val deviceToken = SecureStorage.getDeviceToken(this)
        val serverUrl = SecureStorage.getServerUrl(this)
        val policyVersion = SecureStorage.getAppliedPolicyVersion(this) ?: 0
        val isEnrolled = !deviceId.isNullOrBlank() && !deviceToken.isNullOrBlank()

        txtEnrollmentStatus?.text = when {
            isEnrolled && isDeviceOwner -> "Enrolled (Device Owner Active)"
            isEnrolled -> "Enrolled (Device Owner Inactive)"
            isDeviceOwner -> "Not Enrolled (Device Owner Active)"
            else -> "Not Enrolled"
        }

        txtDeviceInfo?.text = buildString {
            append("Device Owner: ${if (isDeviceOwner) "Yes" else "No"}\n")
            if (!deviceId.isNullOrBlank()) append("Device ID: $deviceId\n")
            if (!serverUrl.isNullOrBlank()) append("Server: $serverUrl\n")
            append("Policy Version: $policyVersion")
        }

        btnEnroll?.isEnabled = true
        btnSyncNow?.isEnabled = isEnrolled
    }

    private fun showEnrollDialog() {
        val pad = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, 16f, resources.displayMetrics
        ).toInt()

        val serverInput = EditText(this).apply {
            hint = "https://<project>.supabase.co"
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setText(SecureStorage.getServerUrl(this@MainActivity).orEmpty())
            setTextColor(Color.parseColor("#0F172A"))
        }

        val tokenInput = EditText(this).apply {
            hint = "Enrollment token"
            inputType = InputType.TYPE_CLASS_TEXT
            setTextColor(Color.parseColor("#0F172A"))
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad / 2)
            addView(serverInput)
            addView(tokenInput)
        }

        AlertDialog.Builder(this)
            .setTitle("Enroll Device")
            .setMessage("Enter the Supabase server URL and one-time enrollment token.")
            .setView(container)
            .setPositiveButton("Enroll") { _, _ ->
                val serverUrl = serverInput.text?.toString()?.trim().orEmpty()
                val token = tokenInput.text?.toString()?.trim().orEmpty()
                if (serverUrl.isBlank() || token.isBlank()) {
                    Toast.makeText(this, "Server URL and token are required", Toast.LENGTH_SHORT).show()
                } else {
                    enrollWithToken(serverUrl, token)
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun enrollWithToken(serverUrl: String, enrollmentToken: String) {
        setProgress(true, "Enrolling...")
        SecureStorage.setServerUrl(this, serverUrl.trimEnd('/'))

        Thread {
            val result = apiClient.enroll(
                enrollmentToken = enrollmentToken,
                displayName = "${Build.MANUFACTURER} ${Build.MODEL}",
                manufacturer = Build.MANUFACTURER,
                model = Build.MODEL,
                androidVersion = Build.VERSION.RELEASE,
                agentVersion = "1.0",
                apiLevel = Build.VERSION.SDK_INT
            )

            runOnUiThread {
                setProgress(false, null)
                when (result) {
                    is ApiResponse.Success -> {
                        val data = result.data
                        SecureStorage.setDeviceId(this, data.deviceId)
                        SecureStorage.setDeviceToken(this, data.deviceToken)
                        SecureStorage.setLastSyncAt(this, System.currentTimeMillis())
                        BootCompletedReceiver.enqueuePeriodicSync(this)
                        Toast.makeText(this, "Enrollment successful", Toast.LENGTH_SHORT).show()
                        refreshStatusUi()
                    }
                    is ApiResponse.Error -> {
                        Log.e(TAG, "Enroll failed (${result.statusCode}): ${result.message}")
                        Toast.makeText(this, "Enroll failed: ${result.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }.start()
    }

    private fun triggerSyncNow() {
        setProgress(true, "Syncing...")

        Thread {
            val result = apiClient.sync()
            if (result is ApiResponse.Success) {
                val policy = result.data.policy
                if (policy?.isActive == true && policy.payload.isNotEmpty()) {
                    PolicyEnforcer(this, dpm, adminComponent)
                        .applyPolicy(policy.payload, policy.version)
                }
                SecureStorage.setLastSyncAt(this, System.currentTimeMillis())
            }

            runOnUiThread {
                setProgress(false, null)
                when (result) {
                    is ApiResponse.Success -> {
                        Toast.makeText(this, "Sync completed", Toast.LENGTH_SHORT).show()
                        refreshStatusUi()
                    }
                    is ApiResponse.Error -> {
                        Log.e(TAG, "Sync failed (${result.statusCode}): ${result.message}")
                        Toast.makeText(this, "Sync failed: ${result.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }.start()
    }

    private fun setProgress(visible: Boolean, message: String?) {
        txtProgressMessage?.apply {
            text = message.orEmpty()
            visibility = if (visible) View.VISIBLE else View.GONE
        }
        btnEnroll?.isEnabled = !visible
        btnSyncNow?.isEnabled = !visible && !SecureStorage.getDeviceToken(this).isNullOrBlank()
    }

    companion object {
        private const val TAG = "MainActivity"
    }
}
