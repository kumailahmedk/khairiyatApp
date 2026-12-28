package com.khairiyat.crash

import android.annotation.SuppressLint
import android.content.Intent
import android.location.Geocoder
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import java.util.Locale

/** The switchboard between JavaScript and [SafetyService]. */
class CrashModule : Module() {
  private val context get() = appContext.reactContext?.applicationContext

  @SuppressLint("BatteryLife")
  override fun definition() = ModuleDefinition {
    Name("CrashDetector")
    OnCreate { context?.let { LockScreen.watch(it, appContext.currentActivity) } }
    OnActivityEntersForeground { context?.let { LockScreen.watch(it, appContext.currentActivity) } }

    // Calls and emergencies while the app is closed: see IncomingAlert.
    Function("setAppIsOpen") { open: Boolean, lang: String ->
      IncomingAlert.appIsOpen = open
      context?.let { Safety.prefs(it).edit().putString("lang", lang).apply() }
      Unit
    }
    Function("stopRinging") { kind: String -> context?.let { IncomingAlert.stop(it, kind) }; Unit }
    Function("callIsRinging") { IncomingAlert.callIsRinging() }
    Function("sirenIsOn") { IncomingAlert.sirenIsOn }
    Function("leaveLockScreen") { LockScreen.leave() }
    Function("canFillScreen") { context?.let { PhoneSettings.canFillScreen(it) } ?: true }
    Function("openFillScreen") { context?.let { PhoneSettings.openFillScreen(it) }; Unit }
    Function("hasAutostart") { PhoneSettings.hasAutostart() }
    Function("openAutostart") { context?.let { PhoneSettings.openAutostart(it) }; Unit }

    /** Saved on the phone, so the service follows the parent's settings without the app. */
    Function("configure") { level: Int, always: Boolean, trip: Boolean, name: String, contacts: List<String>, lang: String, smsLang: String ->
      val c = context
      if (c == null) false
      else {
        Safety.prefs(c).edit().putInt("level", level).putBoolean("always", always).putBoolean("trip", trip)
          .putString("name", name).putString("contacts", JSONArray(contacts).toString()).putString("lang", lang).putString("smsLang", smsLang).apply()
        Safety.watchRides(c)
        Safety.apply(c)
      }
    }

    Function("answer") { SafetyService.live?.answer(); Unit }
    Function("fireNow") { SafetyService.live?.fireNow(); Unit }
    Function("serverKnows") { id: String -> SafetyService.live?.serverKnows(id); Unit }

    /** The question on screen right now, for when the app is opened from the notification. */
    Function("current") {
      SafetyService.alarm?.takeIf { !it.fired }?.let { mapOf("id" to it.id, "peak" to it.peak, "until" to it.until.toDouble()) }
    }

    Function("status") {
      val c = context
      mapOf(
        "running" to (SafetyService.live != null),
        "rides" to (c != null && Safety.canSeeRides(c)),
        "battery" to (c != null && c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName))
      )
    }

    /** Area and city from the phone's own geocoder. Needs no permission. */
    AsyncFunction("placeName") { lat: Double, lng: Double, lang: String ->
      val c = context
      if (c == null || !Geocoder.isPresent()) null
      else try {
        @Suppress("DEPRECATION")
        val a = Geocoder(c, Locale(lang)).getFromLocation(lat, lng, 1)?.firstOrNull()
        val full = a?.getAddressLine(0)?.let { tidyAddress(it, a.countryName, a.adminArea) }.orEmpty()
        full.ifEmpty { listOfNotNull(a?.thoroughfare, a?.subLocality, a?.locality).distinct().joinToString(", ") }.ifEmpty { null }
      } catch (e: Exception) {
        null
      }
    }

    Function("askBattery") {
      val c = context
      if (c != null) {
        val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val list = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { c.startActivity(ask) }.onFailure { runCatching { c.startActivity(list) } }
      }
      Unit
    }
  }
}
