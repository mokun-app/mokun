package app.mokun.companion.chat.transcript

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.chat.rail.LivePlanItem
import app.mokun.companion.chat.rail.LiveStatus
import app.mokun.companion.chat.rail.railGroups
import app.mokun.companion.chat.rail.toRailStep
import app.mokun.kit.rail.RailStep
import app.mokun.kit.rail.TurnStepLogic
import app.mokun.kit.run.FailureNoticeRow
import app.mokun.kit.run.GenerationNotice
import kotlin.math.ceil
import kotlin.math.max

/** The state stream's chat as the screen's rows: one pure function, so a test calls the real thing. */
internal object TranscriptBuilder {
    fun build(state: CompanionState): TranscriptUiState {
        val messages = state.messages.orEmpty()
        val answering = state.generating == true
        val covered = TranscriptMessages.coveredIds(messages, state.liveTurnPresentation)
        val visible = TranscriptMessages.placed(messages.filter { it.id !in covered && TranscriptMessages.isTranscriptRow(it) })
        val planCard = TranscriptMessages.planCardId(visible, state.approvalMode)
        val revertRuns = TranscriptMessages.revertRunIds(messages)
        val talk = talkMinutes(visible)
        val repliesTo = repliesTo(visible)
        val items = TranscriptRow.items(visible, answering)
        val rows = items.map { item ->
            when (item) {
                is TranscriptRow.LiveAnswer -> RowUi.Live(item.key, live(state))
                is TranscriptRow.Message -> RowUi.Msg(
                    key = item.key,
                    message = item.message,
                    turn = item.message.turnPresentation?.let(::turnUi),
                    revertRunId = revertRuns[item.message.id],
                    isPlanCard = item.message.id == planCard,
                    talkMinutes = talk[item.message.id],
                    repliesTo = repliesTo[item.message.id],
                )
            }
        }
        return TranscriptUiState(
            sessionId = state.sessionId,
            rows = rows,
            tools = ToolIndex.of(messages),
            answering = answering,
            notice = GenerationNotice.live(
                state.generationPhase, state.generationNotice, answering,
                FailureNoticeRow.ofTurn(messages, { it.role == "user" }, ChatMessage::failureRow),
            ),
            canResume = state.canResumeGeneration == true && !answering,
            isEmpty = rows.isEmpty(),
        )
    }

    fun turnUi(turn: LiveTurnPresentation) = TurnUi(
        turnId = turn.turnId,
        steps = turn.steps,
        groups = turn.railGroups,
        filesChanged = turn.filesChanged,
        bodiesDeferred = turn.bodiesDeferred == true,
    )

    private fun live(state: CompanionState): LiveUi {
        val turn = state.liveTurnPresentation
        val streaming = state.streamingText.orEmpty()
        return LiveUi(
            turn = turn?.let { turnUi(it.copy(steps = overlay(it.steps, state.streamingReasoning))) },
            status = LiveStatus.of(state.generationPhase, streaming),
            plan = LivePlanItem.of(state.todos),
            streamingText = streaming,
        )
    }

    /** The cumulative live reasoning laid onto the newest thought, as the rail's rules say. */
    private fun overlay(steps: List<TurnStepSnapshot>, reasoning: String?): List<TurnStepSnapshot> {
        if (reasoning.isNullOrBlank()) return steps
        val rail = steps.mapNotNull(TurnStepSnapshot::toRailStep)
        val merged = TurnStepLogic.overlayLiveReasoning(rail, reasoning).associateBy(RailStep::id)
        return steps.map { step -> merged[step.id]?.reasoning?.let { step.copy(reasoning = it) } ?: step }
    }

    /** Id of the first message of each spoken conversation to the minutes it lasted. */
    fun talkMinutes(rows: List<ChatMessage>): Map<String, Int> {
        val first = LinkedHashMap<Double, String>()
        val last = HashMap<Double, Double>()
        for (row in rows) {
            val started = row.talk?.startedAt ?: continue
            first.putIfAbsent(started, row.id)
            last[started] = max(last[started] ?: 0.0, row.createdAt ?: started)
        }
        return first.entries.associate { (started, id) -> id to minutes(started, last[started] ?: started) }
    }

    private fun minutes(startedAt: Double, lastAt: Double): Int {
        val seconds = max(0.0, seconds(lastAt) - seconds(startedAt))
        return max(1, ceil(seconds / 60).toInt())
    }

    /** Stamps arrive in seconds or milliseconds; anything past this is milliseconds. */
    private fun seconds(stamp: Double) = if (stamp > MILLIS_THRESHOLD) stamp / 1000 else stamp

    private const val MILLIS_THRESHOLD = 1_000_000_000_000.0

    /** For each assistant row, the nearest user row before it. */
    private fun repliesTo(rows: List<ChatMessage>): Map<String, String> {
        val result = HashMap<String, String>()
        var user: String? = null
        for (row in rows) {
            if (row.role == "user") user = row.id else if (row.role == "assistant") user?.let { result[row.id] = it }
        }
        return result
    }
}
