package dev.azaeldrm.harns.phone.core

/**
 * Pure parsing and formatting helpers for the "This phone" card, shared between `Phone` (Android APIs) and `Toolset`
 * (disk files) so they run under the JVM test suite without the Android SDK.
 */
object PhoneStats {
  /** Android BatteryManager status constants, mirrored here so this package needs no Android SDK dependency. */
  const val BATTERY_STATUS_CHARGING = 2
  const val BATTERY_STATUS_DISCHARGING = 3
  const val BATTERY_STATUS_NOT_CHARGING = 4
  const val BATTERY_STATUS_FULL = 5

  /** SoC or hardware label from Build.SOC_MANUFACTURER / Build.SOC_MODEL / Build.HARDWARE, dropping "unknown" and duplicates. */
  fun cpuModel(socManufacturer: String?, socModel: String?, hardware: String?): String {
    val maker = clean(socManufacturer)
    val model = clean(socModel)
    val soc = when {
      model.isNotEmpty() && maker.isNotEmpty() && !model.startsWith(maker, ignoreCase = true) -> "$maker $model"
      model.isNotEmpty() -> model
      else -> maker
    }
    return soc.ifEmpty { clean(hardware) }
  }

  /** First three load averages from `/proc/loadavg`, or null when unreadable or malformed. */
  fun parseLoadAvg(text: String?): List<Double>? {
    if (text.isNullOrBlank()) return null
    val parts = text.trim().split(Regex("\\s+"))
    if (parts.size < 3) return null
    val values = parts.take(3).map { it.toDoubleOrNull() ?: return null }
    return if (values.all { it.isFinite() && it >= 0.0 }) values else null
  }

  /** `(total, idle)` jiffies from the first `cpu ...` line of `/proc/stat`, or null when unreadable or malformed. */
  fun parseCpuTimes(line: String?): Pair<Long, Long>? {
    if (line.isNullOrBlank()) return null
    val parts = line.trim().split(Regex("\\s+"))
    if (parts.size < 6 || parts[0] != "cpu") return null
    val nums = parts.drop(1).take(8).map { it.toLongOrNull() ?: return null }
    if (nums.size < 5 || nums.any { it < 0L }) return null
    return nums.sum() to (nums[3] + nums[4])
  }

  /** CPU busy percentage between two `/proc/stat` samples, or null when no prior sample or total did not advance. */
  fun cpuPercent(prev: Pair<Long, Long>?, curr: Pair<Long, Long>?): Double? {
    if (prev == null || curr == null) return null
    val dTotal = curr.first - prev.first
    val dIdle = curr.second - prev.second
    if (dTotal <= 0L) return null
    return (100.0 * (1.0 - dIdle.toDouble() / dTotal.toDouble())).coerceIn(0.0, 100.0)
  }

  /** Battery percentage from ACTION_BATTERY_CHANGED extras, or null when absent or invalid. */
  fun batteryLevel(level: Int, scale: Int): Double? {
    if (level < 0 || scale <= 0) return null
    return (level.toDouble() * 100.0 / scale.toDouble()).coerceIn(0.0, 100.0)
  }

  /** Whether the phone is charging or plugged in at full charge, or null when status is unknown. */
  fun batteryCharging(status: Int, plugged: Int): Boolean? = when (status) {
    BATTERY_STATUS_CHARGING -> true
    BATTERY_STATUS_FULL -> plugged > 0
    BATTERY_STATUS_DISCHARGING, BATTERY_STATUS_NOT_CHARGING -> false
    else -> null
  }

  /** The trimmed string value of top-level `key` in a JSON object, or null when missing or not a string. */
  fun jsonString(json: String, key: String): String? {
    var i = 0
    val n = json.length
    fun skipWs() { while (i < n && json[i].isWhitespace()) i++ }
    fun readString(): String? {
      if (i >= n || json[i] != '"') return null
      i++
      val out = StringBuilder()
      while (i < n) {
        val c = json[i++]
        if (c == '"') return out.toString()
        if (c == '\\') {
          if (i >= n) return null
          when (val e = json[i++]) {
            '"', '\\', '/' -> out.append(e)
            'b' -> out.append('\b')
            'f' -> out.append('\u000C')
            'n' -> out.append('\n')
            'r' -> out.append('\r')
            't' -> out.append('\t')
            'u' -> {
              if (i + 4 > n) return null
              val code = json.substring(i, i + 4).toIntOrNull(16) ?: return null
              out.append(code.toChar())
              i += 4
            }
            else -> out.append(e)
          }
        } else {
          out.append(c)
        }
      }
      return null
    }
    fun skipValue(): Boolean {
      skipWs()
      if (i >= n) return false
      return when (json[i]) {
        '"' -> readString() != null
        '{' -> {
          i++
          skipWs()
          if (i < n && json[i] == '}') { i++; return true }
          while (i < n) {
            skipWs()
            if (readString() == null) return false
            skipWs()
            if (i >= n || json[i] != ':') return false
            i++
            if (!skipValue()) return false
            skipWs()
            if (i >= n) return false
            if (json[i] == ',') { i++; continue }
            if (json[i] == '}') { i++; return true }
            return false
          }
          false
        }
        '[' -> {
          i++
          skipWs()
          if (i < n && json[i] == ']') { i++; return true }
          while (i < n) {
            if (!skipValue()) return false
            skipWs()
            if (i >= n) return false
            if (json[i] == ',') { i++; continue }
            if (json[i] == ']') { i++; return true }
            return false
          }
          false
        }
        else -> {
          val start = i
          while (i < n && json[i] !in ",}]" && !json[i].isWhitespace()) i++
          i > start
        }
      }
    }
    skipWs()
    if (i >= n || json[i] != '{') return null
    i++
    skipWs()
    if (i < n && json[i] == '}') return null
    while (i < n) {
      skipWs()
      val k = readString() ?: return null
      skipWs()
      if (i >= n || json[i] != ':') return null
      i++
      skipWs()
      if (k == key) return readString()?.trim()?.takeIf { it.isNotEmpty() }
      if (!skipValue()) return null
      skipWs()
      if (i >= n) return null
      if (json[i] == ',') { i++; continue }
      if (json[i] == '}') return null
      return null
    }
    return null
  }

  private fun clean(value: String?): String {
    val trimmed = value?.trim().orEmpty()
    return if (trimmed.equals("unknown", ignoreCase = true)) "" else trimmed
  }
}
