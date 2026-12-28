package app.mokun.companion.chat.asks

import androidx.compose.runtime.Immutable
import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import app.mokun.client.wire.HostKind
import app.mokun.companion.chat.composer.ChatLink
import app.mokun.companion.chat.composer.isStaleAsk
import app.mokun.companion.chat.composer.stringArray
import app.mokun.design.haptics.Haptic
import app.mokun.kit.asks.UserInputMove
import app.mokun.kit.asks.UserInputSubmission
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/** What the person decided on the card. */
internal sealed interface ApprovalDecision {
    data object Deny : ApprovalDecision

    data object AllowOnce : ApprovalDecision

    data class Allow(val option: RememberOption) : ApprovalDecision
}

/** What came of an answer, for the one line shown when it did not simply work. */
internal sealed interface ApprovalOutcome {
    data object Answered : ApprovalOutcome

    /** The other answerer (the computer) got there first. */
    data object Stale : ApprovalOutcome

    /** Allowed, but the remember step was refused, so it applies once. */
    data object AllowedOnlyOnce : ApprovalOutcome

    data class Failed(val reason: String) : ApprovalOutcome
}

/** The one line under an ask; the screen words it. */
@Immutable
internal sealed interface AsksNotice {
    data object AnsweredElsewhere : AsksNotice

    data object AllowedOnlyOnce : AsksNotice

    data class Failed(val reason: String) : AsksNotice

    data object NoAnswer : AsksNotice

    /** The answer to a question did not reach the computer. */
    data object InputNotReached : AsksNotice

    data class PlanFailed(val reason: String) : AsksNotice
}

@Immutable
internal data class AsksUi(
    /** The approval of this chat; null when none is open or it belongs to another chat. */
    val permission: PermissionAsk? = null,
    /** The question of this chat; shown only once no approval is waiting. */
    val input: PendingInput? = null,
    val busy: Boolean = false,
    val notice: AsksNotice? = null,
    val connected: Boolean = true,
    val hostKind: HostKind = HostKind.Mac,
    val planBusy: Boolean = false,
    val planNotice: AsksNotice? = null,
)

/**
 * The asks of one chat. An ask belongs to the chat the runtime says it is in: while the runtime has another
 * chat open, nothing is shown here, and every answer names its chat itself, so a switch of the screen can never
 * send an answer to the wrong one. A tap while an answer is on its way is dropped.
 */
internal class AsksModel(private val scope: CoroutineScope, private val link: ChatLink) {
    val haptics = MutableSharedFlow<Haptic>(extraBufferCapacity = HAPTIC_BUFFER)

    private val busy = MutableStateFlow(false)
    private val notice = MutableStateFlow<AsksNotice?>(null)
    private val planBusy = MutableStateFlow(false)
    private val planNotice = MutableStateFlow<AsksNotice?>(null)
    private val inFlight = AtomicBoolean(false)
    private val planInFlight = AtomicBoolean(false)

    /** Approvals this phone answered, until the state stops showing them. */
    private val settled = MutableStateFlow<Set<String>>(emptySet())

    val ui: StateFlow<AsksUi> = combine(
        link.state, link.connection, link.hostKind, combine(busy, notice, settled, ::Local), combine(planBusy, planNotice, ::Pair),
    ) { state, _, kind, local, plan ->
        val run = link.runState(state)
        val permission = PermissionAsk.of(run?.pendingPermission)?.takeUnless { it.toolCallId in local.settled }
        AsksUi(
            permission = permission,
            input = if (permission == null) PendingInput.of(run?.pendingUserInput) else null,
            busy = local.busy,
            notice = local.notice,
            connected = link.isConnected,
            hostKind = kind,
            planBusy = plan.first,
            planNotice = plan.second,
        )
    }.stateIn(scope, SharingStarted.Eagerly, AsksUi())

    private class Local(val busy: Boolean, val notice: AsksNotice?, val settled: Set<String>)

    fun dismissNotice() {
        notice.value = null
    }

    /** Answers the approval on screen; a call the phone cannot read is only ever denied. */
    fun decide(decision: ApprovalDecision) {
        val ask = ui.value.permission ?: return
        val sessionId = link.sessionId ?: return
        if (decision !is ApprovalDecision.Deny && !ask.canAllow) return
        if (!inFlight.compareAndSet(false, true)) return
        busy.value = true
        notice.value = null
        haptics.tryEmit(if (decision is ApprovalDecision.Deny) Haptic.Warning else Haptic.Success)
        scope.launch {
            try {
                val outcome = Resolver(link.actions, sessionId).resolve(decision, ask)
                if (outcome !is ApprovalOutcome.Failed) ask.toolCallId?.let { id -> settled.value = settled.value + id }
                notice.value = noticeOf(outcome)
                if (outcome is ApprovalOutcome.Failed) haptics.tryEmit(Haptic.Warning)
            } finally {
                busy.value = false
                inFlight.set(false)
            }
        }
    }

    fun answerInput(submission: UserInputSubmission?, move: UserInputMove?, back: Boolean = false, cancelled: Boolean = false) {
        val request = ui.value.input ?: return
        val sessionId = link.sessionId ?: return
        if (!inFlight.compareAndSet(false, true)) return
        busy.value = true
        notice.value = null
        haptics.tryEmit(if (cancelled) Haptic.Warning else if (back) Haptic.Selection else Haptic.Send)
        scope.launch {
            try {
                link.actions.call("resolveUserInput", inputParams(request.id, submission, move, back, cancelled), sessionId)
                val after = PendingInput.of(link.runState(link.refresh())?.pendingUserInput)
                if (PendingInput.didNotGoThrough(request, after)) {
                    haptics.tryEmit(Haptic.Warning)
                    notice.value = AsksNotice.InputNotReached
                }
            } finally {
                busy.value = false
                inFlight.set(false)
            }
        }
    }

    fun resolvePlan(messageId: String, approve: Boolean, feedback: String?) {
        val sessionId = link.sessionId ?: return
        if (!planInFlight.compareAndSet(false, true)) return
        planBusy.value = true
        planNotice.value = null
        haptics.tryEmit(Haptic.Send)
        scope.launch {
            try {
                val params = buildJsonObject {
                    put("decision", if (approve) "approve" else "request_changes")
                    put("messageId", messageId)
                    feedback?.let { put("feedback", it) }
                }
                val reason = refusal(link.actions.call("resolvePlanApproval", params, sessionId))
                if (reason != null) {
                    haptics.tryEmit(Haptic.Warning)
                    planNotice.value = if (reason == NO_REPLY) AsksNotice.NoAnswer else AsksNotice.PlanFailed(reason)
                }
            } finally {
                planBusy.value = false
                planInFlight.set(false)
            }
        }
    }

    private fun noticeOf(outcome: ApprovalOutcome): AsksNotice? = when (outcome) {
        ApprovalOutcome.Answered -> null
        ApprovalOutcome.Stale -> AsksNotice.AnsweredElsewhere
        ApprovalOutcome.AllowedOnlyOnce -> AsksNotice.AllowedOnlyOnce
        is ApprovalOutcome.Failed -> if (outcome.reason == NO_REPLY) AsksNotice.NoAnswer else AsksNotice.Failed(outcome.reason)
    }

    companion object {
        const val NO_REPLY = "no_reply"
        private const val HAPTIC_BUFFER = 8

        internal fun inputParams(id: String?, submission: UserInputSubmission?, move: UserInputMove?, back: Boolean, cancelled: Boolean): JsonObject = buildJsonObject {
            put("cancelled", cancelled)
            id?.let { put("id", it) }
            move?.let { put("then", if (it == UserInputMove.NEXT) "next" else "submit") }
            if (back) put("back", true)
            submission?.let { s ->
                put("answer", s.answer)
                s.optionId?.let { put("optionId", it) }
                s.optionIds?.let { put("optionIds", stringArray(it)) }
                s.customText?.let { put("customText", it) }
            }
        }

        /** The refusal reason of a reply, [NO_REPLY] when nothing answered, or null when it went through. */
        internal fun refusal(reply: ActionReply): String? = when (reply) {
            is ActionReply.NoAnswer -> NO_REPLY
            is ActionReply.Answered -> {
                val result = reply.result as? JsonObject
                if (reply.isOk && result?.flag("success") != false) null else result?.str("reason") ?: result?.str("error") ?: "status_${reply.status}"
            }
        }

        private fun JsonObject.flag(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

        private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.contentOrNull
    }
}

/** The calls of one decision: remember choices are saved first, then the ask is answered. */
internal class Resolver(private val actions: CompanionActions, private val sessionId: String) {
    suspend fun resolve(decision: ApprovalDecision, ask: PermissionAsk): ApprovalOutcome = when (decision) {
        ApprovalDecision.Deny -> answer(false, ask.toolCallId)
        ApprovalDecision.AllowOnce -> answer(true, ask.toolCallId)
        is ApprovalDecision.Allow -> allow(decision.option, ask.toolCallId)
    }

    private suspend fun allow(option: RememberOption, id: String?): ApprovalOutcome = when (option.kind) {
        RememberKind.Rule -> answer(true, id, "rememberRule", option.value)
        RememberKind.Path -> answer(true, id, "rememberPathPrefix", option.value)
        RememberKind.Mode -> answer(true, id, "rememberMode", option.value)
        RememberKind.Prefix -> allowAfterSaving("addAllowedCommands", commandParams(option, id), id)
        RememberKind.McpTool -> allowAfterSaving("allowMcpTools", buildJsonObject { put("toolNames", stringArray(option.names)) }, id)
        // A scope this build cannot save is never silently dropped: the ask is answered for this once.
        RememberKind.Other -> answer(true, id).let { if (it == ApprovalOutcome.Answered) ApprovalOutcome.AllowedOnlyOnce else it }
    }

    private suspend fun allowAfterSaving(method: String, params: JsonObject, id: String?): ApprovalOutcome {
        val saved = save(method, params)
        val outcome = answer(true, id)
        return if (outcome == ApprovalOutcome.Answered && !saved) ApprovalOutcome.AllowedOnlyOnce else outcome
    }

    private suspend fun save(method: String, params: JsonObject): Boolean {
        val reply = actions.call(method, params, sessionId) as? ActionReply.Answered ?: return false
        return reply.isOk && ((reply.result as? JsonObject)?.get("success") as? JsonPrimitive)?.booleanOrNull == true
    }

    private suspend fun answer(allowed: Boolean, id: String?, rememberKey: String? = null, rememberValue: String? = null): ApprovalOutcome =
        outcomeOf(actions.call("resolvePermission", paramsOf(allowed, id, rememberKey, rememberValue), sessionId))

    companion object {
        /** A remember choice rides only on an allowing answer. */
        internal fun paramsOf(allowed: Boolean, id: String?, rememberKey: String? = null, rememberValue: String? = null): JsonObject = buildJsonObject {
            put("allowed", allowed)
            id?.let { put("toolCallId", it) }
            if (allowed && rememberKey != null && rememberValue != null) put(rememberKey, rememberValue)
        }

        /** A choice without a scope comes from a computer that knows only one list. */
        internal fun commandParams(option: RememberOption, id: String?): JsonObject = buildJsonObject {
            put("prefixes", stringArray(option.names))
            option.scope?.let { scope ->
                put("scope", scope)
                id?.let { put("toolCallId", it) }
            }
        }

        internal fun outcomeOf(reply: ActionReply): ApprovalOutcome {
            if (reply !is ActionReply.Answered) return ApprovalOutcome.Failed(AsksModel.NO_REPLY)
            val result: JsonElement? = reply.result
            if (result.isStaleAsk()) return ApprovalOutcome.Stale
            val body = result as? JsonObject
            if ((body?.get("success") as? JsonPrimitive)?.booleanOrNull == true) return ApprovalOutcome.Answered
            val reason = (body?.get("reason") as? JsonPrimitive)?.contentOrNull ?: (body?.get("error") as? JsonPrimitive)?.contentOrNull
            return ApprovalOutcome.Failed(reason ?: "status_${reply.status}")
        }
    }
}
