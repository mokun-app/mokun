package app.mokun.companion.browser

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.browser.PageInput

/** Glyphs this page needs that the shared set does not hold yet (Phosphor codepoints). */
private object BrowserGlyphs {
    const val CaretRight = 0xE13A
    const val Keyboard = 0xE2D8
}

@Composable
private fun BarAction(glyph: Int, description: String, enabled: Boolean = true, tag: String, onClick: () -> Unit) {
    Box(
        Modifier.size(TouchTarget).alpha(if (enabled) 1f else 0.4f).testTag(tag)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { MokunIcon(glyph, null, size = IconSize.large) }
}

@Composable
internal fun AddressBar(ui: BrowserUi, model: BrowserViewModel, onBack: () -> Unit) {
    val url = ui.state?.url.orEmpty().takeUnless { it == "about:blank" }.orEmpty()
    var text by remember(url) { mutableStateOf(url) }
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s8), verticalAlignment = Alignment.CenterVertically) {
        BarAction(AppGlyphs.Close, stringResource(R.string.browser_done), tag = "BrowserDone", onClick = onBack)
        MokunTextField(
            value = text,
            onValueChange = { text = it },
            placeholder = stringResource(R.string.browser_address_or_search),
            modifier = Modifier.weight(1f).testTag("BrowserAddress"),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onGo = { model.navigate(text) }),
        )
    }
}

/** What the page itself says is wrong, and the way out of it. */
@Composable
internal fun StatusLines(ui: BrowserUi, model: BrowserViewModel) {
    val colors = MokunTheme.colors
    val state = ui.state
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s16), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        if (!ui.connected) Line(stringResource(R.string.browser_not_connected), colors.warning)
        state?.loadError?.let { Line(stringResource(R.string.browser_load_failed, it), colors.danger) }
        if (state?.activeTabCrashed == true) {
            Line(stringResource(R.string.browser_crashed), colors.danger)
            MokunButton(stringResource(R.string.browser_reload), { model.navigateAction("reload") }, Modifier.testTag("BrowserCrashedReload"), look = ButtonLook.Bordered)
        }
        if (ui.notice == BrowserUi.Notice.OpenFailed) {
            Line(stringResource(R.string.browser_open_failed), colors.danger, Modifier.clickable(role = Role.Button, onClick = model::dismissNotice))
        }
    }
}

@Composable
private fun Line(text: String, color: androidx.compose.ui.graphics.Color, modifier: Modifier = Modifier) {
    Text(text, modifier.padding(vertical = Space.s4), style = MokunText.chrome(TypeSize.caption, color = color), maxLines = 3, overflow = TextOverflow.Ellipsis)
}

@Composable
internal fun BrowserBottomBar(ui: BrowserUi, model: BrowserViewModel, typing: Boolean, onToggleKeyboard: () -> Unit) {
    val state = ui.state
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s8), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
        BarAction(AppGlyphs.CaretLeft, stringResource(R.string.browser_back), state?.canGoBack == true, "BrowserBack") { model.navigateAction("back") }
        BarAction(BrowserGlyphs.CaretRight, stringResource(R.string.browser_forward), state?.canGoForward == true, "BrowserForward") { model.navigateAction("forward") }
        BarAction(AppGlyphs.Retry, stringResource(R.string.browser_reload), state != null && !state.isBlank, "BrowserReload") { model.navigateAction("reload") }
        BarAction(BrowserGlyphs.Keyboard, stringResource(R.string.browser_keyboard), state != null && !state.isBlank, "BrowserKeyboard", onToggleKeyboard)
    }
}

/** Text typed here goes to the focused element of the page as it changes; Enter is a key of its own. */
@Composable
internal fun TypingField(model: BrowserViewModel) {
    var text by remember { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s16), verticalAlignment = Alignment.CenterVertically) {
        MokunTextField(
            value = text,
            onValueChange = { new ->
                PageInput.editing(text, new).forEach(model::send)
                text = new
            },
            placeholder = stringResource(R.string.browser_type_on_page),
            modifier = Modifier.weight(1f).testTag("BrowserTyping"),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onSend = { model.send(PageInput.Key("Enter")); text = "" }),
        )
        // A soft keyboard cannot delete in an empty field, so the page's own Backspace has a button.
        val delete = stringResource(R.string.browser_delete)
        Box(
            Modifier.size(TouchTarget).testTag("BrowserBackspace").clickable(role = Role.Button) { model.send(PageInput.Key("Backspace")) }
                .semantics { contentDescription = delete },
            contentAlignment = Alignment.Center,
        ) { Text("⌫", style = MokunText.chrome(TypeSize.callout)) }
    }
}
