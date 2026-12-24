package com.khairiyat.crash

import kotlin.math.sin

// Plain checks with made-up jolts: npm run test:kotlin
private fun run(level: Int, seconds: Double = 5.0, wave: (Double) -> Double): Result? {
  val d = CrashDetector(level)
  var out: Result? = null
  for (i in 0 until (seconds * 50).toInt()) d.feed(i * 0.02, wave(i * 0.02))?.let { out = it }
  return out
}

fun main() {
  val crash = { t: Double -> when { t < .6 -> 1 + .12 * sin(t * 30); t < .66 -> 5.4; t < .74 -> 1.8; t < .8 -> 3.6; t < 1.1 -> 1 + .5 * sin(t * 60); else -> 1 + .02 * sin(t * 40) } }
  val drop = { t: Double -> when { t < .5 -> 1.0; t < .86 -> .08; t < .9 -> 6.0; t < 1.05 -> .8; else -> 1.0 } }
  val bump = { t: Double -> 1 + .3 * sin(t * 22) + (if (t > .6 && t < .7) 1.7 else 0.0) }
  val road = { t: Double -> 1 + .6 * sin(t * 40) }
  for (level in 1..3) {
    check(run(level, wave = crash)?.verdict == Verdict.CRASH) { "crash $level" }
    check(run(level, wave = drop)?.verdict == Verdict.DROP) { "drop $level" }
    check(run(level, wave = bump)?.verdict != Verdict.CRASH) { "bump $level" }
    check(run(level, 60.0, road) == null) { "road $level" }
  }
  check(run(3, wave = bump)?.verdict == Verdict.BUMP)
  check(tidyAddress("VXQ5+2J Block 5, Karachi, Karachi, Sindh 75300, Pakistan", "Pakistan", "Sindh") == "Block 5, Karachi")
  check(tidyAddress("House 12, Street 4, F-7/2, Islamabad, Pakistan", "Pakistan", null) == "House 12, Street 4, F-7/2, Islamabad")
  println("CrashDetector: 13 checks passed")
}
