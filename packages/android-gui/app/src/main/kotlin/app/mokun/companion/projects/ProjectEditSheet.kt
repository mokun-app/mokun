package app.mokun.companion.projects

import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.runtime.remember
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunSheet
import app.mokun.design.components.MokunTextField
import app.mokun.design.components.SectionHeader
import app.mokun.design.icons.AppGlyphs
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
        Column(Modifier.fillMaxWidth().heightIn(max = SHEET_MAX_HEIGHT).padding(horizontal = Space.s20).testTag("ProjectEditSheet")) {
            SheetHead(ui, editor::save)
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(vertical = Space.s12),
                verticalArrangement = Arrangement.spacedBy(Space.s12),
            ) {
                ui.failure?.let { Text(failureText(it, creating = ui.creating), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.danger)) }
                NameField(ui, editor)
                SectionHeader(stringResource(R.string.project_color), horizontalPadding = Space.s0)
                ColorPicker(ui.color, editor::setColor)
                SectionHeader(stringResource(R.string.project_icon), horizontalPadding = Space.s0)
                IconPicker(ui.icon, ui.color, editor::setIcon)
                SectionHeader(stringResource(R.string.project_instructions_field), horizontalPadding = Space.s0)
                InstructionsField(ui, editor)
            }
        }
    }
}

/** The title and the one action, above the scrolling fields so the action is always in reach. */
@Composable
private fun SheetHead(ui: EditorUi, onSave: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
        Text(
            stringResource(if (ui.creating) R.string.project_new else R.string.project_edit),
            Modifier.weight(1f).semantics { heading() },
            style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold),
        )
        MokunButton(stringResource(if (ui.creating) R.string.project_create else R.string.action_save), onSave, Modifier.testTag("ProjectSave"), enabled = ui.canSave)
    }
}

/** A new project starts with its name; an existing one opens to be read first. */
@Composable
private fun NameField(ui: EditorUi, editor: ProjectEditor) {
    val focus = remember { FocusRequester() }
    MokunTextField(ui.name, editor::setName, stringResource(R.string.project_name), Modifier.fillMaxWidth().focusRequester(focus))
    LaunchedEffect(ui.creating) { if (ui.creating) focus.requestFocus() }
}

@Composable
private fun InstructionsField(ui: EditorUi, editor: ProjectEditor) {
    when (ui.instructionsState) {
        InstructionsState.Loading -> Text(stringResource(R.string.project_instructions_loading), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkMuted))
        else -> {
            val label = stringResource(R.string.project_instructions_field)
            MokunTextField(ui.instructions, editor::setInstructions, "", Modifier.fillMaxWidth().semantics { contentDescription = label }, singleLine = false)
        }
    }
    if (ui.instructionsState == InstructionsState.Failed) {
        Text(stringResource(R.string.project_instructions_failed), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkSecondary))
        MokunButton(stringResource(R.string.action_retry), editor::loadInstructions, look = ButtonLook.Bordered)
    }
}

@Composable
private fun ColorPicker(selected: String, onPick: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        ProjectAppearance.colorIds.forEach { id ->
            val name = stringResource(ProjectLabels.color(id) ?: R.string.project_color)
            val on = id == selected
            Box(
                Modifier.size(TouchTarget).semantics { role = Role.RadioButton; this.selected = on; contentDescription = name }.clickable { onPick(id) },
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier.size(Space.s32).background(ProjectAppearance.themed(id), CircleShape)
                        .let { if (on) it.border(BorderStroke(2.dp, MokunTheme.colors.ink), CircleShape) else it },
                    contentAlignment = Alignment.Center,
                ) { if (on) MokunIcon(AppGlyphs.Check, null, size = IconSize.toolbar, tint = MokunTheme.colors.panelBackground) }
            }
        }
    }
}

@Composable
private fun IconPicker(selected: String, color: String, onPick: (String) -> Unit) {
    val tint = ProjectAppearance.themed(color)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        ProjectAppearance.pickerIcons.forEach { id ->
            val name = stringResource(ProjectLabels.icon(id) ?: R.string.project_icon)
            val on = id == selected
            Box(
                Modifier.size(TouchTarget)
                    .let { if (on) it.background(tint.copy(alpha = SELECTED_ALPHA), RoundedCornerShape(Radius.panel)) else it }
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

private val SHEET_MAX_HEIGHT = 560.dp
