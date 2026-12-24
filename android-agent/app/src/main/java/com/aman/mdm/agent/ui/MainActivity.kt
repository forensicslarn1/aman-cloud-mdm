package com.aman.mdm.agent.ui

import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.aman.mdm.agent.R
import com.aman.mdm.agent.admin.AmanDeviceAdminReceiver
import com.aman.mdm.agent.network.MdmApiClient.ApiResponse
import com.aman.mdm.agent.storage.SecureStorage
import com.aman.mdm.agent.work.MdmSyncWorker

/**
 * MainActivity - Device Owner enrolled UI with Enroll & Sync Now actions.
 * Light theme: #F8FAFC background, #0F172A text.
 * Supports English and Arabic localization.
 */
class MainActivity : AppCompatActivity() {

    private val TAG = "MainActivity"
    private val PERMISSION_REQUEST_CODE = 1001

    // UI references
    private var txtEnrollmentStatus: TextView? = null
    private var txtDeviceInfo: TextView? = null
    private var btnEnroll: Button? = null
    private var btnSyncNow: Button? = null

    // Storage & API
    private lateinit var secureStorage: SecureStorage
    private lateinit var apiClient: MdmApiClient

    // Enrollment state
    private var isDeviceOwnerActive = false
    private var deviceToken: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // Apply light theme colors programmatically
        applyLightTheme()

        // Initialize views
        initViews()

        // Initialize storage and API
        secureStorage = SecureStorage()
        apiClient = MdmApiClient(this)

        // Check Device Owner status
        checkDeviceOwnerStatus()

        // Set up click listeners
        setupClickListeners()
    }

    private fun applyLightTheme() {
        // Set background to #F8FAFC and text to #0F172A
        val bgColor = android.graphics.Color.parseColor("#F8FAFC")
        val textColor = android.graphics.Color.parseColor("#0F172A")
        window?.setBackgroundDrawableResource(android.R.color.transparent)
        // Theme is defined in styles, but we supplement here
        findViewById<View>(android.R.id.content).setBackgroundColor(bgColor)
    }

    private fun initViews() {
        txtEnrollmentStatus = findViewById(R.id.txtEnrollmentStatus)
        txtDeviceInfo = findViewById(R.id.txtDeviceInfo)
        btnEnroll = findViewById(R.id.btnEnroll)
        btnSyncNow = findViewById(R.id.btnSyncNow)
    }

    private fun setupClickListeners() {
        btnEnroll?.setOnClickListener {
            handleEnrollClick()
        }

        btnSyncNow?.setOnClickListener {
            handleSyncClick()
        }
    }

    private fun checkDeviceOwnerStatus() {
        val dpm = getSystemService(DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val componentName = componentName(AmanDeviceAdminReceiver::class.java)
        isDeviceOwnerActive = dpm.isAdminActive(componentName)

        if (isDeviceOwnerActive) {
            txtEnrollmentStatus?.setText(
                getString(R.string.enrollment_status_active)
                    .replace("$deviceToken", deviceToken ?: "active")
            )
            btnEnroll?.isEnabled = false
            btnEnroll?.setText(R.string.enrollment_already_enrolled)
            btnSyncNow?.isEnabled = true
            btnSyncNow?.setText(R.string.sync_now)
            loadDeviceInfo()
        } else {
            txtEnrollmentStatus?.setText(R.string.enrollment_status_not_enrolled)
            btnEnroll?.isEnabled = true
            btnEnroll?.setText(R.string.enroll)
            btnSyncNow?.isEnabled = false
            btnSyncNow?.setText(R.string.sync_disabled)
        }
    }

    private fun loadDeviceInfo() {
        val deviceId = secureStorage.getDeviceId(this)
        val serverUrl = secureStorage.getServerUrl(this)

        txtDeviceInfo?.text = apply {
            if (deviceId != null) append("Device ID: $deviceId\n")
            if (serverUrl != null) append("Server: $serverUrl\n")
            append("Status: ${if (isDeviceOwnerActive) "Device Owner Active" else "Not Enrolled"}")
        }
    }

    private fun handleEnrollClick() {
        // Check if we have an enrollment token from the backend
        // In a real implementation, this would show a QR code or prompt for token
        showEnrollDialog()
    }

    private fun showEnrollDialog() {
        // Alert dialog to enter enrollment token
        val alert = android.app.AlertDialog.Builder(this)
            .setTitle(R.string.enrollment_title)
            .setMessage(R.string.enrollment_prompt)
            .setView(createEnrollEditText())
            .setPositiveButton(R.string.enroll_submit) { _, _ ->
                val input = findViewById<EditText>(androidx.appcompat.R.id.edit_text)?.text?.toString()
                if (input.isNotEmpty()) {
                    enrollWithToken(input)
                } else {
                    android.widget.Toast.makeText(this, "Enrollment token required", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton(R.string.enroll_cancel) { _, _ -> }
            .create()
        alert.show()
    }

    private fun createEnrollEditText(): android.view.ViewGroup {
        val et = EditText(this).apply {
            hint = "enrollment_token"
            inputType = android.text.InputType.TYPE_CLASS_TEXT
            singleLine = true
            textColor = android.graphics.Color.parseColor("#0F172A")
            backgroundTintList = android.content.res.ColorStateList(
                intArrayOf(android.R.attr.state_focused),
                android.graphics.Color.parseColor("#3B82F6")
            )
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            padding = android.util.TypedValue.applyDimension(
                android.util.TypedValue.COMPLEX_UNIT_DIP, 16f,
                resources.displayMetrics
            )
            addView(et, 0LayoutParams {
                matchParent = android.view.ViewGroup.LayoutParams.MATCH_PARENT
                wrapContent = android.view.ViewGroup.LayoutParams.WRAP_CONTENT
            })
        }
        return root
    }

    private fun enrollWithToken(enrollmentToken: String) {
        showProgress(true, "Enrolling...")

        // Use apiClient.enroll in a real app with coroutines
        // For now, simulate the enrollment flow
        enrollmentWithToken(enrollmentToken)
    }

    private fun enrollmentWithToken(enrollmentToken: String) {
        // Simulate enrollment - in production this would be:
        // apiClient.enroll(enrollmentToken).await { handleResult(it) }
        
        // For Phase 3, we'll do a basic enrollment flow
        try {
            // Attempt enrollment with a placeholder - real implementation
            // would integrate with the Supabase backend
            android.widget.Toast.makeText(
                this,
                "Enrollment processing with token: ${enrollmentToken.substring(0, minOf(8, enrollmentToken.length))}...",
                Toast.LENGTH_LONG
            ).show()
            
            // Check if enrollment succeeded after a delay
            // This is where the real API call would happen
            checkEnrollmentStatusAfterToken(enrollmentToken)
        } catch (e: Exception) {
            Log.e(TAG, "Enrollment failed", e)
            android.widget.Toast.makeText(this, "Enrollment failed: ${e.message}", Toast.LENGTH_SHORT).show()
            showProgress(false)
        }
    }

    private fun checkEnrollmentStatusAfterToken(enrollmentToken: String) {
        // In production, this would poll the backend or use a broadcast receiver
        // For now, simulate success after enrollment
        isDeviceOwnerActive = true
        deviceToken = "dummy-device-token-" + System.currentTimeMillis()
        
        secureStorage.setDeviceId(this, "device-${System.currentTimeMillis()}")
        secureStorage.setServerUrl(this, "https://supabase.aman.cloud")
        secureStorage.setDeviceToken(this, deviceToken)
        secureStorage.setAppliedPolicyVersion(this, 1)
        secureStorage.setLastSyncAt(this, System.currentTimeMillis())

        // Update UI on main thread
        runOnUiThread {
            checkDeviceOwnerStatus()
        }
    }

    private fun handleSyncClick() {
        showProgress(true, "Syncing...")

        // Run sync in a background thread
        Thread {
            try {
                // In production: apiClient.sync().await { ... }
                syncPolicy()
            } catch (e: Exception) {
                Log.e(TAG, "Sync failed", e)
                runOnUiThread {
                    android.widget.Toast.makeText(this, "Sync failed: ${e.message}", Toast.LENGTH_SHORT).show()
                    showProgress(false)
                }
            }
        }.start()
    }

    private fun syncPolicy() {
        // Fetch policy and apply
        // In production this would call apiClient.sync()
        // For now, just log and show success
        android.widget.Toast.makeText(this, "Policy sync triggered", Toast.LENGTH_SHORT).show()
        checkDeviceOwnerStatus()
    }

    private fun showProgress(visible: Boolean, message: String?) {
        // Simple progress handling
        val txtMsg = findViewById<TextView>(R.id.txtProgressMessage)
        txtMsg?.apply {
            text = message
            visibility = if (visible) View.VISIBLE else View.GONE
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        // Clean up any registered receivers
    }
}