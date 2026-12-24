package com.khairiyat.crash

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import java.util.Locale
import java.util.UUID
import kotlin.math.sqrt

class Alarm(val id: String, val peak: Double, val until: Long) {
  @Volatile var fired = false
}

/**
 * Accident detection with the app closed. It needs no JavaScript for the part that matters most:
 * hit -> 15 second question -> if the server was not reached 20 seconds later, SMS from the SIM.
 * Battery: the sensor chip collects samples itself and hands them over every 4 seconds.
 */
class SafetyService : Service(), SensorEventListener {
  private val main = Handler(Looper.getMainLooper())
  private val refresh = Runnable { refresh() }
  private val fire = Runnable { fire() }
  private val textAll = Runnable { textAll() }
  private var worker: HandlerThread? = null
  private var detector: CrashDetector? = null
  private var runningLevel = 0
  private var sensorLock: PowerManager.WakeLock? = null
  private var alarmLock: PowerManager.WakeLock? = null
  private var quietUntil = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    live = this
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(QUIET, "Accident detection", NotificationManager.IMPORTANCE_LOW))
    manager.createNotificationChannel(NotificationChannel(LOUD, "Are you OK?", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 600, 300, 600)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    })
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      val note = quietNote()
      if (Build.VERSION.SDK_INT >= 29) startForeground(1701, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION) else startForeground(1701, note)
    } catch (e: Exception) {
      // Most likely the location permission was taken away. The heartbeat tells the parent.
      Log.w("Khairiyat", "foreground refused", e)
      stopSelf()
      return START_NOT_STICKY
    }
    if (intent?.action == ANSWERED) answered() else refresh()
    return START_STICKY
  }

  override fun onDestroy() {
    live = null
    alarm = null
    stopSensor()
    main.removeCallbacksAndMessages(null)
    release(alarmLock)
    super.onDestroy()
  }

  fun refreshSoon() { main.post(refresh) }

  private fun refresh() {
    main.removeCallbacks(refresh)
    if (alarm == null && !Safety.wanted(this)) {
      stopSensor()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return
    }
    if (Safety.level(this) != runningLevel) startSensor(Safety.level(this))
    val rideLeft = Safety.rideUntil(this) - System.currentTimeMillis()
    if (rideLeft > 0) main.postDelayed(refresh, rideLeft + 1000)
  }

  // ---------- sensor ----------
  private fun startSensor(level: Int) {
    stopSensor()
    if (level == 0) return
    val manager = getSystemService(SensorManager::class.java)
    val wakeUp = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER, true)
    val sensor = wakeUp ?: manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
    // Without a wake-up sensor the samples are lost while the processor sleeps.
    if (wakeUp == null) sensorLock = lock("sensor").apply { acquire() }
    detector = CrashDetector(level)
    val thread = HandlerThread("crash-detector").apply { start() }
    worker = thread
    manager.registerListener(this, sensor, 20_000, 4_000_000, Handler(thread.looper))
    runningLevel = level
  }

  private fun stopSensor() {
    getSystemService(SensorManager::class.java).unregisterListener(this)
    worker?.quitSafely()
    worker = null
    detector = null
    runningLevel = 0
    release(sensorLock)
    sensorLock = null
  }

  override fun onSensorChanged(e: SensorEvent) {
    val g = sqrt((e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]).toDouble()) / 9.81
    val result = detector?.feed(e.timestamp / 1e9, g) ?: return
    if (result.verdict == Verdict.CRASH) main.post { hit(result.peakG) }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  // ---------- alarm ----------
  private fun hit(peak: Double) {
    if (alarm != null || System.currentTimeMillis() < quietUntil) return
    val a = Alarm(UUID.randomUUID().toString(), peak, System.currentTimeMillis() + 15_000)
    alarm = a
    alarmLock = lock("alarm").apply { acquire(5 * 60_000L) }
    findLocation()
    show(loudNote(a))
    SafetyTask.run(this, "hit", a)
    main.postDelayed(fire, 15_000)
  }

  fun fireNow() { main.post(fire) }
  fun answer() { main.post { answered() } }

  /** JavaScript reached the server, which now alerts the parents and the contacts one by one. */
  fun serverKnows(id: String) = main.post {
    if (alarm?.id != id) return@post
    main.removeCallbacks(textAll)
    show(plainNote(Safety.say(this, "Alert sent", "الرٹ چلا گیا", "Alert chala gaya"), Safety.say(this, "Your parents are being told. Police 15, Rescue 1122", "امی ابو کو خبر مل رہی ہے۔ پولیس 15، ریسکیو 1122", "Ammi Abbu ko khabar mil rahi hai. Police 15, Rescue 1122")))
    finish()
  }

  private fun fire() {
    val a = alarm ?: return
    if (a.fired) return
    a.fired = true
    main.removeCallbacks(fire)
    show(plainNote(Safety.say(this, "Calling for help", "مدد بلائی جا رہی ہے", "Madad bulayi ja rahi hai"), "Police 15, Rescue 1122"))
    SafetyTask.run(this, "fire", a)
    main.postDelayed(textAll, 20_000)
  }

  private fun textAll() {
    val a = alarm ?: return
    val phones = if (Sms.ready(this)) Safety.contacts(this) else emptyList()
    Sms.sendAll(this, phones, smsText()) { reached ->
      val title = if (reached.isEmpty()) Safety.say(this, "Alert not sent yet", "الرٹ ابھی نہیں گیا", "Alert abhi nahi gaya")
        else Safety.say(this, "SMS sent to ${reached.size} contacts", "سم سے ${reached.size} رابطوں کو SMS چلا گیا", "SIM se ${reached.size} contacts ko SMS chala gaya")
      show(plainNote(title, Safety.say(this, "Call Police 15 or Rescue 1122", "پولیس 15 یا ریسکیو 1122 کو کال کریں", "Police 15 ya Rescue 1122 ko call karein")))
      SafetyTask.run(this, "texted", a, reached)
      finish()
    }
  }

  private fun smsText(): String {
    val name = Safety.name(this)
    val where = place()
    return Safety.sayInSms(this, "$name may have had an accident.$where Police 15, Rescue 1122",
      "شاید $name کا حادثہ ہوا ہے۔$where پولیس 15، ریسکیو 1122", "Shayad $name ka accident hua hai.$where Police 15, Rescue 1122")
  }

  private fun answered() {
    val a = alarm
    if (a != null && !a.fired) {
      main.removeCallbacks(fire)
      getSystemService(NotificationManager::class.java).cancel(1702)
      SafetyTask.run(this, "answered", a)
      quietUntil = System.currentTimeMillis() + 20_000
      finish()
    } else refresh()
  }

  private fun finish() {
    alarm = null
    release(alarmLock)
    alarmLock = null
    refresh()
  }

  // ---------- location for the SMS ----------
  @SuppressLint("MissingPermission")
  private fun findLocation() {
    if (Build.VERSION.SDK_INT < 30 || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return
    val manager = getSystemService(LocationManager::class.java)
    for (provider in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER))
      runCatching { if (manager.isProviderEnabled(provider)) manager.getCurrentLocation(provider, null, mainExecutor) { } }
  }

  @SuppressLint("MissingPermission")
  private fun place(): String {
    val manager = getSystemService(LocationManager::class.java)
    val best: Location = manager.allProviders.mapNotNull {
      try { manager.getLastKnownLocation(it) } catch (e: SecurityException) { null }
    }.maxByOrNull { it.time } ?: return ""
    val old = (System.currentTimeMillis() - best.time) / 60_000
    return String.format(Locale.US, " https://maps.google.com/?q=%.5f,%.5f", best.latitude, best.longitude) + if (old > 5) Safety.sayInSms(this, " ($old min ago)", " ($old منٹ پہلے)", " ($old minute pehle)") else ""
  }

  // ---------- notifications ----------
  /** The app's own icon, made by the expo-notifications plugin. */
  @SuppressLint("DiscouragedApi")
  private fun smallIcon(): Int {
    val own = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (own != 0) own else android.R.drawable.ic_dialog_alert
  }

  private fun note(channel: String, title: String, text: String): Notification.Builder {
    val open = packageManager.getLaunchIntentForPackage(packageName)
    return Notification.Builder(this, channel).setSmallIcon(smallIcon()).setColor(0xFF0E7A5A.toInt())
      .setContentTitle(title).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
      .apply { if (open != null) setContentIntent(PendingIntent.getActivity(this@SafetyService, 2, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)) }
  }

  private fun quietNote() = note(QUIET, Safety.say(this, "Khairiyat is with you", "خیریت آپ کے ساتھ ہے", "Khairiyat aap ke saath hai"),
    Safety.say(this, "Accident detection is on", "حادثے کی پہچان چل رہی ہے", "Accident detection chal rahi hai")).setOngoing(true).build()

  private fun loudNote(a: Alarm): Notification {
    val fine = PendingIntent.getService(this, 3, Intent(this, SafetyService::class.java).setAction(ANSWERED), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return note(LOUD, Safety.say(this, "Are you OK?", "کیا تم ٹھیک ہو؟", "Kya tum theek ho?"), Safety.say(this, "Answer in 15 seconds or we will call for help", "15 سیکنڈ میں جواب دو، ورنہ مدد بلائی جائے گی", "15 second mein jawab do, warna madad bulayi jayegi"))
      .addAction(Notification.Action.Builder(null, Safety.say(this, "I am OK", "میں ٹھیک ہوں", "Main theek hoon"), fine).build())
      .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(true)
      .setUsesChronometer(true).setChronometerCountDown(true).setWhen(a.until).setShowWhen(true)
      .build().apply { this.flags = this.flags or Notification.FLAG_INSISTENT }
  }

  private fun plainNote(title: String, text: String) = note(QUIET, title, text).setVisibility(Notification.VISIBILITY_PUBLIC).build()
  private fun show(n: Notification) = getSystemService(NotificationManager::class.java).notify(1702, n)

  private fun lock(tag: String) = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "khairiyat:$tag").apply { setReferenceCounted(false) }
  private fun release(l: PowerManager.WakeLock?) { if (l != null && l.isHeld) l.release() }

  companion object {
    private const val QUIET = "safety_quiet"
    private const val LOUD = "safety_loud"
    private const val ANSWERED = "com.khairiyat.crash.ANSWERED"
    @Volatile var live: SafetyService? = null
    @Volatile var alarm: Alarm? = null
  }
}
