package com.khairiyat.crash

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * Calls and emergencies while the app is closed: the phone keeps ringing and the app covers the screen,
 * also when the phone is locked. It needs no JavaScript, so it works in the first second.
 */
object IncomingAlert {
  const val CALL = "call"
  const val ALARM = "alarm"
  private const val CALL_NOTE = 1801
  private const val ALARM_NOTE = 1802
  private const val ALARM_NOTE_WHILE_OPEN = 1803
  private const val CALL_RINGS_MS = 60_000L
  private const val ALARM_RINGS_MS = 90_000L
  private const val ALARM_LASTS_MS = 5 * 60_000L // the end of the siren even if the phone closed our process

  /** Set by JavaScript. The open app shows and rings a call by itself. */
  @Volatile var appIsOpen = false
  /** The siren repeats at this moment. The app must not stop it by itself: only a person who touches the phone does. */
  @Volatile var sirenIsOn = false
    private set
  @Volatile private var callRingsUntil = 0L
  fun callIsRinging() = System.currentTimeMillis() < callRingsUntil

  fun show(context: Context, kind: String, title: String, text: String) {
    if (Build.VERSION.SDK_INT < 26 || (kind == CALL && appIsOpen)) return
    createChannels(context)
    val rings = !appIsOpen
    val openApp = openAppIntent(context, kind)
    val builder = Notification.Builder(context, channelOf(kind))
      .setSmallIcon(smallIcon(context))
      .setColor((if (kind == CALL) 0xFF0E7A5A else 0xFFC2303A).toInt())
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setCategory(if (kind == CALL) Notification.CATEGORY_CALL else Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setContentIntent(openApp)
      .setAutoCancel(true)
      .setTimeoutAfter(if (kind == CALL) CALL_RINGS_MS else ALARM_LASTS_MS)
    if (kind == CALL) {
      builder.setOngoing(true)
      builder.addAction(action(Safety.say(context, "Not now", "ابھی نہیں", "Abhi nahi"), stopIntent(context, kind)))
      builder.addAction(action(Safety.say(context, "Answer", "بات کریں", "Baat karein"), openApp))
    }
    if (rings) {
      LockScreen.showAppAbove(context)
      builder.setFullScreenIntent(openApp, true)
    }
    val note = builder.build()
    if (rings) note.flags = note.flags or Notification.FLAG_INSISTENT // the sound repeats until someone reacts
    manager(context).notify(idOf(kind, rings), note)
    if (rings && kind == CALL) callRingsUntil = System.currentTimeMillis() + CALL_RINGS_MS
    if (rings && kind == ALARM) {
      sirenIsOn = true
      SilenceLater.schedule(context, title, text, ALARM_RINGS_MS)
    }
  }

  /** The person has seen it, or the caller hung up. */
  fun stop(context: Context, kind: String) {
    if (kind == CALL) callRingsUntil = 0
    if (kind == ALARM) {
      sirenIsOn = false
      SilenceLater.cancel()
    }
    manager(context).cancel(if (kind == CALL) CALL_NOTE else ALARM_NOTE)
  }

  /** After a while the siren stops, but the notice stays to be read. */
  fun showQuietly(context: Context, title: String, text: String) {
    sirenIsOn = false
    manager(context).cancel(ALARM_NOTE)
    val note = Notification.Builder(context, QUIET_CHANNEL)
      .setSmallIcon(smallIcon(context)).setColor(0xFFC2303A.toInt()).setContentTitle(title).setContentText(text)
      .setVisibility(Notification.VISIBILITY_PUBLIC).setContentIntent(openAppIntent(context, ALARM)).setAutoCancel(true).build()
    manager(context).notify(ALARM_NOTE, note)
  }

  private fun idOf(kind: String, rings: Boolean) = if (kind == CALL) CALL_NOTE else if (rings) ALARM_NOTE else ALARM_NOTE_WHILE_OPEN
  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  private const val CALL_CHANNEL = "incoming_call"
  private const val ALARM_CHANNEL = "incoming_alarm"
  private const val QUIET_CHANNEL = "incoming_seen"
  private fun channelOf(kind: String) = if (kind == CALL) CALL_CHANNEL else ALARM_CHANNEL

  private fun createChannels(context: Context) {
    val call = NotificationChannel(CALL_CHANNEL, Safety.say(context, "Incoming calls", "آنے والی کال", "Aane wali call"), NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(sound(context, "ring"), attributes(AudioAttributes.USAGE_NOTIFICATION_RINGTONE))
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 900, 900)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    // The alarm volume is used, so the siren is heard on a phone that is set to silent.
    val alarm = NotificationChannel(ALARM_CHANNEL, Safety.say(context, "Emergency siren", "ایمرجنسی سائرن", "Emergency siren"), NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(sound(context, "siren"), attributes(AudioAttributes.USAGE_ALARM))
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 800, 300, 800, 300)
      setBypassDnd(true)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    val quiet = NotificationChannel(QUIET_CHANNEL, Safety.say(context, "Emergency, after the siren", "ایمرجنسی، سائرن کے بعد", "Emergency, siren ke baad"), NotificationManager.IMPORTANCE_LOW)
    manager(context).createNotificationChannels(listOf(call, alarm, quiet))
  }

  private fun attributes(usage: Int) = AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
  private fun sound(context: Context, name: String): Uri = Uri.parse("android.resource://${context.packageName}/raw/$name")

  private fun action(label: String, intent: PendingIntent) = Notification.Action.Builder(null, label, intent).build()

  private fun openAppIntent(context: Context, kind: String): PendingIntent {
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
    return PendingIntent.getActivity(context, if (kind == CALL) CALL_NOTE else ALARM_NOTE, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun stopIntent(context: Context, kind: String): PendingIntent {
    val stop = Intent(context, StopRingingReceiver::class.java).putExtra("kind", kind)
    return PendingIntent.getBroadcast(context, CALL_NOTE, stop, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** The app's own icon, made by the expo-notifications plugin. */
  @SuppressLint("DiscouragedApi")
  private fun smallIcon(context: Context): Int {
    val own = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (own != 0) own else android.R.drawable.ic_dialog_alert
  }
}

/** Ends the siren after a while, as long as the app's process is alive. */
private object SilenceLater {
  private val handler = android.os.Handler(android.os.Looper.getMainLooper())
  fun schedule(context: Context, title: String, text: String, delayMs: Long) {
    cancel()
    val app = context.applicationContext
    handler.postDelayed({ IncomingAlert.showQuietly(app, title, text) }, delayMs)
  }
  fun cancel() = handler.removeCallbacksAndMessages(null)
}

/** "Not now" on the call notice: only this phone stops ringing. */
class StopRingingReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = IncomingAlert.stop(context, intent.getStringExtra("kind") ?: IncomingAlert.CALL)
}

/**
 * Every push reaches this receiver, next to the one of expo-notifications, which stays as it is.
 * Only "call", "alarm" and "call_end" matter here. They come without a visible title, so nothing is shown twice.
 */
class PushReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      val data = JSONObject(intent.getStringExtra("body") ?: return)
      when (val kind = data.optString("kind")) {
        IncomingAlert.CALL, IncomingAlert.ALARM ->
          if (data.has("title")) IncomingAlert.show(context.applicationContext, kind, data.getString("title"), data.optString("body"))
        "call_end" -> IncomingAlert.stop(context.applicationContext, IncomingAlert.CALL)
      }
    } catch (error: Exception) {
      Log.w("Khairiyat", "push", error)
    }
  }
}

/** Lets the app appear above the lock screen, only for a call or an emergency, and never longer. */
object LockScreen : Application.ActivityLifecycleCallbacks {
  private var watching = false
  private var allowed = false
  private var activity = WeakReference<Activity>(null)

  fun watch(context: Context, current: Activity? = null) {
    if (current != null) activity = WeakReference(current)
    if (watching) return
    (context.applicationContext as? Application)?.registerActivityLifecycleCallbacks(this) ?: return
    watching = true
  }

  fun showAppAbove(context: Context) {
    watch(context)
    allowed = true
    activity.get()?.let { it.runOnUiThread { set(it, true) } }
  }

  /** The call is over or the emergency was answered: a locked phone is locked again. */
  fun leave() {
    allowed = false
    activity.get()?.let { it.runOnUiThread { set(it, false) } }
  }

  private fun set(target: Activity, above: Boolean) {
    if (Build.VERSION.SDK_INT < 27) return
    target.setShowWhenLocked(above)
    target.setTurnScreenOn(above)
  }

  private fun isMain(target: Activity) = target.javaClass.simpleName == "MainActivity"
  override fun onActivityCreated(target: Activity, state: Bundle?) {
    if (!isMain(target)) return
    activity = WeakReference(target)
    if (allowed) set(target, true)
  }
  override fun onActivityStarted(target: Activity) { if (allowed && isMain(target)) set(target, true) }
  override fun onActivityResumed(target: Activity) = Unit
  override fun onActivityPaused(target: Activity) = Unit
  override fun onActivityStopped(target: Activity) = Unit
  override fun onActivitySaveInstanceState(target: Activity, state: Bundle) = Unit
  override fun onActivityDestroyed(target: Activity) = Unit
}
