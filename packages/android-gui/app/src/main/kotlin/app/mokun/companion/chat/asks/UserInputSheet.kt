package app.mokun.companion.chat.asks

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunTextField
import app.mokun.design.components.SendCircle
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.asks.UserInputAnswerComposer
import app.mokun.kit.asks.UserInputMove
import app.mokun.kit.asks.UserInputStepKind
import app.mokun.kit.asks.UserInputStepPresentation
import app.mokun.kit.asks.UserInputSubmission

/** What the sheet may do; every one of them is an answer to the runtime and none runs twice at once. */
internal class UserInputActions(
    val onSubmit: (UserInputSubmission, UserInputMove?) -> Unit,
    val onBack: () -> Unit,
    val onCancel: () -> Unit,
)

/**
 * The runtime's blocking question. It cannot be swiped away: Cancel answers it as cancelled, Back on a walked
 * step goes one step back, and Back on the first one does nothing. A questionnaire of several steps shows
 * its progress and sends every answer at its last step.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun UserInputSheet(request: PendingInput, busy: Boolean, notice: AsksNotice?, hostKind: HostKind, actions: UserInputActions) {
    val colors = MokunTheme.colors
    val presentation = presentationOf(request)
    ModalBottomSheet(
        onDismissRequest = {},
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = { it != SheetValue.Hidden }),
        shape = RoundedCornerShape(topStart = Radius.sheet, topEnd = Radius.sheet),
        containerColor = colors.windowBackground,
        scrimColor = colors.scrim,
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false),
    ) {
        BackHandler(enabled = true) { if (presentation.walksSteps && !presentation.isFirstStep && !busy) actions.onBack() }
        UserInputContent(request, busy, notice, hostKind, actions)
    }
}

internal fun presentationOf(request: PendingInput): UserInputStepPresentation = UserInputStepPresentation.of(
    kind = request.kind,
    hasOptions = request.options.isNotEmpty(),
    allowFreeform = request.allowFreeform,
    multiSelect = request.multiSelect,
    stepIndex = request.stepIndex,
    stepCount = request.stepCount,
)

/** The sheet's content, apart from the sheet so it can be shown and tested on its own. */
@Composable
internal fun UserInputContent(request: PendingInput, busy: Boolean, notice: AsksNotice?, hostKind: HostKind, actions: UserInputActions) {
    val colors = MokunTheme.colors
    val presentation = presentationOf(request)
    val restored = remember(request.id, request.stepIndex, request.question) { request.answered?.restored() }
    var text by remember(request.id, request.stepIndex, request.question) { mutableStateOf(restored?.second.orEmpty()) }
    var selected by remember(request.id, request.stepIndex, request.question) { mutableStateOf(restored?.first.orEmpty()) }
    val stepAnswer = UserInputAnswerComposer.stepAnswer(request.choices, selected, text, presentation.isMultiSelect)
    val pending = if (presentation.isMultiSelect) UserInputAnswerComposer.multi(request.choices, selected, text) else UserInputAnswerComposer.typed(text)
    val context = androidx.compose.ui.platform.LocalContext.current
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Space.s20, vertical = Space.s16),
        verticalArrangement = Arrangement.spacedBy(Space.s14),
    ) {
        TopBar(presentation, busy, stepAnswer != null, actions) { stepAnswer?.let { actions.onSubmit(it, presentation.forwardMove) } }
        SelectionContainer {
            Text(request.question ?: stringResource(R.string.asks_input_default_question), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
        }
        request.reason?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.body, color = colors.inkSecondary)) }
        presentation.fallbackHint?.let { Text(stringResource(hintOf(it)), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
        if (presentation.showsOptions) {
            Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
                request.options.forEach { option ->
                    OptionRow(option, option.id in selected, presentation.isMultiSelect, busy) {
                        when {
                            presentation.isMultiSelect -> selected = UserInputAnswerComposer.toggled(selected, option.id)
                            presentation.walksSteps -> {
                                selected = setOf(option.id)
                                if (!presentation.isLastStep && !busy) actions.onSubmit(UserInputAnswerComposer.single(app.mokun.kit.asks.UserInputChoice(option.id, option.label)), UserInputMove.NEXT)
                            }
                            else -> actions.onSubmit(UserInputAnswerComposer.single(app.mokun.kit.asks.UserInputChoice(option.id, option.label)), null)
                        }
                    }
                }
            }
        }
        if (presentation.walksSteps) {
            if (presentation.showsFreeformField) AnswerField(request, text, { text = it }, busy, ImeAction.Next) { stepAnswer?.let { actions.onSubmit(it, presentation.forwardMove) } }
            if (presentation.isLastStep) {
                MokunButton(
                    stringResource(R.string.asks_input_send),
                    onClick = { stepAnswer?.let { if (!busy) actions.onSubmit(it, presentation.forwardMove) } },
                    enabled = stepAnswer != null && !busy,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        } else if (presentation.showsAnswerRow) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.Bottom) {
                if (presentation.showsFreeformField) {
                    AnswerField(request, text, { text = it }, busy, ImeAction.Send, Modifier.weight(1f)) { pending?.let { actions.onSubmit(it, null) } }
                }
                SendCircle(
                    stringResource(R.string.asks_input_send_answer),
                    onClick = { pending?.let { if (!busy) actions.onSubmit(it, null) } },
                    enabled = pending != null && !busy,
                )
            }
        }
        notice?.let { Text(it.text(context, hostKind), style = MokunText.chrome(TypeSize.caption, color = colors.danger)) }
    }
}

@Composable
private fun TopBar(presentation: UserInputStepPresentation, busy: Boolean, canMoveOn: Boolean, actions: UserInputActions, onForward: () -> Unit) {
    val colors = MokunTheme.colors
    Box(Modifier.fillMaxWidth().heightIn(min = TouchTarget), contentAlignment = Alignment.Center) {
        MokunButton(stringResource(R.string.asks_input_cancel), onClick = { if (!busy) actions.onCancel() }, look = ButtonLook.Quiet, enabled = !busy, modifier = Modifier.align(Alignment.CenterStart))
        Text(stringResource(R.string.asks_input_title), style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.ink))
        presentation.progress?.let { progress ->
            Row(Modifier.align(Alignment.CenterEnd), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
                StepButton(AppGlyphs.CaretLeft, stringResource(R.string.asks_input_previous), !presentation.isFirstStep && !busy, actions.onBack)
                Text(stringResource(R.string.asks_input_progress, progress.current, progress.total), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, colors.inkSecondary))
                StepButton(AppGlyphs.CaretRight, stringResource(R.string.asks_input_next), !presentation.isLastStep && canMoveOn && !busy, onForward)
            }
        }
    }
}

@Composable
private fun StepButton(glyph: Int, label: String, enabled: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Row(
        Modifier.heightIn(min = TouchTarget).clickable(enabled = enabled, onClick = onClick).padding(horizontal = Space.s8),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MokunIcon(glyph, label, size = IconSize.caption, tint = if (enabled) colors.ink else colors.inkMuted)
    }
}

@Composable
private fun OptionRow(option: UserInputOption, isSelected: Boolean, multi: Boolean, busy: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.panel)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = TouchTarget)
            .background(if (isSelected) colors.accentFill.copy(alpha = Opacity.tint) else colors.panelMuted, shape)
            .border(BorderStroke(if (isSelected) 1.5.dp else 1.dp, if (isSelected) colors.accentFill else colors.borderSoft), shape)
            .clickable(enabled = !busy, role = if (multi) Role.Checkbox else Role.Button, onClick = onClick)
            .semantics { selected = isSelected }
            .padding(horizontal = Space.s14, vertical = Space.s12),
        horizontalArrangement = Arrangement.spacedBy(Space.s10),
    ) {
        if (multi) MokunIcon(if (isSelected) ComposerGlyphs.CheckSquare else ComposerGlyphs.Square, null, size = IconSize.large, tint = if (isSelected) colors.ink else colors.inkMuted)
        Column(verticalArrangement = Arrangement.spacedBy(Space.s4)) {
            Text(option.label, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
            option.description?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkMuted)) }
        }
    }
}

@Composable
private fun AnswerField(request: PendingInput, value: String, onChange: (String) -> Unit, busy: Boolean, ime: ImeAction, modifier: Modifier = Modifier, onDone: () -> Unit) {
    MokunTextField(
        value = value,
        onValueChange = { if (!busy) onChange(it) },
        placeholder = request.placeholder ?: stringResource(R.string.asks_input_placeholder),
        singleLine = false,
        radius = Radius.panel,
        modifier = modifier.fillMaxWidth(),
        keyboardOptions = KeyboardOptions(imeAction = ime),
        keyboardActions = KeyboardActions(onNext = { onDone() }, onSend = { onDone() }),
    )
}

private fun hintOf(kind: UserInputStepKind): Int = when (kind) {
    UserInputStepKind.TREE_SELECT -> R.string.asks_input_hint_tree
    UserInputStepKind.FILE_SELECT -> R.string.asks_input_hint_file
    else -> R.string.asks_input_hint_form
}
