package app.mokun.companion.chat.composer

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.ApprovalMode
import app.mokun.companion.R
import app.mokun.companion.chats.FolderAwayLine
import app.mokun.companion.chats.folderAway
import app.mokun.companion.files.FullScreenDialog
import app.mokun.companion.notify.LocalNotifyHub
import app.mokun.companion.outbox.WaitingMessages
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.share.ShareIntoDraft
import app.mokun.companion.shell.ChatTarget
import app.mokun.companion.speech.DictationButton
import app.mokun.companion.speech.DictationNotice
import app.mokun.companion.speech.TalkButton
import app.mokun.companion.speech.TalkModeScreen
import app.mokun.companion.speech.rememberCanTalk
import app.mokun.companion.speech.rememberDictation
import app.mokun.companion.speech.talkSessionId
import app.mokun.design.components.MokunDialog
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.tokens.Space
import kotlinx.coroutines.launch

/** Holds the composer of one chat across a rotation or a trip to another screen. */
internal class ComposerViewModel(link: ChatLink, deps: ComposerDeps) : ViewModel() {
    val model = ComposerModel(viewModelScope, link, deps)

    fun saveNow() {
        viewModelScope.launch { model.save() }
    }
}

@Composable
internal fun rememberComposerModel(chat: ChatHandle): ComposerModel {
    val context = LocalContext.current
    val link = remember(chat) { ChatLink.of(chat) }
    val asker = LocalNotifyHub.current?.asker
    val factory = remember(link) {
        val stores = ComposerStores.of(context)
        val keeping = chat.hostHandle.keeping
        val outbox = keeping?.outbox?.composerFor(chat.outboxSurface) ?: ComposerOutbox.None
        val deps = ComposerDeps(stores.drafts, stores.files, stores.settings, AndroidImageCodec, outbox, onSent = { asker?.onFirstUsefulMoment(keeping?.computerLevel) }, unsaved = stores.unsaved)
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T = ComposerViewModel(link, deps) as T
        }
    }
    val model = viewModel<ComposerViewModel>(key = "composer-${link.hostId}-${chat.outboxSurface}-${link.chatKey}", factory = factory).model
    // The model outlives a change of the draft's choices; the key stays, so the text does too.
    SideEffect { model.retarget(link) }
    return model
}

/** For the transcript: open a message for editing, or put text into the field. */
@Composable
fun rememberComposerController(chat: ChatHandle): ComposerController = rememberComposerModel(chat)

/**
 * The composer of the chat on screen: the follow-ups waiting for the running turn, the notice, the files
 * waiting for the send, and the plus beside the field. Everything it shows follows the model; a draft chat
 * has no chat on the computer until its first send.
 */
@Composable
fun ComposerPane(chat: ChatHandle, shell: ShellActions, modifier: Modifier = Modifier) {
    val model = rememberComposerModel(chat)
    model.adopt = shell::adopt
    val ui by model.ui.collectAsStateWithLifecycle()
    val plus by model.plus.collectAsStateWithLifecycle()
    val pendingEdit by model.pendingEdit.collectAsStateWithLifecycle()
    val haptics = LocalHaptics.current
    LaunchedEffect(model) { model.haptics.collect(haptics::perform) }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { model.saveFromUi() }
    val launchers = rememberAttachLaunchers(model)
    var showPlus by rememberSaveable { mutableStateOf(false) }
    if (chat.target is ChatTarget.Draft) ShareIntoDraft(model)
    val dictation = key(model) { rememberDictation(model.state.text(), model::dictated) }
    var talkIn by rememberSaveable { mutableStateOf<String?>(null) }
    val canTalk = rememberCanTalk(chat, model.state.text().isEmpty() && ui.chips.isEmpty() && !ui.generating && !ui.sending && !ui.editing)
    if (talkIn != null && talkIn == chat.talkSessionId()) {
        FullScreenDialog({ talkIn = null }) { TalkModeScreen(chat, shell) { talkIn = null } }
        // The conversation belongs to this stay in the chat: coming back later does not reopen it.
        DisposableEffect(talkIn) { onDispose { talkIn = null } }
    }
    Column(modifier) {
        // The notice says the same after a send that could not wait, so it is not said twice.
        if (chat.hostHandle.chats.folderAway((chat.target as? ChatTarget.Chat)?.session?.id) && ui.notice != ComposerNotice.FolderAway) {
            FolderAwayLine(Modifier.padding(horizontal = Space.s12, vertical = Space.s6))
        }
        WaitingMessages(chat, ui.hostKind) { model.append(it) }
        dictation?.let { DictationNotice(it) }
        ComposerContent(ui, model, onPlus = { model.openPlus(); showPlus = true }) {
            dictation?.let { DictationButton(it) }
            if (canTalk && dictation?.state?.active != true) TalkButton({ model.talk { talkIn = it } })
        }
    }
    if (showPlus) {
        LaunchedEffect(model) { model.followPlus() }
        PlusSheet(
            plus = plus,
            canAttach = ui.canAttachMore,
            onDismiss = { showPlus = false },
            actions = PlusActions(
                photo = launchers.photo,
                camera = launchers.camera,
                file = launchers.file,
                setThinking = model::setThinking,
                setMode = { model.setMode(it) },
                setModel = model::setModel,
                toggleServer = model::toggleServer,
                pickCommand = model::insertCommand,
                confirmFullAuto = { model.setMode(ApprovalMode.FullAuto, confirmed = true) },
                dismissFullAuto = model::dismissFullAuto,
            ),
        )
    }
    pendingEdit?.let {
        MokunDialog(
            title = stringResource(R.string.composer_replace_title),
            confirmLabel = stringResource(R.string.composer_replace_confirm),
            dismissLabel = stringResource(R.string.composer_cancel),
            onConfirm = model::confirmPendingEdit,
            onDismiss = model::dismissPendingEdit,
            message = stringResource(R.string.composer_replace_message),
            destructive = true,
        )
    }
}

/** The pane's body without its sheets, so each state can be shown and tested on its own. */
@Composable
internal fun ComposerContent(ui: ComposerUi, model: ComposerModel, modifier: Modifier = Modifier, onPlus: () -> Unit, speech: @Composable () -> Unit = {}) {
    val context = LocalContext.current
    val chatPlaceholders = stringArrayResource(R.array.composer_placeholders_chat)
    val codePlaceholders = stringArrayResource(R.array.composer_placeholders_code)
    val calm = remember(ui.isCode, chatPlaceholders, codePlaceholders) { (if (ui.isCode) codePlaceholders else chatPlaceholders).random() }
    val placeholder = if (ui.generating) stringResource(R.string.composer_steer_placeholder) else calm
    Column(modifier.fillMaxWidth().testTag("ComposerPane")) {
        if (ui.queue.isNotEmpty()) {
            QueueList(ui.queue, ui.queueRefusal, ui.hostKind, model::steer, model::removeQueued, model::clearQueue, model::editQueued)
        }
        Column(Modifier.padding(horizontal = Space.s12).padding(top = Space.s8, bottom = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
            if (ui.editing) EditingBanner(onCancel = model::cancelEdit)
            ui.notice?.let { NoticeRow(it, ui.hostKind, model::dismissNotice) }
            if (ui.chips.isNotEmpty()) AttachmentChips(ui.chips, model::removeChip, model::showChipLimitation)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.Bottom) {
                PlusControl(ui.uploading, onPlus)
                Capsule(Modifier.weight(1f)) {
                    ComposerField(
                        state = model.state.field,
                        placeholder = placeholder,
                        onTyped = model::typed,
                        onImages = { uris -> model.documents(uris.map { PickedUri(context.contentResolver, it) }) },
                        modifier = Modifier.weight(1f).padding(vertical = Space.s12),
                    )
                    speech()
                    TrailingControls(ui.trailing, ui.editing, ui.generating, model::submit, model::stop)
                }
            }
        }
    }
}
