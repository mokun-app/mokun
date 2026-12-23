package app.mokun.companion.chat.asks

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.chat.composer.ChatLink
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** Holds the model of one chat's asks across a rotation or a trip to another screen. */
internal class AsksViewModel(link: ChatLink) : ViewModel() {
    val model = AsksModel(viewModelScope, link)
}

@Composable
private fun rememberAsksModel(chat: ChatHandle): AsksModel {
    val link = remember(chat) { ChatLink.of(chat) }
    val factory = remember(link) {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T = AsksViewModel(link) as T
        }
    }
    return viewModel<AsksViewModel>(key = "asks-${link.hostId}-${chat.outboxSurface}-${link.chatKey}", factory = factory).model
}

/**
 * The asks of the chat on screen, at the end of its transcript: the approval card and the line under it. The
 * question sheet opens over the screen once no approval is waiting. It wraps its content and shows nothing
 * while the chat has no ask.
 */
@Composable
fun AsksPane(chat: ChatHandle, shell: ShellActions, modifier: Modifier = Modifier) {
    val model = rememberAsksModel(chat)
    val ui by model.ui.collectAsStateWithLifecycle()
    val haptics = LocalHaptics.current
    LaunchedEffect(model) { model.haptics.collect(haptics::perform) }
    AsksContent(
        ui = ui,
        onDecide = model::decide,
        onDismissNotice = model::dismissNotice,
        input = UserInputActions(
            onSubmit = { submission, move -> model.answerInput(submission, move) },
            onBack = { model.answerInput(null, null, back = true) },
            onCancel = { model.answerInput(null, null, cancelled = true) },
        ),
        modifier = modifier,
    )
}

/** A plan-mode answer's card, for the transcript to place under the message that carries `planApproval`. */
@Composable
fun PlanApprovalCard(chat: ChatHandle, messageId: String, modifier: Modifier = Modifier) {
    val model = rememberAsksModel(chat)
    val ui by model.ui.collectAsStateWithLifecycle()
    val haptics = LocalHaptics.current
    LaunchedEffect(model) { model.haptics.collect(haptics::perform) }
    PlanApprovalCard(
        busy = ui.planBusy,
        notice = ui.planNotice,
        hostKind = ui.hostKind,
        onApprove = { model.resolvePlan(messageId, approve = true, feedback = null) },
        onRequestChanges = { model.resolvePlan(messageId, approve = false, feedback = it) },
        modifier = modifier,
    )
}

/** The pane's body without its model, so each state can be shown and tested on its own. */
@Composable
internal fun AsksContent(
    ui: AsksUi,
    onDecide: (ApprovalDecision) -> Unit,
    onDismissNotice: () -> Unit,
    input: UserInputActions,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    Column(modifier.padding(horizontal = Space.s16).testTag("AsksPane"), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        ui.permission?.let { ApprovalCard(it, ui.busy, ui.connected, ui.hostKind, onDecide) }
        ui.notice?.let { notice ->
            Text(
                notice.text(context, ui.hostKind),
                style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkSecondary),
                modifier = Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = onDismissNotice).wrapContentHeight(),
            )
        }
    }
    ui.input?.let { UserInputSheet(it, ui.busy, ui.notice.takeIf { n -> n == AsksNotice.InputNotReached }, ui.hostKind, input) }
}
