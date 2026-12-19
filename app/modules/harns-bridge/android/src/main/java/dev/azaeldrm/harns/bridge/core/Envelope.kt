package dev.azaeldrm.harns.bridge.core

/** `s` as a JSON string, quotes included. */
fun jsonString(s: String): String = buildString {
  append('"')
  for (c in s) when {
    c == '"' -> append("\\\"")
    c == '\\' -> append("\\\\")
    c == '\n' -> append("\\n")
    c == '\r' -> append("\\r")
    c == '\t' -> append("\\t")
    c < ' ' || c == '\u2028' || c == '\u2029' -> append("\\u%04x".format(c.code))
    else -> append(c)
  }
  append('"')
}

/** The envelope of a call that failed before JS could answer it (JS writes every other one). */
fun failure(code: String, error: String) = """{"ok":false,"code":${jsonString(code)},"error":${jsonString(error)}}"""
