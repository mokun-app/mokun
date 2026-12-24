package app.mokun.companion.chat.composer

import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.SessionSummary
import app.mokun.design.haptics.Haptic
import app.mokun.kit.merge.ComposerTextMerge
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Everything a composer model is built from, so a test swaps each piece. */
internal class ComposerDeps(
    val drafts: DraftStore,
    val files: DraftFiles,
    val settings: ComposerSettings,
    val codec: ImageCodec,
    val outbox: ComposerOutbox = ComposerOutbox.None,
    /** A message was sent from here; the first one is the moment to ask for notifications. */
    val onSent: () -> Unit = {},
    val newId: () -> String = { UUID.randomUUID().toString() },
    /** Where an incognito composer is kept instead of [drafts]: in memory, for as long as the process. */
    val unsaved: DraftStore = MemoryDraftStore(),
    val now: () -> Long = System::currentTimeMillis,
)

/**
 * The composer of one chat or draft. It owns the field, what is attached and the queue's actions; the screen
 * reads [ui] and [plus] and calls the functions, and computes nothing. The text and the chips are saved per
 * chat and come back after the process was killed; an incognito chat's stay in memory only.
 */
@OptIn(FlowPreview::class)
internal class ComposerModel(
    private val scope: CoroutineScope,
    val link: ChatLink,
    private val deps: ComposerDeps,
) : ComposerController {
    val state = ComposerState()

    /** Told when a draft's first send has made its chat; the shell swaps the draft for it. */
    var adopt: (SessionSummary) -> Unit = {}
    val haptics = MutableSharedFlow<Haptic>(extraBufferCapacity = HAPTIC_BUFFER)

    private val attachments = AttachmentFlow(state, link, AttachmentPrep(deps.codec), deps.files, deps.now)
    private val queue = QueueFlow(link, haptics)
    private val servers = MutableStateFlow<Set<String>>(emptySet())
    private val send = SendFlow(state, link, attachments, deps.outbox, { servers.value.sorted() }, haptics, deps.newId, { adopt(it) }, deps.now, deps.onSent)
    private var running: Job? = null
    private val restored = MutableStateFlow(false)

    private val choices = PlusFlow(scope, link, deps.settings, servers, haptics, state)
    val plus: StateFlow<PlusUi> = choices.ui

    /** An edit asked for while the field holds unsent typing: the screen asks before it replaces it. */
    val pendingEdit = MutableStateFlow<PendingEdit?>(null)

    val ui: StateFlow<ComposerUi> = combine(
        link.state, state.textFlow, state.chips, state.files, combine(state.uploads, state.sending, state.editing, state.notice, queue.pendingSteer, ::Misc),
    ) { run, text, chips, files, misc -> compose(run, text, chips, files, misc) }
        .combine(queue.refusal) { ui, refusal -> ui.copy(queueRefusal = refusal) }
        .combine(link.connection) { ui, _ -> ui.copy(connected = link.isConnected) }
        .combine(link.hostKind) { ui, kind -> ui.copy(hostKind = kind) }
        .stateIn(scope, SharingStarted.Eagerly, ComposerUi())

    init {
        scope.launch { restore() }
        link.sessionId?.let { link.display(it) }
        loadServers()
        scope.launch { persist() }
        scope.launch { dropConnectionNotice() }
    }

    private fun loadServers() {
        scope.launch { servers.value = deps.settings.enabledServers(link.hostId, link.projectId) }
    }

    /**
     * The draft on screen may have other choices than the one this model was built for (incognito, project):
     * the text stays, the next send goes by [next], and what is saved of the draft follows.
     */
    fun retarget(next: ChatLink) {
        if (!link.retarget(next)) return
        loadServers()
        saveFromUi()
    }

    private fun compose(run: CompanionState, text: String, chips: List<AttachmentChip>, files: List<StoredFile>, misc: Misc): ComposerUi {
        val own = link.runState(run)
        val held = chips + files.map(::chipOf)
        val submit = ComposerButtons.canSubmit(text.isNotBlank(), held.isNotEmpty(), misc.uploads > 0, misc.sending)
        val generating = own?.generating == true
        return ComposerUi(
            generating = generating,
            trailing = ComposerButtons.of(generating, submit),
            canSubmit = submit,
            editing = misc.editing != null,
            uploading = misc.uploads > 0,
            sending = misc.sending,
            chips = held,
            queue = QueueRow.of(own?.composerQueue.orEmpty(), misc.steering),
            notice = misc.notice,
            canAttachMore = held.size < AttachmentLimits.MAX_PER_MESSAGE,
            approvalMode = own?.approvalMode ?: ApprovalMode.AcceptEdits,
            isCode = link.isCode,
        )
    }

    private class Misc(val uploads: Int, val sending: Boolean, val editing: String?, val notice: ComposerNotice?, val steering: Set<String>)

    /** The text typed into the field. */
    fun typed(value: String) = state.typed(value)

    /** Puts [text] into the field from outside it (a waiting message taken back, a share), after what is typed there. */
    fun append(text: String) {
        if (text.isNotEmpty()) state.setText(ComposerTextMerge.restored(state.text(), text))
    }

    /** The whole field text while words are being dictated into it. */
    fun dictated(text: String) = state.setText(text)

    /** Hands [open] the id of the chat to talk in; a draft's chat is made first. */
    fun talk(open: (String) -> Unit) {
        scope.launch { (link.sessionId ?: send.openDraft())?.let(open) }
    }

    /** Send, or the edit of a message when one is open. */
    fun submit() {
        val plan = send.begin() ?: return
        saveFromUi()
        running = scope.launch { if (plan.draft) send.deliverDraft(plan) else send.deliver(plan) }
    }

    /** Stops the run of this chat, and gives up any upload under way; the control lane takes the stop even while a body goes up. */
    fun stop() {
        val sessionId = link.sessionId ?: return
        haptics.tryEmit(Haptic.Stop)
        scope.launch { link.calls.stop(sessionId)?.let { state.post(ComposerNotice.Refused(it)) } }
    }

    fun openPlus() = choices.open()

    suspend fun followPlus() = choices.follow()

    fun setThinking(id: String) = choices.setThinking(id)

    fun setModel(row: ModelRow) = choices.setModel(row)

    fun setMode(mode: ApprovalMode, confirmed: Boolean = false) = choices.setMode(mode, confirmed)

    fun dismissFullAuto() = choices.dismissFullAuto()

    fun toggleServer(name: String, on: Boolean) = choices.toggleServer(name, on)

    fun dismissNotice() = state.post(null)

    fun showChipLimitation(chip: AttachmentChip) {
        chip.limitation?.let { state.post(ComposerNotice.ChipLimitation(chip.label, it)) }
    }

    fun removeChip(id: String) {
        haptics.tryEmit(Haptic.Tap)
        scope.launch { attachments.remove(id) }
    }

    fun photos(items: List<PickedItem>): Job = batch { attachments.photos(items) }

    fun documents(items: List<PickedItem>): Job = batch { attachments.documents(items) }

    private fun batch(work: suspend () -> BatchOutcome): Job =
        scope.launch {
            val outcome = work()
            state.post(ComposerNotice.of(outcome.failures))
            if (outcome.attached > 0) haptics.tryEmit(Haptic.Selection)
        }

    /** Opens a message for editing; the text replaces the draft only when the caller has asked. */
    private fun beginEdit(messageId: String, text: String) {
        haptics.tryEmit(Haptic.Selection)
        state.setText(text)
        state.editing.value = messageId
    }

    override fun requestEdit(messageId: String, text: String) {
        if (editWouldReplaceDraft()) {
            haptics.tryEmit(Haptic.Warning)
            pendingEdit.value = PendingEdit(messageId, text)
        } else {
            beginEdit(messageId, text)
        }
    }

    fun confirmPendingEdit() {
        pendingEdit.value?.let { beginEdit(it.messageId, it.text) }
        pendingEdit.value = null
    }

    fun dismissPendingEdit() {
        pendingEdit.value = null
    }

    override fun insertText(text: String) {
        val now = state.text()
        state.setText(if (now.isEmpty()) text else now + "\n" + text)
    }

    /** Whether an edit would throw away typing the user has not sent. */
    fun editWouldReplaceDraft(): Boolean = ComposerTextMerge.editReplacesDraft(state.text(), state.editing.value != null)

    fun cancelEdit() {
        state.editing.value = null
        state.setText("")
    }

    /** Puts a command or any text at the end of the field. */
    fun insertCommand(command: CommandHint) {
        state.setText(CommandFilter.insertion(command))
        haptics.tryEmit(Haptic.Selection)
    }

    fun steer(row: QueueRow) {
        scope.launch { queue.steer(row) }
    }

    fun removeQueued(row: QueueRow) {
        scope.launch { queue.remove(row.id) }
    }

    fun clearQueue() {
        scope.launch { queue.remove(null) }
    }

    fun editQueued(row: QueueRow, text: String) {
        scope.launch { queue.edit(row.id, text) }
    }

    fun dismissQueueRefusal() {
        queue.refusal.value = null
    }

    /** The notice leaves as soon as the computer answers, also when the line came back before anyone looked. */
    private suspend fun dropConnectionNotice() {
        combine(link.connection, state.notice) { _, notice -> outdated(notice) }
            .collect { stale -> if (stale) state.notice.update { notice -> notice.takeUnless(::outdated) } }
    }

    /** A notice about a send that could not go, once it could. */
    private fun outdated(notice: ComposerNotice?): Boolean =
        (notice == ComposerNotice.NeedsConnection || notice == ComposerNotice.FolderAway) && link.isConnected && !link.folderAway()

    private suspend fun restore() {
        val inMemory = deps.unsaved.load(link.hostId, link.chatKey)
        val record = if (inMemory.isEmpty) deps.drafts.load(link.hostId, link.chatKey) else inMemory
        if (state.text().isEmpty() && record.text.isNotEmpty()) state.setText(record.text)
        if (state.chips.value.isEmpty()) state.chips.value = record.chips
        if (state.files.value.isEmpty()) state.files.value = record.files
        state.createdSessionId.value = record.createdSessionId
        state.createdFor = link.draft.takeIf { record.createdSessionId != null }
        restored.value = true
    }

    private suspend fun persist() {
        val content = combine(restored, state.textFlow, state.chips, state.files, state.createdSessionId) { ok, _, _, _, _ -> ok }
        combine(content, state.unsent) { ok, _ -> ok }
            .debounce(SAVE_DELAY_MS)
            .collect { ok -> if (ok) save() }
    }

    fun saveFromUi() {
        scope.launch { save() }
    }

    /** Saves now; called when the screen stops, so the last keystroke is never lost to the delay; waits for the saved text to be back first. */
    suspend fun save() {
        restored.first { it }
        // Incognito never reaches the disk, so what was saved before it was turned on goes too.
        val incognito = link.incognito(link.state.value)
        val record = state.record(link.draft)
        deps.drafts.save(link.hostId, link.chatKey, if (incognito) DraftRecord() else record)
        deps.unsaved.save(link.hostId, link.chatKey, if (incognito) record else DraftRecord())
    }

    companion object {
        /** A save follows a pause in typing. @provenance design */
        const val SAVE_DELAY_MS = 400L
        private const val HAPTIC_BUFFER = 8
    }
}
