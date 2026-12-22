package app.mokun.kit.offline

/** What the phone fetches before it is asked, so the latest chats read without the computer. */
public object OfflinePrefetch {
    /** Most recent chats, code chats included, kept readable without having been opened. */
    public const val RECENT_CHATS: Int = 30

    /** Of those, the newest whose step bodies and long texts are fetched too. */
    public const val DETAILED_CHATS: Int = 8

    /** Step bodies and long message texts fetched per chat, newest first. */
    public const val DETAILS_PER_CHAT: Int = 6

    /** Largest picture kept for offline reading; a bigger file costs more budget than it is worth. */
    public const val MAX_IMAGE_BYTES: Int = 4 * 1_048_576

    /** Earliest next background refresh, in minutes. */
    public const val REFRESH_MINUTES: Long = 30

    /** The facts of the network and the app that decide whether a quiet fetch may start. */
    public data class Conditions(val inWindow: Boolean, val connected: Boolean, val metered: Boolean, val dataSaver: Boolean)

    /** Prefetch only while it costs the person nothing: in front or in a refresh window, connected, unmetered, no data saver. */
    public fun allows(c: Conditions): Boolean = c.inWindow && c.connected && !c.metered && !c.dataSaver

    public data class Candidate(val id: String, val updatedAtMs: Double?, val isDesignProject: Boolean, val isArchived: Boolean)

    /** The newest chats the phone holds no fresh copy of; [copyWrittenAt] is the copy's time in milliseconds, null when none. */
    public fun targets(sessions: List<Candidate>, copyWrittenAt: (String) -> Long?): List<Candidate> =
        sessions
            .filter { !it.isDesignProject && !it.isArchived }
            .sortedByDescending { it.updatedAtMs ?: 0.0 }
            .take(RECENT_CHATS)
            .filter { session -> copyWrittenAt(session.id)?.let { it < (session.updatedAtMs ?: 0.0) } ?: true }

    /** A chat that has messages on the computer but none here, read while the computer is away: it says so. */
    public fun lacksCopy(messageCount: Int?, connected: Boolean, holdsCopy: Boolean): Boolean =
        !connected && !holdsCopy && (messageCount ?: 0) > 0

    public data class Details(val turnIds: List<String>, val textMessageIds: List<String>)

    public data class MessageFacts(val id: String, val turnId: String?, val bodiesDeferred: Boolean, val textDeferred: Boolean)

    /** Which turns ship light (bodies fetched on open) and which texts are cut to a preview, newest first, bounded. */
    public fun details(messages: List<MessageFacts>): Details {
        val turns = ArrayList<String>()
        val texts = ArrayList<String>()
        for (message in messages.asReversed()) {
            val turn = message.turnId
            if (turns.size < DETAILS_PER_CHAT && turn != null && message.bodiesDeferred) turns += turn
            if (texts.size < DETAILS_PER_CHAT && message.textDeferred) texts += message.id
        }
        return Details(turns, texts)
    }
}
