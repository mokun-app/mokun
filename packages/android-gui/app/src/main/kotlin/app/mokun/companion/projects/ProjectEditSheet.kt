package app.mokun.companion.projects

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.ChromePill
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunSheet
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The create / edit sheet of a project; [onSaved] gets the project's id once the computer holds it. */
@Composable
fun ProjectEditSheet(editor: ProjectEditor, onDismiss: () -> Unit, onSaved: (String) -> Unit) {
    val ui by editor.ui.collectAsState()
    LaunchedEffect(ui.savedId) { ui.savedId?.let(onSaved) }
    MokunSheet(onDismiss) {
        Column(Modifier.fillMaxWidth().heightIn(max = SHEET_MAX_HEIGHT).testTag("ProjectEditSheet")) {
            SheetHead(ui, onDismiss, editor::save)
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = Space.s24),
                verticalArrangement = Arrangement.spacedBy(Space.s4),
            ) {
                ui.failure?.let { Text(failureText(it, creating = ui.creating), Modifier.padding(horizontal = Space.s40, vertical = Space.s8), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.danger)) }
                GroupCard { NameRow(ui, editor) }
                GroupHeader(stringResource(R.string.project_color))
                GroupCard { ColorPicker(ui.color, editor::setColor) }
                GroupHeader(stringResource(R.string.project_instructions))
                GroupCard { InstructionsField(ui, editor) }
                InstructionsFooter(ui, editor)
                GroupHeader(stringResource(R.string.project_icon))
                GroupCard { IconPicker(ui.icon, ui.color, editor::setIcon) }
            }
        }
    }
}

/** Cancel, the title and the one action, above the scrolling fields so the action is always in reach. */
@Composable
private fun SheetHead(ui: EditorUi, onCancel: () -> Unit, onSave: () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(horizontal = Space.s16).padding(bottom = Space.s8)) {
        ChromePill(stringResource(R.string.action_cancel), onCancel, Modifier.align(Alignment.CenterStart))
        Text(
            stringResource(if (ui.creating) R.string.project_new else R.string.project_edit),
            Modifier.align(Alignment.Center).padding(horizontal = Space.s64).semantics { heading() },
            style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold), maxLines = 1,
        )
        ChromePill(
            stringResource(if (ui.creating) R.string.project_create else R.string.action_save), onSave,
            Modifier.align(Alignment.CenterEnd).testTag("ProjectSave"), strong = true, enabled = ui.canSave,
        )
    }
}

/** The project's look as it will be, beside its name; a new project starts with the name, an existing one opens to be read first. */
@Composable
private fun NameRow(ui: EditorUi, editor: ProjectEditor) {
    val focus = remember { FocusRequester() }
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth().padding(Space.s16), horizontalArrangement = Arrangement.spacedBy(Space.s12), verticalAlignment = Alignment.CenterVertically) {
        ProjectBadge(ui.icon, ui.color, side = PREVIEW_SIDE, glyph = IconSize.prominent)
        BasicTextField(
            value = ui.name,
            onValueChange = editor::setName,
            modifier = Modifier.weight(1f).defaultMinSize(minHeight = TouchTarget).focusRequester(focus),
            singleLine = true,
            textStyle = MokunText.chrome(TypeSize.heading),
            cursorBrush = SolidColor(colors.ink),
            decorationBox = { inner ->
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
                    if (ui.name.isEmpty()) Text(stringResource(R.string.project_name), style = MokunText.chrome(TypeSize.heading, color = colors.inkMuted), maxLines = 1)
                    inner()
                }
            },
        )
    }
    LaunchedEffect(ui.creating) { if (ui.creating) focus.requestFocus() }
}

@Composable
private fun InstructionsField(ui: EditorUi, editor: ProjectEditor) {
    val colors = MokunTheme.colors
    val label = stringResource(R.string.project_instructions_field)
    when (ui.instructionsState) {
        InstructionsState.Loading -> Text(stringResource(R.string.project_instructions_loading), Modifier.padding(Space.s16), style = MokunText.chrome(TypeSize.label, color = colors.inkMuted))
        else -> BasicTextField(
            value = ui.instructions,
            onValueChange = editor::setInstructions,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
            minLines = 3,
            textStyle = MokunText.chrome(TypeSize.body),
            cursorBrush = SolidColor(colors.ink),
            decorationBox = { inner ->
                Box(Modifier.fillMaxWidth().padding(Space.s16)) {
                    if (ui.instructions.isEmpty()) Text(label, style = MokunText.chrome(TypeSize.body, color = colors.inkMuted))
                    inner()
                }
            },
        )
    }
}

/** What the instructions are for, or why they could not be loaded and how to try again. */
@Composable
private fun InstructionsFooter(ui: EditorUi, editor: ProjectEditor) {
    if (ui.instructionsState == InstructionsState.Failed) {
        Column(Modifier.padding(bottom = Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
            GroupFooter(stringResource(R.string.project_instructions_failed))
            MokunButton(stringResource(R.string.action_retry), editor::loadInstructions, Modifier.padding(horizontal = Space.s40), look = ButtonLook.Bordered)
        }
    } else {
        GroupFooter(stringResource(R.string.project_instructions_footer))
    }
}

@Composable
private fun ColorPicker(selected: String, onPick: (String) -> Unit) {
    FlowRow(Modifier.fillMaxWidth().padding(Space.s12), horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        ProjectAppearance.colorIds.forEach { id ->
            val name = stringResource(ProjectLabels.color(id) ?: R.string.project_color)
            val on = id == selected
            Box(
                Modifier.size(TouchTarget).semantics { role = Role.RadioButton; this.selected = on; contentDescription = name }.clickable { onPick(id) },
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier.size(SWATCH_SIDE).background(ProjectAppearance.themed(id), CircleShape)
                        .let { if (on) it.border(BorderStroke(SELECTED_RING, MokunTheme.colors.ink), CircleShape) else it },
                )
            }
        }
    }
}

@Composable
private fun IconPicker(selected: String, color: String, onPick: (String) -> Unit) {
    val tint = ProjectAppearance.themed(color)
    FlowRow(Modifier.fillMaxWidth().padding(Space.s12), horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        ProjectAppearance.pickerIcons.forEach { id ->
            val name = stringResource(ProjectLabels.icon(id) ?: R.string.project_icon)
            val on = id == selected
            Box(
                Modifier.size(TouchTarget)
                    .let { if (on) it.background(tint.copy(alpha = SELECTED_ALPHA), RoundedCornerShape(Radius.control)) else it }
                    .semantics { role = Role.RadioButton; this.selected = on; contentDescription = name }
                    .clickable { onPick(id) },
                contentAlignment = Alignment.Center,
            ) { MokunIcon(ProjectAppearance.codePoint(id), null, size = IconSize.large, tint = if (on) tint else MokunTheme.colors.inkSecondary) }
        }
    }
}

@Composable
internal fun failureText(failure: ProjectFailure, creating: Boolean): String = when (failure) {
    is ProjectFailure.Refused -> failure.reason ?: stringResource(if (creating) R.string.project_create_failed else R.string.project_change_failed)
    ProjectFailure.NoAnswer -> stringResource(R.string.project_no_answer)
}

/** Fraction of the project colour behind the chosen icon. @provenance design */
private const val SELECTED_ALPHA = 0.18f

private val SHEET_MAX_HEIGHT = 640.dp

/** The preview tile beside the name, the iPhone's. */
private val PREVIEW_SIDE = 46.dp

/** A colour swatch inside its 48 dp touch target. */
private val SWATCH_SIDE = 34.dp

/** The ring around the chosen swatch. */
private val SELECTED_RING = 2.5.dp
