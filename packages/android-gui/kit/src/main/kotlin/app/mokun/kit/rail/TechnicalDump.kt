package app.mokun.kit.rail

/**
 * Text that is a machine payload rather than a sentence, decided from its shape and never from its
 * words: JSON, a stack trace, a minified blob, or mostly identifiers such as a leaked tool name.
 */
public object TechnicalDump {
    private val jsonKey = Regex("\"[^\"\\s]{1,40}\"\\s*:")
    private val newline = Regex("\r\n|[\n\r\u000B\u000C\u0085\u2028\u2029]")
    private val whitespace = Regex("\\s+")
    private val urlHost = Regex("^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}(:\\d+)?(/\\S*)?$")
    private const val BLOB_LENGTH = 200
    private const val BLOB_TOKEN_SHARE = 20

    public fun looksLikeTechnicalDump(text: String): Boolean {
        val t = text.trim()
        if (t.isEmpty() || t.startsWith("{")) return true
        if (t.startsWith("[") && t.drop(1).firstOrNull { !it.isWhitespace() }?.let { it in "{[\"" } == true) return true
        if (jsonKey.containsMatchIn(t)) return true
        val lines = t.split(newline).filter { it.isNotEmpty() }
        if (lines.size >= 3 && lines.count { it.trim().startsWith("at ") } * 2 >= lines.size) return true
        val tokens = t.split(whitespace).filter { it.isNotEmpty() }
        if (t.codePointCount(0, t.length) > BLOB_LENGTH && tokens.size * BLOB_TOKEN_SHARE < t.codePointCount(0, t.length)) {
            return true
        }
        return tokens.count(::isIdentifier) * 5 >= tokens.size * 2
    }

    /** A snake_case name such as `workspace_edit`: lowercase words joined by underscores, no extension or path. */
    private fun isIdentifier(token: String): Boolean {
        val word = token.trim { it in ".,:;()\"'`" }
        if (!word.contains('_') || word.first() !in 'a'..'z') return false
        val parts = word.split('_')
        return parts.size >= 2 && parts.all { part -> part.isNotEmpty() && part.all { it in 'a'..'z' || it in '0'..'9' } }
    }

    /**
     * The collapsed reason of a failed step: the first line of the message, summary or subtitle that
     * reads as a sentence; null when none does (the client says its stock sentence).
     */
    public fun failureLine(raw: String?, summary: String?, subtitle: String?): String? {
        for (candidate in listOf(raw, summary, subtitle)) {
            val line = candidate?.split(newline)?.firstOrNull { it.isNotEmpty() }?.trim { it == ' ' || it == '\t' }
            if (!line.isNullOrEmpty() && !looksLikeTechnicalDump(line)) return line
        }
        return null
    }

    /** A URL or host reads in the monospace face. */
    public fun looksLikeUrlOrHost(text: String): Boolean {
        val value = text.trim()
        if (value.isEmpty() || value.any { it.isWhitespace() }) return false
        val scheme = value.substringBefore("://", "").lowercase()
        if ((scheme == "http" || scheme == "https") && value.substringAfter("://").takeWhile { it !in "/?#" }.isNotEmpty()) {
            return true
        }
        return urlHost.matches(value)
    }
}
