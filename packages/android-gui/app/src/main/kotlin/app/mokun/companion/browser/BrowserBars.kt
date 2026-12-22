package app.mokun.companion.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ChromePill
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.browser.PageInput

/** Glyphs this page needs that the shared set does not hold (Phosphor codepoints). */
internal object BrowserGlyphs {
    const val Keyboard = 0xE2D8
    const val Backspace = 0xE0AE
    const val HardDrives = 0xE2A0
}

/** The title of the page, or its address, or "Browser"; the whole title is the accessible name of the header. */
internal fun BrowserPaneState?.heading(fallback: String): String =
    this?.let { it.title.ifEmpty { it.url } }?.takeIf { it.isNotEmpty() && it != "about:blank" } ?: fallback

/** Done on the left, the page's title between, the open tabs on the right once there is more than one. */
@Composable
internal fun BrowserHeader(ui: BrowserUi, model: BrowserViewModel, onBack: () -> Unit) {
    val state = ui.state
    Box(Modifier.fillMaxWidth().padding(horizontal = Space.s12), contentAlignment = Alignment.Center) {
        Text(
            state.heading(stringResource(R.string.browser_title)),
            Modifier.padding(horizontal = HEADER_PILL_SPACE).testTag("BrowserTitle"),
            style = MokunText.chrome(TypeSize.body, androidx.compose.ui.text.font.FontWeight.SemiBold),
            maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            ChromePill(stringResource(R.string.browser_done), onBack, Modifier.testTag("BrowserDone"))
            Box(Modifier.weight(1f))
            if (state != null && state.tabs.size > 1) TabsMenu(state, model)
        }
    }
}

private val HEADER_PILL_SPACE = TouchTarget * 2

@Composable
private fun TabsMenu(state: BrowserPaneState, model: BrowserViewModel) {
    var open by remember { mutableStateOf(false) }
    Box {
        ChromePill(pluralStringResource(R.plurals.browser_tabs, state.tabs.size, state.tabs.size), { open = true }, Modifier.testTag("BrowserTabs"))
        MokunMenu(open, { open = false }) {
            for (tab in state.tabs) {
                MokunMenuItem(
                    label = tab.title.ifEmpty { tab.url }.ifEmpty { stringResource(R.string.browser_new_page) },
                    onClick = { open = false; model.selectTab(tab.id) },
                    glyph = if (tab.active) AppGlyphs.Check else null,
                    selected = tab.active,
                    modifier = Modifier.testTag("BrowserTab-${tab.id}"),
                )
            }
        }
    }
}

/** The address entry; it follows the page's address while it is not being edited, and shows a spinner while the page loads. */
@Composable
internal fun AddressBar(ui: BrowserUi, model: BrowserViewModel, focusRequester: FocusRequester) {
    val url = ui.state?.url.orEmpty().takeUnless { it == "about:blank" }.orEmpty()
    var text by remember { mutableStateOf(url) }
    var focused by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    LaunchedEffect(url) { if (!focused) text = url }
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s8), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
        MokunTextField(
            value = text,
            onValueChange = { text = it },
            placeholder = stringResource(R.string.browser_address_or_search),
            modifier = Modifier.weight(1f).focusRequester(focusRequester).onFocusChanged { focused = it.isFocused }.testTag("BrowserAddress"),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onGo = { focus.clearFocus(); model.navigate(text) }),
        )
        if (ui.state?.loading == true) {
            CircularProgressIndicator(Modifier.size(IconSize.control).testTag("BrowserLoading"), color = MokunTheme.colors.inkSecondary, strokeWidth = Space.s2)
        }
    }
}

@Composable
private fun BarAction(glyph: Int, description: String, enabled: Boolean = true, tag: String, onClick: () -> Unit) {
    Box(
        Modifier.size(TouchTarget).alpha(if (enabled) 1f else Opacity.faint).testTag(tag)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { MokunIcon(glyph, null, size = IconSize.large) }
}

/** Back, forward, reload and the keyboard on the page's chrome fill, as the iPhone lays them out. */
@Composable
internal fun BrowserControls(ui: BrowserUi, model: BrowserViewModel, onToggleKeyboard: () -> Unit) {
    val state = ui.state
    Row(
        Modifier.fillMaxWidth().background(MokunTheme.colors.chromeFill).windowInsetsPadding(WindowInsets.navigationBars).padding(horizontal = Space.s24),
        horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
    ) {
        BarAction(AppGlyphs.CaretLeft, stringResource(R.string.browser_back), state?.canGoBack == true, "BrowserBack") { model.navigateAction("back") }
        BarAction(AppGlyphs.CaretRight, stringResource(R.string.browser_forward), state?.canGoForward == true, "BrowserForward") { model.navigateAction("forward") }
        BarAction(AppGlyphs.Retry, stringResource(R.string.browser_reload), state != null, "BrowserReload") { model.navigateAction("reload") }
        if (state != null) BarAction(BrowserGlyphs.Keyboard, stringResource(R.string.browser_keyboard), true, "BrowserKeyboard", onToggleKeyboard)
    }
}

/** Text typed here goes to the focused element of the page as it changes; Enter is a key of its own. */
@Composable
internal fun TypingBar(model: BrowserViewModel, resetKey: Any?) {
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(resetKey) { runCatching { focusRequester.requestFocus() } }
    // A tap into a page field starts an empty field, so a Backspace never reaches back into the field before.
    var text by remember(resetKey) { mutableStateOf("") }
    Row(Modifier.fillMaxWidth().background(MokunTheme.colors.chromeFill).padding(horizontal = Space.s12, vertical = Space.s6), verticalAlignment = Alignment.CenterVertically) {
        MokunTextField(
            value = text,
            onValueChange = { new ->
                PageInput.editing(text, new).forEach(model::send)
                text = new
            },
            placeholder = stringResource(R.string.browser_type_on_page),
            modifier = Modifier.weight(1f).focusRequester(focusRequester).testTag("BrowserTyping"),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Send, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onSend = { model.send(PageInput.Key("Enter")); text = "" }),
        )
        // A soft keyboard cannot delete in an empty field, so the page's own Backspace has a button.
        val delete = stringResource(R.string.browser_delete)
        Box(
            Modifier.size(TouchTarget).testTag("BrowserBackspace").clickable(role = Role.Button) { model.send(PageInput.Key("Backspace")) }
                .semantics { contentDescription = delete },
            contentAlignment = Alignment.Center,
        ) { MokunIcon(BrowserGlyphs.Backspace, null, size = IconSize.large) }
    }
}
