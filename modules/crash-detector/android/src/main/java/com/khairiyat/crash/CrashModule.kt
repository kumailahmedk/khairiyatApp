package com.khairiyat.crash

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.sqrt

/**
 * Runs only during a trip, inside the app process that the location foreground service keeps alive.
 * Battery: the sensor chip collects samples itself and hands them over every 4 seconds,
 * so with a wake-up sensor the main processor can sleep in between.
 */
class CrashModule : Module(), SensorEventListener {
  private var detector: CrashDetector? = null
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var wakeLock: PowerManager.WakeLock? = null
  private val sensors get() = appContext.reactContext?.getSystemService(Context.SENSOR_SERVICE) as? SensorManager

  override fun definition() = ModuleDefinition {
    Name("CrashDetector")
    Events("onImpact", "onNoAnswer")

    Function("start") { level: Int -> start(level) }
    Function("stop") { stop() }
    Function("answered") { handler?.removeCallbacksAndMessages(COUNTDOWN); Unit }
    OnDestroy { stop() }
  }

  @Synchronized
  private fun start(level: Int): Boolean {
    stop()
    val manager = sensors ?: return false
    val wakeUp = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER, true)
    val sensor = wakeUp ?: manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return false
    if (wakeUp == null) {
      val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager
      wakeLock = power?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "khairiyat:crash")?.apply { acquire(MAX_TRIP_MS) }
    }
    detector = CrashDetector(level)
    val worker = HandlerThread("crash-detector").apply { start() }
    thread = worker
    handler = Handler(worker.looper)
    return manager.registerListener(this, sensor, 20_000, 4_000_000, handler)
  }

  @Synchronized
  private fun stop() {
    sensors?.unregisterListener(this)
    handler?.removeCallbacksAndMessages(null)
    thread?.quitSafely()
    thread = null
    handler = null
    detector = null
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  override fun onSensorChanged(e: SensorEvent) {
    val g = sqrt((e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]).toDouble()) / 9.81
    val result = detector?.feed(e.timestamp / 1e9, g) ?: return
    if (result.verdict != Verdict.CRASH) return
    sendEvent("onImpact", mapOf("peak" to result.peakG))
    handler?.removeCallbacksAndMessages(COUNTDOWN)
    handler?.postAtTime({ sendEvent("onNoAnswer", emptyMap<String, Any>()) }, COUNTDOWN, android.os.SystemClock.uptimeMillis() + 15_000)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

  private companion object {
    val COUNTDOWN = Any()
    const val MAX_TRIP_MS = 6 * 60 * 60 * 1000L
  }
}
