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
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

/** Sends an emergency SMS from the phone's own SIM. Resolves true only when the network accepted every part. */
class SmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EmergencySms")

    Function("ready") {
      val c = appContext.reactContext
      c != null && c.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) &&
        c.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
    }
    AsyncFunction("send") { phone: String, text: String, promise: Promise -> send(phone, text, promise) }
  }

  private fun send(phone: String, text: String, promise: Promise) {
    val context = appContext.reactContext?.applicationContext ?: return promise.resolve(false)
    val main = Handler(Looper.getMainLooper())
    main.post {
      var receiver: BroadcastReceiver? = null
      var finished = false
      fun finish(ok: Boolean) {
        if (finished) return
        finished = true
        main.removeCallbacksAndMessages(null)
        receiver?.let { runCatching { context.unregisterReceiver(it) } }
        promise.resolve(ok)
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
        val done = ArrayList(parts.indices.map {
          PendingIntent.getBroadcast(context, it, Intent(action).setPackage(context.packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
        })
        main.postDelayed({ finish(false) }, 25_000)
        sms.sendMultipartTextMessage(phone, null, parts, done, null)
      } catch (e: Exception) {
        finish(false)
      }
    }
  }
}
