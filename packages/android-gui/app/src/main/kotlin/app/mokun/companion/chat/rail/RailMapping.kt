package app.mokun.companion.chat.rail

import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.PresentationIcon
import app.mokun.client.wire.PresentationKind
import app.mokun.client.wire.PresentationPhase
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.kit.rail.RailStep
import app.mokun.kit.rail.TurnGroup
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

/** The wire step as the rail rules of `:kit` read it. A step of a kind this build does not know is no row. */
internal fun TurnStepSnapshot.toRailStep(): RailStep? {
    val railKind = when (kind) {
        PresentationKind.Thinking -> RailStep.Kind.THINKING
        PresentationKind.Tool -> RailStep.Kind.TOOL
        PresentationKind.Answer -> RailStep.Kind.ANSWER
        PresentationKind.Unknown -> return null
    }
    return RailStep(
        id = id, kind = railKind, phase = phase.toRail(), title = title, summary = summary, subtitle = subtitle,
        icon = icon.toRail(), reasoning = reasoning, toolCallId = toolCallId, toolName = toolName,
        argsPreview = argsPreview, targetPath = targetPath, startedAt = startedAt, completedAt = completedAt,
        thinkingDurationMs = thinkingDurationMs?.toLong(), additions = additions, deletions = deletions,
        subAgentId = subAgentId, countsInDiff = countsInDiff, messageId = messageId,
    )
}

/** A phase a newer host adds reads as settled: it is never shown as work in flight. */
private fun PresentationPhase.toRail(): RailStep.Phase = when (this) {
    PresentationPhase.Pending -> RailStep.Phase.PENDING
    PresentationPhase.Running -> RailStep.Phase.RUNNING
    PresentationPhase.Failed -> RailStep.Phase.FAILED
    PresentationPhase.Cancelled -> RailStep.Phase.CANCELLED
    PresentationPhase.Completed, PresentationPhase.Unknown -> RailStep.Phase.COMPLETED
}

private fun PresentationIcon.toRail(): RailStep.Icon = RailStep.Icon.valueOf(name.uppercase())

internal fun List<TurnStepSnapshot>.toRailSteps(): List<RailStep> = mapNotNull { it.toRailStep() }

/** Whether the step is in flight (running or pending). */
internal val TurnStepSnapshot.isInFlight: Boolean
    get() = phase == PresentationPhase.Running || phase == PresentationPhase.Pending

/** A settled step's body no longer changes. */
internal val TurnStepSnapshot.isSettled: Boolean
    get() = phase == PresentationPhase.Completed || phase == PresentationPhase.Failed || phase == PresentationPhase.Cancelled

/** The runtime's step title, or a generic key-free marker (null) for a step that carries none. */
internal val TurnStepSnapshot.titleOrNull: String? get() = title.trim().ifEmpty { null }

/** Reads the runtime's step groups (`build-turn-groups.ts`); a group this build cannot read is skipped. */
internal object WireTurnGroups {
    fun decode(array: JsonArray?): List<TurnGroup> = array.orEmpty().mapNotNull { (it as? JsonObject)?.let(::group) }

    private fun group(o: JsonObject): TurnGroup? {
        val id = o.text("id") ?: return null
        return TurnGroup(
            id = id,
            stepIds = o.strings("stepIds"),
            collapses = o.flag("collapses") ?: false,
            headlineText = o.text("headlineText"),
            chips = (o["chips"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::chip) },
            runs = (o["runs"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::run) },
            recoveredStepIds = o.strings("recoveredStepIds"),
            todo = (o["todo"] as? JsonObject)?.let { todo ->
                val todoId = todo.text("id") ?: return@let null
                TurnGroup.Todo(todoId, todo.text("content").orEmpty())
            },
        )
    }

    private fun chip(o: JsonObject): TurnGroup.Chip? {
        val key = (o["phrase"] as? JsonObject)?.text("key") ?: return null
        return TurnGroup.Chip(key, o.text("text").orEmpty(), o.flag("failed") ?: false)
    }

    private fun run(o: JsonObject): TurnGroup.Run? {
        val id = o.text("id") ?: return null
        return TurnGroup.Run(
            id = id,
            stepIds = o.strings("stepIds"),
            targetPath = o.text("targetPath").orEmpty(),
            targetLabel = o.text("targetLabel").orEmpty(),
            title = o.text("title").orEmpty(),
            rounds = (o["rounds"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::round) },
        )
    }

    private fun round(o: JsonObject) = TurnGroup.Round(
        stepIds = o.strings("stepIds"),
        edits = o.whole("edits"), lookups = o.whole("lookups"), checks = o.whole("checks"),
        retries = o.whole("retries"), thoughts = o.whole("thoughts"),
        checked = o.flag("checked") ?: false, checkMs = (o["checkMs"] as? JsonPrimitive)?.intOrNull,
    )

    private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

    private fun JsonObject.flag(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

    private fun JsonObject.whole(key: String): Int = (this[key] as? JsonPrimitive)?.intOrNull ?: 0

    private fun JsonObject.strings(key: String): List<String> =
        (this[key] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
}

/** The groups a turn carries, decoded. */
internal val LiveTurnPresentation.railGroups: List<TurnGroup> get() = WireTurnGroups.decode(groups)
