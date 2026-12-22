package app.mokun.companion.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.ChromePill
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.MokunSheet
import app.mokun.design.components.MokunTextField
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

private val MESSAGE_MAX = 240.dp

/** The page's own prompts as the iPhone shows them: dialogs as alerts, a list or a sign-in as a sheet. */
@Composable
internal fun BrowserPrompts(ui: BrowserUi, model: BrowserViewModel, hostKind: HostKind) {
    val prompt = ui.prompt ?: return
    when (val kind = prompt.kind) {
        is BrowserPrompt.Kind.Dialog -> DialogPrompt(prompt, kind, model)
        is BrowserPrompt.Kind.ComputerOnly -> {
            val host = hostNoun(hostKind)
            PromptAlert(
                prompt.site, stringResource(if (kind.file) R.string.browser_prompt_file else R.string.browser_prompt_passkey, host),
                onOk = { model.hide(prompt) }, onCancel = null, onDismiss = { model.hide(prompt) },
            )
        }
        is BrowserPrompt.Kind.Select -> SelectSheet(prompt, kind, model)
        is BrowserPrompt.Kind.Auth -> AuthSheet(prompt, kind, model)
    }
}

@Composable
private fun DialogPrompt(prompt: BrowserPrompt, kind: BrowserPrompt.Kind.Dialog, model: BrowserViewModel) {
    var text by remember(prompt.id) { mutableStateOf(kind.defaultValue) }
    val asks = kind.type == "prompt"
    PromptAlert(
        prompt.site, kind.message,
        onOk = { model.answer(prompt, accept = true, value = if (asks) text else null) },
        onCancel = if (kind.type == "alert") null else ({ model.answer(prompt, accept = false) }),
        onDismiss = { if (kind.type == "alert") model.answer(prompt, accept = true) else model.answer(prompt, accept = false) },
    ) {
        if (asks) MokunTextField(text, { text = it }, "", Modifier.fillMaxWidth().testTag("BrowserPromptField"))
    }
}

/**
 * One alert in the app's dialog look; [onCancel] null is the single-button kind (an `alert()`). It is a plain dialog
 * window, not Material's AlertDialog, whose intrinsic measuring never settles around a text field.
 */
@Composable
private fun PromptAlert(site: String, message: String, onOk: () -> Unit, onCancel: (() -> Unit)?, onDismiss: () -> Unit, field: @Composable () -> Unit = {}) {
    val colors = MokunTheme.colors
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(dismissOnClickOutside = false)) {
        Column(
            Modifier.fillMaxWidth().testTag("BrowserPromptDialog").background(colors.panelBackground, RoundedCornerShape(Radius.sheet.coerceAtMost(Radius.group))).padding(Space.s24),
            verticalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            Text(stringResource(R.string.browser_prompt_says, site), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
            Text(message, Modifier.heightIn(max = MESSAGE_MAX).verticalScroll(rememberScrollState()), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
            field()
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                if (onCancel != null) TextButton(onClick = onCancel) { Text(stringResource(R.string.browser_prompt_cancel), style = MokunText.chrome(TypeSize.body, color = colors.ink)) }
                TextButton(onClick = onOk) { Text(stringResource(R.string.browser_prompt_ok), style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold, colors.ink)) }
            }
        }
    }
}

@Composable
private fun SelectSheet(prompt: BrowserPrompt, kind: BrowserPrompt.Kind.Select, model: BrowserViewModel) {
    val cancel = { model.answer(prompt, accept = false) }
    MokunSheet(onDismiss = cancel, modifier = Modifier.testTag("BrowserSelectSheet")) {
        SheetBar(stringResource(R.string.browser_prompt_choose), stringResource(R.string.browser_prompt_cancel), cancel, null)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = Space.s24)) {
            GroupCard {
                kind.options.forEachIndexed { index, option ->
                    if (index > 0) GroupDivider(Space.s0)
                    Row(
                        Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).alpha(if (option.disabled) Opacity.faint else 1f)
                            .clickable(enabled = !option.disabled, role = Role.Button) { model.answer(prompt, accept = true, index = index) }.padding(horizontal = Space.s16, vertical = Space.s10),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8),
                    ) {
                        Text(option.label, Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
                        if (index == kind.selected) MokunIcon(AppGlyphs.Check, null, size = IconSize.large)
                    }
                }
            }
        }
    }
}

/** The credentials live in this composition only: not in saved state, not in the model, and the password field is emptied once sent. */
@Composable
private fun AuthSheet(prompt: BrowserPrompt, kind: BrowserPrompt.Kind.Auth, model: BrowserViewModel) {
    var username by remember(prompt.id) { mutableStateOf("") }
    var password by remember(prompt.id) { mutableStateOf("") }
    val cancel = { model.answer(prompt, accept = false) }
    MokunSheet(onDismiss = cancel, modifier = Modifier.testTag("BrowserAuthSheet")) {
        val signIn = stringResource(R.string.browser_prompt_sign_in)
        SheetBar(signIn, stringResource(R.string.browser_prompt_cancel), cancel, signIn to {
            model.answer(prompt, accept = true, username = username, password = password)
            password = ""
        })
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = Space.s24)) {
            GroupHeader(stringResource(R.string.browser_prompt_sign_in_to, prompt.site))
            GroupCard {
                Column(Modifier.padding(horizontal = Space.s16, vertical = Space.s10), verticalArrangement = Arrangement.spacedBy(Space.s10)) {
                    MokunTextField(
                        username, { username = it }, stringResource(R.string.browser_prompt_username), Modifier.fillMaxWidth().testTag("BrowserAuthUser"),
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
                    )
                    SecretField(password, { password = it }, stringResource(R.string.browser_prompt_password), Modifier.fillMaxWidth().testTag("BrowserAuthPassword"))
                }
            }
            if (kind.realm.isNotEmpty()) GroupFooter(kind.realm)
        }
    }
}

/** Cancel on the left, the title between, the one confirming action on the right: the iPhone sheet's toolbar. */
@Composable
private fun SheetBar(title: String, cancel: String, onCancel: () -> Unit, confirm: Pair<String, () -> Unit>?) {
    Box(Modifier.fillMaxWidth().padding(horizontal = Space.s12), contentAlignment = Alignment.Center) {
        Text(title, Modifier.padding(horizontal = TouchTarget * 2), style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            ChromePill(cancel, onCancel, Modifier.testTag("BrowserPromptCancel"))
            Box(Modifier.weight(1f))
            if (confirm != null) ChromePill(confirm.first, confirm.second, Modifier.testTag("BrowserPromptConfirm"), strong = true)
        }
    }
}

/** A masked field in the look of [MokunTextField]; the design set has no masked one. */
@Composable
private fun SecretField(value: String, onValueChange: (String) -> Unit, placeholder: String, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.composer)
    BasicTextField(
        value, onValueChange, modifier, singleLine = true, textStyle = MokunText.chrome(TypeSize.body), cursorBrush = SolidColor(colors.ink),
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
        decorationBox = { inner ->
            Box(Modifier.defaultMinSize(minHeight = TouchTarget).background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(horizontal = Space.s14, vertical = Space.s10), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Text(placeholder, style = MokunText.chrome(TypeSize.body, color = colors.inkMuted), maxLines = 1)
                inner()
            }
        },
    )
}
