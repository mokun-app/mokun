package app.mokun.companion.chat.rail

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import app.mokun.kit.rail.StepDetail
import app.mokun.kit.rail.TechnicalDump

/** Why a step failed, in one line: the runtime's own reason, else the first readable line; null when there is none. */
internal fun failureReason(step: TurnStepSnapshot, tool: ChatMessage?): String? =
    tool?.presentation?.detail?.let { Wire.row(StepDetail.serializer(), it) }?.failureHeadline
        ?: TechnicalDump.failureLine(tool?.text, step.summary, step.subtitle)

/** "npm run e2e: Port 5173 is in use": the target, then the reason, each said once. */
internal fun failureWithTarget(step: TurnStepSnapshot, reason: String): String {
    val target = step.subtitle?.trim().orEmpty()
    return if (target.isEmpty() || reason.startsWith(target)) reason else "$target: $reason"
}
