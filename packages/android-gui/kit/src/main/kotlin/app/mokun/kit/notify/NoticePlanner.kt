package app.mokun.kit.notify

import app.mokun.kit.contracts.NotificationLevels
import app.mokun.kit.contracts.NotificationLevels.Event
import app.mokun.kit.contracts.NotificationLevels.Level
import app.mokun.kit.contracts.NotificationLevels.RunActivity

/** What a notice says; the app words each kind from its resources, so the rule stays free of language. */
public enum class NoticeKind(public val channel: NoticeChannel, public val event: Event) {
    /** A chat's tool waits for an approval. */
    APPROVAL(NoticeChannel.Asks, Event.NEEDS_YOU),

    /** A chat asks a question. */
    QUESTION(NoticeChannel.Asks, Event.NEEDS_YOU),

    /** A run of an automation waits for an answer. */
    AUTOMATION_WAITING(NoticeChannel.Automations, Event.NEEDS_YOU),

    RUN_DONE(NoticeChannel.Results, Event.RUN_COMPLETED),
    RUN_BLOCKED(NoticeChannel.Results, Event.RUN_FAILED),
    RUN_FAILED(NoticeChannel.Results, Event.RUN_FAILED),
    AUTOMATION_DONE(NoticeChannel.Automations, Event.RUN_COMPLETED),
    AUTOMATION_FAILED(NoticeChannel.Automations, Event.RUN_FAILED),
}

/** The system channels of AND-3: the level decides whether a notice posts, the channel only how it sounds. */
public enum class NoticeChannel(public val id: String) {
    Asks("asks"),
    Results("results"),
    Automations("automations"),

    /** The ongoing notice of the foreground service. */
    Run("run"),
}

/**
 * One notification to post. [chatTitle] and [detail] are cut to [NoticePlanner.BODY_LIMIT] characters;
 * [id] is stable per question or run, so a repeat replaces and an answered one can be withdrawn by it.
 */
public data class Notice(
    val id: String,
    val kind: NoticeKind,
    val chatTitle: String?,
    val detail: String?,
    /** The chat a tap opens; null for a run that never started one. */
    val sessionId: String?,
)

/** What the planner reads of one live chat. */
public data class ChatRow(
    val generating: Boolean = false,
    val outcome: String? = null,
    val phase: String = "idle",
    val error: String? = null,
    val pendingPermission: Boolean = false,
    val pendingUserInput: Boolean = false,
)

/** An automation run that waits for an answer (`agentsStatus.waiting`). */
public data class Waiting(val sessionId: String, val title: String, val askLabel: String?)

public data class Snapshot(val chats: Map<String, ChatRow> = emptyMap(), val waiting: List<Waiting> = emptyList())

/** One run of the results inbox (`listAgentInbox`). */
public data class InboxRun(
    val sessionId: String,
    val agent: String,
    val title: String,
    val status: String,
    val endedAt: Double?,
    /** Why the run did not go well, as the runtime words it for a phone. */
    val reasonText: String?,
    /** The runtime's verdict whether the run's end is news; null from an older computer. */
    val notifies: Boolean?,
    val quiet: Boolean,
    val notifyMode: String?,
    val hasChat: Boolean,
)

/** What the app does to its notifications after a state change. */
public data class Plan(val post: List<Notice> = emptyList(), val clear: List<String> = emptyList())

/** The facts of the moment every decision reads. */
public data class Moment(val level: Level, val appIsActive: Boolean, val displayedSessionId: String?)

/** State change to notices. Pure; the notifier only posts what this returns. Rules follow `contracts/notification-levels.json`. */
public object NoticePlanner {
    public const val BODY_LIMIT: Int = 180

    /** How long after a run ended a reconnecting phone still announces it. */
    public const val LOOKBACK_MS: Long = 15L * 60 * 1000

    /** Ended runs remembered so none is announced twice. */
    public const val REMEMBERED: Int = 200

    public fun waitingId(sessionId: String): String = "agent.waiting.$sessionId"

    public fun askId(sessionId: String, kind: String): String = "chat.$sessionId.$kind"

    public fun runId(sessionId: String): String = "run.$sessionId"

    /** Cut at [BODY_LIMIT] characters (grapheme clusters) with an ellipsis; blank reads as absent. */
    public fun truncate(text: String?): String? {
        val trimmed = text?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        return GraphemeCut.cut(trimmed, BODY_LIMIT)
    }

    /** Run chats of automations: those the list marks with an origin plus those the results inbox listed. */
    public fun runChatIds(originRunIds: Set<String>, inbox: Set<String>): Set<String> = inbox + originRunIds

    public fun plan(
        previous: Snapshot,
        next: Snapshot,
        automationChats: Set<String>,
        moment: Moment,
        titleOf: (String) -> String?,
    ): Plan {
        val post = ArrayList<Notice>()
        val clear = ArrayList<String>()
        fun allowed(event: Event, id: String) =
            NotificationLevels.shouldPost(event, moment.level, moment.appIsActive, id == moment.displayedSessionId)
        fun title(id: String) = truncate(titleOf(id))

        val nextWaiting = next.waiting.map { it.sessionId }.toSet()
        for (old in previous.waiting) if (old.sessionId !in nextWaiting) clear += waitingId(old.sessionId)
        val previousWaiting = previous.waiting.map { it.sessionId }.toSet()
        for (item in next.waiting) {
            if (item.sessionId in previousWaiting || !allowed(Event.NEEDS_YOU, item.sessionId)) continue
            post += Notice(waitingId(item.sessionId), NoticeKind.AUTOMATION_WAITING, truncate(item.title), truncate(item.askLabel), item.sessionId)
        }
        for (id in next.chats.keys.sorted()) {
            if (id in automationChats || id in nextWaiting) continue
            val old = previous.chats[id] ?: ChatRow()
            val now = next.chats.getValue(id)
            if (old.pendingPermission && !now.pendingPermission) clear += askId(id, PERMISSION)
            if (old.pendingUserInput && !now.pendingUserInput) clear += askId(id, INPUT)
            if (now.pendingPermission && !old.pendingPermission && allowed(Event.NEEDS_YOU, id)) {
                post += Notice(askId(id, PERMISSION), NoticeKind.APPROVAL, title(id), null, id)
            }
            if (now.pendingUserInput && !old.pendingUserInput && allowed(Event.NEEDS_YOU, id)) {
                post += Notice(askId(id, INPUT), NoticeKind.QUESTION, title(id), null, id)
            }
        }
        for (id in previous.chats.keys.sorted()) {
            if (id in automationChats) continue
            if (previous.chats[id]?.generating != true || next.chats[id]?.generating == true) continue
            val row = next.chats[id]
            val event = runEndEvent(row) ?: continue
            if (!allowed(event, id)) continue
            val kind = when {
                event == Event.RUN_COMPLETED -> NoticeKind.RUN_DONE
                row?.outcome == "blocked" -> NoticeKind.RUN_BLOCKED
                else -> NoticeKind.RUN_FAILED
            }
            post += Notice(runId(id), kind, title(id), if (kind == NoticeKind.RUN_FAILED) truncate(row?.error) else null, id)
        }
        return Plan(post, clear)
    }

    /** The event a settled chat row stands for; a row that went away was released idle. */
    public fun runEndEvent(row: ChatRow?): Event? =
        NotificationLevels.runEndEvent(row?.let { RunActivity(it.outcome, it.phase) })

    /**
     * The event an ended automation run announces. The run row's `notifies` decides; for a computer that does
     * not send it, a failed or blocked run notifies and a finished one unless its automation says `never`,
     * and a quiet run is never announced.
     */
    public fun automationEvent(run: InboxRun): Event? {
        val failure = run.status == "failed" || run.status == "blocked"
        run.notifies?.let { notifies ->
            return if (!notifies) null else if (run.status == "completed") Event.RUN_COMPLETED else Event.RUN_FAILED
        }
        return when {
            run.quiet -> null
            failure -> Event.RUN_FAILED
            run.status == "completed" && run.notifyMode != "never" -> Event.RUN_COMPLETED
            else -> null
        }
    }

    /** Automation runs that ended since [since] (milliseconds) and were not announced yet. */
    public fun automationNotices(runs: List<InboxRun>, notified: Set<String>, since: Double, moment: Moment): List<Notice> {
        val notices = ArrayList<Notice>()
        for (run in runs) {
            if (run.sessionId in notified) continue
            val endedAt = run.endedAt ?: continue
            if (endedAt < since) continue
            val event = automationEvent(run) ?: continue
            if (!NotificationLevels.shouldPost(event, moment.level, moment.appIsActive, run.sessionId == moment.displayedSessionId)) continue
            val kind = if (event == Event.RUN_COMPLETED) NoticeKind.AUTOMATION_DONE else NoticeKind.AUTOMATION_FAILED
            val name = run.title.ifEmpty { run.agent }
            notices += Notice(
                runId(run.sessionId), kind, truncate(name),
                if (kind == NoticeKind.AUTOMATION_FAILED) truncate(run.reasonText) else null,
                run.sessionId.takeIf { run.hasChat },
            )
        }
        return notices
    }

    /** The ids to keep after [ended] joined [kept], newest last, at most [REMEMBERED]. */
    public fun remember(kept: List<String>, ended: List<String>): List<String> {
        val all = kept + ended.filter { it !in kept }
        return all.takeLast(REMEMBERED)
    }

    private const val PERMISSION = "permission"
    private const val INPUT = "input"
}

internal object GraphemeCut {
    /** [text] when it holds at most [limit] grapheme clusters, else its first `limit - 1` and an ellipsis. */
    fun cut(text: String, limit: Int): String {
        val iterator = java.text.BreakIterator.getCharacterInstance()
        iterator.setText(text)
        var cutAt = 0
        var count = 0
        var end = iterator.next()
        while (end != java.text.BreakIterator.DONE) {
            count++
            if (count == limit - 1) cutAt = end
            if (count == limit) return if (iterator.next() == java.text.BreakIterator.DONE) text else text.substring(0, cutAt) + "…"
            end = iterator.next()
        }
        return text
    }
}
