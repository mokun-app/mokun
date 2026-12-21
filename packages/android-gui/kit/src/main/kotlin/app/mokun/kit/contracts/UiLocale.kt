package app.mokun.kit.contracts

/**
 * The UI language the client renders its own chrome in, sent to the runtime so its display text
 * arrives in the same language. Only the pure part lives here: the header name, the languages the
 * runtime catalog carries and how a platform language tag resolves to one of them.
 */
public object UiLocale {
    public const val HEADER: String = "X-Mokun-Ui-Locale"
    public const val BASE_LOCALE: String = "en"

    /** Languages the runtime catalog carries. */
    public val locales: List<String> = listOf("en", "de", "es", "fr", "zh-Hans", "ja")

    /**
     * The catalog language a BCP-47 tag reads as; absent, malformed or unknown reads the base language.
     * Simplified Chinese (`zh-Hans`, `zh-CN`, `zh-SG`, bare `zh`) reads `zh-Hans`; Traditional is not
     * catalogued and reads the base.
     */
    public fun resolve(tag: String?): String {
        val parts = tag?.trim()?.split('-', '_')?.filter { it.isNotEmpty() } ?: return BASE_LOCALE
        val language = parts.firstOrNull()?.lowercase() ?: return BASE_LOCALE
        if (language == "zh") {
            val rest = parts.drop(1).map { it.lowercase() }
            val traditional = "hant" in rest || rest.any { it in setOf("tw", "hk", "mo") }
            return if ("hans" !in rest && traditional) BASE_LOCALE else "zh-Hans"
        }
        return if (language in locales) language else BASE_LOCALE
    }
}
