package com.khairiyat.crash

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import java.util.UUID

/** Sends an SMS from the phone's own SIM. */
object Sms {
  fun ready(c: Context) = c.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) &&
    c.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

  /** Calls [done] once, on the main thread: true only when the network accepted every part. */
  fun send(c: Context, phone: String, text: String, done: (Boolean) -> Unit) {
    val context = c.applicationContext
    val main = Handler(Looper.getMainLooper())
    main.post {
      var receiver: BroadcastReceiver? = null
      var finished = false
      fun finish(ok: Boolean) {
        if (finished) return
        finished = true
        main.removeCallbacksAndMessages(null)
        receiver?.let { runCatching { context.unregisterReceiver(it) } }
        done(ok)
      }
      try {
        @Suppress("DEPRECATION")
        val sms = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java) else SmsManager.getDefault()
        val parts = sms.divideMessage(text)
        var left = parts.size
        val action = context.packageName + ".SMS_SENT." + UUID.randomUUID()
        val listener = object : BroadcastReceiver() {
          override fun onReceive(c: Context?, i: Intent?) {
            if (resultCode != Activity.RESULT_OK) finish(false) else if (--left == 0) finish(true)
          }
        }
        receiver = listener
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(listener, IntentFilter(action), Context.RECEIVER_NOT_EXPORTED)
        else context.registerReceiver(listener, IntentFilter(action))
        val sent = ArrayList(parts.indices.map {
          PendingIntent.getBroadcast(context, it, Intent(action).setPackage(context.packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
        })
        main.postDelayed({ finish(false) }, 25_000)
        sms.sendMultipartTextMessage(phone, null, parts, sent, null)
      } catch (e: Exception) {
        finish(false)
      }
    }
  }

  /** One after the other. [done] gets the numbers that were reached. */
  fun sendAll(c: Context, phones: List<String>, text: String, reached: List<String> = emptyList(), done: (List<String>) -> Unit) {
    val next = phones.firstOrNull() ?: return done(reached)
    send(c, next, text) { ok -> sendAll(c, phones.drop(1), text, if (ok) reached + next else reached, done) }
  }
}
