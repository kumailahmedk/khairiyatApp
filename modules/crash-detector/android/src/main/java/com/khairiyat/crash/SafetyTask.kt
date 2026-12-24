package com.khairiyat.crash

import android.content.Context
import android.content.Intent
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Runs the JavaScript side (server alerts) even when no screen is open. */
class SafetyTask : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val data = intent?.extras?.let { Arguments.fromBundle(it) } ?: return null
    return HeadlessJsTaskConfig("KhairiyatSafety", data, 90_000, true)
  }

  companion object {
    fun run(c: Context, type: String, alarm: Alarm, phones: List<String> = emptyList()) {
      try {
        c.startService(
          Intent(c, SafetyTask::class.java).putExtra("type", type).putExtra("id", alarm.id)
            .putExtra("peak", alarm.peak).putExtra("until", alarm.until.toDouble()).putExtra("phones", phones.joinToString(","))
        )
      } catch (e: Exception) {
        Log.w("Khairiyat", "task not started: $type", e)
      }
    }
  }
}
