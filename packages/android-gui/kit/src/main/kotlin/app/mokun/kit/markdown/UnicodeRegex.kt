package app.mokun.kit.markdown

/** Android's engine (ICU) reads `\w`, `\s` and `\b` as Unicode always and rejects the JVM's `(?U)` flag. */
private val engineIsAlwaysUnicode = System.getProperty("java.vm.name") == "Dalvik"

/** A pattern whose `\w`, `\s` and `\b` cover every script, on the JVM and on a phone. */
internal fun unicodeRegex(pattern: String): Regex = Regex(if (engineIsAlwaysUnicode) pattern else "(?U)$pattern")
