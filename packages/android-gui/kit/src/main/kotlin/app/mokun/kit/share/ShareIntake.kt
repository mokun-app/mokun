package app.mokun.kit.share

/** What another app shares into the composer: rules for the copy the phone makes of it at once (SHR-1). */
public object ShareIntake {
    /** Files per share, the composer's own limit per message (`attachment-wire.json` `maxPerMessage`). */
    public const val MAX_FILES: Int = 20

    /** Largest file taken, the composer's inline limit (`attachment-wire.json` `maxInlineBytes`). */
    public const val MAX_FILE_BYTES: Long = 36L * 1024 * 1024

    /** A share nobody opened is deleted after a day. */
    public const val RETENTION_MS: Long = 24L * 60 * 60 * 1000

    private const val NAME_BYTES = 120

    /** The share's source address may be copied: a `content://` address of another app, never a file path or one of ours. */
    public fun acceptsUri(scheme: String?, authority: String?, ownPackage: String): Boolean {
        if (!scheme.equals("content", ignoreCase = true)) return false
        val who = authority?.lowercase().orEmpty()
        if (who.isEmpty() || '@' in who) return false
        val own = ownPackage.lowercase()
        return who != own && !who.startsWith("$own.")
    }

    /** A file name safe to create inside the batch folder: no separators, no control characters, no leading dots, a bounded size. */
    public fun fileName(suggested: String?, mimeType: String?, position: Int): String {
        val cleaned = suggested.orEmpty()
            .substringAfterLast('/').substringAfterLast('\\')
            .filter { !it.isISOControl() }
            .trim().trimStart('.')
        val base = if (cleaned.isEmpty()) "shared-$position" else cleaned
        val named = if ('.' in base.drop(1)) base else base + extensionOf(mimeType)
        return boundedUtf8(named)
    }

    /** [name] in a folder that holds [taken] already: numbered before the extension when it clashes. */
    public fun uniqueName(name: String, taken: Set<String>): String {
        if (name !in taken) return name
        val stem = name.substringBeforeLast('.', name).ifEmpty { name }
        val ext = if (stem.length < name.length) name.substring(stem.length) else ""
        var index = 2
        while (true) {
            val candidate = "$stem $index$ext"
            if (candidate !in taken) return candidate
            index++
        }
    }

    /** The subject and the text as one message: the subject first when the text does not already hold it. */
    public fun messageText(subject: String?, text: String?): String {
        val body = text?.trim().orEmpty()
        val head = subject?.trim().orEmpty()
        return when {
            head.isEmpty() -> body
            body.isEmpty() -> head
            body.contains(head) -> body
            else -> "$head\n$body"
        }
    }

    /** A batch id from a link or an intent: only a UUID, so nothing can climb out of the inbox. */
    public fun isBatchId(id: String?): Boolean = id != null && BATCH_ID.matches(id)

    public fun expired(createdAtMs: Long, nowMs: Long): Boolean = nowMs - createdAtMs > RETENTION_MS

    private fun extensionOf(mimeType: String?): String = MIME_EXTENSIONS[mimeType?.substringBefore(';')?.trim()?.lowercase()].orEmpty()

    private fun boundedUtf8(name: String): String {
        if (name.toByteArray().size <= NAME_BYTES) return name
        val ext = name.substringAfterLast('.', "").takeIf { it.length in 1..8 }?.let { ".$it" }.orEmpty()
        val stem = name.removeSuffix(ext)
        val builder = StringBuilder()
        for (cp in stem.codePoints().toArray()) {
            val next = String(Character.toChars(cp))
            if ((builder.toString() + next + ext).toByteArray().size > NAME_BYTES) break
            builder.append(next)
        }
        return builder.toString() + ext
    }

    private val BATCH_ID = Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")

    private val MIME_EXTENSIONS = mapOf(
        "image/jpeg" to ".jpg",
        "image/png" to ".png",
        "image/gif" to ".gif",
        "image/webp" to ".webp",
        "image/heic" to ".heic",
        "video/mp4" to ".mp4",
        "video/quicktime" to ".mov",
        "audio/mpeg" to ".mp3",
        "application/pdf" to ".pdf",
        "text/plain" to ".txt",
    )
}

/** What one shared item is for the composer: a file to attach, a web link or a snippet for the message. */
public enum class SharePayload { File, WebLink, Text }

public object ShareKinds {
    /** A stream is a file; text that is one web address alone is a link; other text is a snippet. */
    public fun of(hasStream: Boolean, text: String?): SharePayload? = when {
        hasStream -> SharePayload.File
        text.isNullOrBlank() -> null
        isWebLink(text.trim()) -> SharePayload.WebLink
        else -> SharePayload.Text
    }

    private fun isWebLink(text: String): Boolean =
        text.none { it.isWhitespace() } && (text.startsWith("http://", ignoreCase = true) || text.startsWith("https://", ignoreCase = true))
}
