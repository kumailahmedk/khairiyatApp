package com.khairiyat.crash

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

enum class Verdict { CRASH, DROP, BUMP }
data class Result(val verdict: Verdict, val peakG: Double)

/**
 * Decides whether a jolt looks like an accident. No Android code, so it can be tested alone.
 * An alert needs: a hard hit + a sudden one (jerk) + stillness afterwards, or a very hard hit.
 * Free fall just before the hit means the phone itself was dropped.
 * The limits are starting values. They must be tuned on real rides.
 */
class CrashDetector(level: Int) {
  private val limit = when (level) { 1 -> 4.0; 2 -> 3.0; else -> 2.2 }
  private var last = Double.NaN
  private var lastG = 1.0
  private var fall = 0.0
  private var fallEnd = -9.0
  private var fallLength = 0.0
  private var hitAt = Double.NaN
  private var peak = 0.0
  private var dropped = false
  private var low = 99.0
  private var high = 0.0
  private var quietUntil = Double.NEGATIVE_INFINITY

  /** @param t seconds, @param g total acceleration in g (1.0 at rest) */
  fun feed(t: Double, g: Double): Result? {
    val dt = if (last.isNaN()) 0.02 else max(0.002, t - last)
    val jerk = abs(g - lastG) / dt
    last = t
    lastG = g
    if (g < 0.4) {
      fall += min(dt, 0.1)
    } else if (fall > 0) {
      fallLength = fall
      fallEnd = t
      fall = 0.0
    }
    if (hitAt.isNaN()) {
      if (g > limit && jerk > limit * 8 && t > quietUntil) {
        hitAt = t
        peak = g
        dropped = t - fallEnd < 0.2 && fallLength >= 0.15
        low = 99.0
        high = 0.0
      }
      return null
    }
    val age = t - hitAt
    if (age < 0.6) {
      peak = max(peak, g)
    } else {
      low = min(low, g)
      high = max(high, g)
    }
    if (age < 2.6) return null
    val verdict = when {
      dropped -> Verdict.DROP
      high - low < 0.5 || peak > limit * 1.6 -> Verdict.CRASH
      else -> Verdict.BUMP
    }
    hitAt = Double.NaN
    quietUntil = t + 1
    return Result(verdict, peak)
  }
}
