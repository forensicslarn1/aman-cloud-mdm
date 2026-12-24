package com.aman.mdm.agent.work

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.WorkManager

/**
 * BootCompletedReceiver - Starts the WorkManager sync chain after device reboot.
 * Ensures the first sync happens promptly after provisioning completes.
 */
class BootCompletedReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == android.content.Intent.ACTION_BOOT_COMPLETED ||
            intent.action == "android.intent.action.QUICKBOOT_POWER_ON") {

            // Start the periodic sync worker
            val workManager = WorkManager.getInstance(context)
            
            // Constraints: network available, not roaming
            val constraints = androidx.work.WorkerConstraints.Builder()
                .setRequiredNetworkType(androidx.work.NetworkType.CONSTRAINED)
                .build()

            val syncWork = androidx.work.WorkerPeriodicWorkRequestBuilder<MdmSyncWorker>(
                15, android.time.TimeUnit.MINUTES
            ).setConstraints(constraints).build()

            workManager.enqueueUniquePeriodicWork(
                "mdm-sync-work",
                androidx.work.WorkerMode.PERIODIC,
                syncWork
            )

            Log.i("BootCompletedReceiver", "MdmSyncWorker enqueued after boot")
        }
    }
}