package app.mokun.companion.chat.composer

import app.mokun.client.wire.ApprovalMode
import app.mokun.design.haptics.Haptic
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * What the plus sheet shows and changes: the thinking level, the approval mode, the model, the connectors
 * of this project and the commands. The computer owns the first three; the choice is sent and the sheet
 * follows the state it broadcasts back, so a refused change leaves the old value on screen.
 */
internal class PlusFlow(
    private val scope: CoroutineScope,
    private val link: ChatLink,
    private val settings: ComposerSettings,
    private val enabled: MutableStateFlow<Set<String>>,
    private val haptics: MutableSharedFlow<Haptic>,
    private val composer: ComposerState,
) {
    private val data = MutableStateFlow(PlusUi())
    private val stored = MutableStateFlow("")
    val ui: StateFlow<PlusUi> get() = data

    /** Reads what the sheet needs that the state does not carry. */
    fun open() {
        refreshFromState()
        scope.launch {
            link.calls.thinkingMode()?.let { stored.value = it }
            refreshFromState()
        }
        scope.launch {
            data.update { it.copy(commands = link.calls.commands(), commandsLoaded = true) }
        }
        scope.launch {
            val rows = link.calls.mcpServers(link.workspaceRoot)
            data.update { it.copy(servers = rows, serversLoaded = true, enabledServers = enabled.value) }
        }
    }

    /** Keeps the open sheet on the state the computer broadcasts; runs as long as the sheet stands. */
    suspend fun follow() {
        link.state.collect { refreshFromState() }
    }

    private fun refreshFromState() {
        // A draft has no run of its own yet: the models on offer are the computer's, whatever chat it has open.
        val run = link.runState(link.state.value) ?: link.state.value.takeIf { link.draft != null }
        val picked = composer.draftModel.value
        val model = picked?.model ?: run?.activeModel
        val caps = run?.chatThinkingCapabilities
        val shown = ThinkingChoices.effective(stored.value, caps, run?.chatThinkingEffective)
        val groups = ModelChoices.groups(run?.modelChoices, run?.availableModels.orEmpty(), picked?.provider ?: run?.activeProvider, model)
        data.update {
            it.copy(
                thinking = ThinkingChoices.choices(caps),
                thinkingShown = shown,
                thinkingLabel = ThinkingChoices.currentLabel(stored.value, caps, run?.chatThinkingEffective),
                thinkingControllable = caps?.isControllable ?: true,
                modelGroups = groups,
                modelLabel = model,
                enabledServers = enabled.value,
                catalog = run?.toolDiagnostics?.chatToolCatalog.orEmpty(),
                approvalMode = if (link.draft != null) composer.draftMode.value ?: ApprovalMode.AcceptEdits else run?.approvalMode ?: ApprovalMode.AcceptEdits,
                projectName = link.projectName,
                hostKind = link.hostKind.value,
            )
        }
    }

    fun setThinking(id: String) {
        haptics.tryEmit(Haptic.Selection)
        scope.launch {
            if (link.calls.setThinkingMode(id)) {
                stored.value = id
                refreshFromState()
            } else {
                composer.post(ComposerNotice.NoAnswer)
            }
        }
    }

    fun setModel(row: ModelRow) {
        if (row.pause != null) return
        haptics.tryEmit(Haptic.Selection)
        val sessionId = link.sessionId
        if (sessionId == null) {
            composer.draftModel.value = row
            return refreshFromState()
        }
        scope.launch { link.calls.setModel(sessionId, row.model, row.provider)?.let { composer.post(ComposerNotice.Refused(it)) } }
    }

    /** Full auto asks once per computer first; [confirmed] is the answer to that question. */
    fun setMode(mode: ApprovalMode, confirmed: Boolean) {
        val sessionId = link.sessionId
        val current = if (sessionId == null) composer.draftMode.value else link.runState(link.state.value)?.approvalMode
        scope.launch {
            val seen = settings.fullAutoAcknowledged(link.hostId)
            if (!confirmed && FullAutoConsent.needsConfirmation(mode, current, seen)) {
                data.update { it.copy(confirmFullAuto = true) }
                return@launch
            }
            if (mode == ApprovalMode.FullAuto && !seen) settings.acknowledgeFullAuto(link.hostId)
            data.update { it.copy(confirmFullAuto = false) }
            haptics.tryEmit(Haptic.Selection)
            if (sessionId == null) {
                composer.draftMode.value = mode
                return@launch refreshFromState()
            }
            link.calls.setApprovalMode(sessionId, mode)?.let { composer.post(ComposerNotice.ApprovalModeRefused(it)) }
        }
    }

    fun dismissFullAuto() = data.update { it.copy(confirmFullAuto = false) }

    fun toggleServer(name: String, on: Boolean) {
        haptics.tryEmit(Haptic.Selection)
        enabled.update { if (on) it + name else it - name }
        data.update { it.copy(enabledServers = enabled.value) }
        scope.launch { settings.setServer(link.hostId, link.projectId, name, on) }
    }
}
