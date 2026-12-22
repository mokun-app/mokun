package app.mokun.kit.offline

/** The byte budget of one computer's offline copy: the least recently used file goes first, state files never. */
public object OfflineBudget {
    /** Everything the phone keeps of one computer for offline reading. */
    public const val DEFAULT_BYTES: Long = 150L * 1_048_576

    /** Files that are state, not copy: eviction never removes them. */
    public val pinnedNames: Set<String> = setOf("outbox.json", "meta.json", "notifier.json")

    public data class Entry(val path: String, val bytes: Long, val modified: Long)

    /** The paths to delete so the copy fits [budget]: oldest use first, pinned names never. */
    public fun victims(entries: List<Entry>, budget: Long = DEFAULT_BYTES): List<String> {
        var total = entries.sumOf { it.bytes }
        if (total <= budget) return emptyList()
        val doomed = ArrayList<String>()
        val candidates = entries.filter { it.path.substringAfterLast('/') !in pinnedNames }.sortedBy { it.modified }
        for (entry in candidates) {
            if (total <= budget) break
            doomed += entry.path
            total -= entry.bytes
        }
        return doomed
    }
}

/** The relative paths inside one computer's folder; every id is made safe to be a file name. */
public object OfflinePaths {
    public const val SESSIONS: String = "sessions.json"
    public const val CODE_PROJECTS: String = "code-projects.json"
    public const val META: String = "meta.json"

    public const val NOTIFIER: String = "notifier.json"
    public const val OUTBOX: String = "outbox.json"

    public fun transcript(sessionId: String): String = "messages/${safeName(sessionId)}.json"

    public fun turn(sessionId: String, turnId: String): String = "turns/${safeName(sessionId)}/${safeName(turnId)}.json"

    public fun text(sessionId: String, messageId: String): String = "texts/${safeName(sessionId)}/${safeName(messageId)}.txt"

    public fun image(key: String): String = "images/${safeName(key)}.bin"

    /** Letters, digits, `.`, `_` and `-` stay; a name of dots only (a way up the tree) or an empty one becomes `_`. */
    public fun safeName(id: String): String {
        val safe = id.replace(UNSAFE, "_")
        return if (safe.isEmpty() || safe.all { it == '.' }) "_" else safe
    }

    private val UNSAFE = Regex("[^A-Za-z0-9._-]")
}

/** What a write of a chat's transcript may do: a running chat and an incognito chat leave nothing on disk. */
public object OfflineWrites {
    public fun mayKeepTranscript(sessionId: String?, incognito: Boolean, generating: Boolean, hasMessages: Boolean): Boolean =
        !sessionId.isNullOrEmpty() && !incognito && !generating && hasMessages
}
