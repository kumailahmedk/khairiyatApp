package com.khairiyat.crash

private val PLUS_CODE = Regex("^[23456789CFGHJMPQRVWX]{4,8}\\+[23456789CFGHJMPQRVWX]{2,3}[,،]?\\s*")

/** "VXQ5+2J Block 5, Karachi, Karachi, Sindh 75300, Pakistan" → "Block 5, Karachi". People do not say codes, province or country. */
fun tidyAddress(line: String, country: String?, province: String?): String =
  line.replace(PLUS_CODE, "").split(',', '،').map { it.trim() }
    .filter { it.isNotEmpty() && it != country && !(province != null && it.startsWith(province) && it.removePrefix(province).all { c -> c.isDigit() || c == ' ' }) }
    .distinct().joinToString(", ")
