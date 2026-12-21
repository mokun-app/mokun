package app.mokun.companion.hosts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The first screen with no computer saved: what the app is for, and the two ways to pair. */
@Composable
fun WelcomeScreen(onScan: () -> Unit, onTypeLink: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Space.s32),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.s16, Alignment.CenterVertically),
    ) {
        MokunIcon(AppGlyphs.Desktop, null, size = IconSize.display, tint = colors.accent)
        Text(stringResource(R.string.welcome_title), style = MokunText.prose(TypeSize.panelTitle, FontWeight.SemiBold, colors.ink), textAlign = TextAlign.Center)
        Text(stringResource(R.string.welcome_body), style = MokunText.chrome(TypeSize.body, color = colors.inkSecondary), textAlign = TextAlign.Center)
        MokunButton(stringResource(R.string.welcome_scan), onScan, glyph = AppGlyphs.Camera)
        MokunButton(stringResource(R.string.welcome_type_link), onTypeLink, look = ButtonLook.Quiet, glyph = AppGlyphs.Link)
    }
}
