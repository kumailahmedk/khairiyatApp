package com.khairiyat.crash

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import org.json.JSONArray

/**
 * What the phone remembers without JavaScript: the parent's settings and whether the child is riding.
 * It survives the app being closed and the phone restarting.
 */
object Safety {
  private const val AFTER_RIDE = 5 * 60_000L
  private const val LONGEST_RIDE = 4 * 60 * 60_000L

  fun prefs(c: Context): SharedPreferences = c.getSharedPreferences("khairiyat_safety", Context.MODE_PRIVATE)
  fun level(c: Context) = prefs(c).getInt("level", 0)
  fun rideUntil(c: Context) = prefs(c).getLong("rideUntil", 0L)
  fun name(c: Context): String = prefs(c).getString("name", "") ?: ""
  fun contacts(c: Context): List<String> {
    val list = JSONArray(prefs(c).getString("contacts", "[]"))
    return (0 until list.length()).map { list.getString(it) }
  }
  private fun choose(lang: String?, en: String, ur: String, ro: String) = when (lang) {
    "ur" -> ur
    "ro" -> ro
    else -> en
  }
  fun say(c: Context, en: String, ur: String, ro: String) = choose(prefs(c).getString("lang", "en"), en, ur, ro)
  /** The contacts are the parents' people, so the SMS uses the parent's language. */
  fun sayInSms(c: Context, en: String, ur: String, ro: String) = choose(prefs(c).getString("smsLang", "en"), en, ur, ro)

  fun wanted(c: Context): Boolean {
    if (Build.VERSION.SDK_INT < 26) return false // Android 7 has no foreground services of this kind
    val p = prefs(c)
    return level(c) > 0 && (p.getBoolean("always", false) || p.getBoolean("trip", false) || System.currentTimeMillis() < rideUntil(c))
  }

  /** Starts or updates the service. Returns false when Android does not allow it now. */
  fun apply(c: Context): Boolean {
    val live = SafetyService.live
    if (live != null) {
      live.refreshSoon()
      return true
    }
    if (!wanted(c)) return true
    return try {
      c.startForegroundService(Intent(c, SafetyService::class.java))
      true
    } catch (e: Exception) {
      Log.w("Khairiyat", "service not started", e)
      false
    }
  }

  fun canSeeRides(c: Context) = Build.VERSION.SDK_INT < 29 ||
    c.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

  /** Null until this process has registered. After a restart BootReceiver registers again. */
  @Volatile private var watching: Boolean? = null

  /** Google Play services watches for rides cheaply and wakes the app only when one starts or ends. */
  fun watchRides(c: Context) {
    val on = level(c) > 0 && canSeeRides(c)
    if (watching == on) return
    watching = on
    val intent = PendingIntent.getBroadcast(
      c, 1, Intent(c, RideReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
    )
    try {
      val client = ActivityRecognition.getClient(c)
      if (!on) {
        client.removeActivityTransitionUpdates(intent)
        return
      }
      val changes = listOf(DetectedActivity.IN_VEHICLE, DetectedActivity.ON_BICYCLE).flatMap { kind ->
        listOf(ActivityTransition.ACTIVITY_TRANSITION_ENTER, ActivityTransition.ACTIVITY_TRANSITION_EXIT).map {
          ActivityTransition.Builder().setActivityType(kind).setActivityTransition(it).build()
        }
      }
      client.requestActivityTransitionUpdates(ActivityTransitionRequest(changes), intent)
        .addOnFailureListener {
          watching = null
          Log.w("Khairiyat", "ride detection not available", it)
        }
    } catch (e: Exception) {
      Log.w("Khairiyat", "ride detection not available", e)
    }
  }

  /** After a ride ends the detector stays on for 5 minutes: an accident also ends a ride. */
  fun ride(c: Context, started: Boolean) {
    val until = System.currentTimeMillis() + if (started) LONGEST_RIDE else AFTER_RIDE
    prefs(c).edit().putLong("rideUntil", until).apply()
  }
}

class RideReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, intent: Intent) {
    val last = ActivityTransitionResult.extractResult(intent)?.transitionEvents?.lastOrNull() ?: return
    val started = last.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER
    if (!started && Safety.rideUntil(c) == 0L) return
    Safety.ride(c, started)
    Safety.apply(c)
  }
}

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    Safety.watchRides(c)
    Safety.apply(c)
  }
}
