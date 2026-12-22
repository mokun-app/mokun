package app.mokun.companion.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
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

/**
 * The page area while a navigation stopped at an untrusted certificate, in the computer's words. Going back is
 * the main action; opening the host anyway is the owner's explicit second choice, and missing when nobody may accept it.
 */
@Composable
internal fun BrowserCertificateWarning(certificate: BrowserCertificate, onBack: () -> Unit, onProceed: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Column(
        modifier.fillMaxSize().background(colors.panelBackground).verticalScroll(rememberScrollState()).padding(Space.s20).testTag("BrowserCertificate"),
        verticalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
            MokunIcon(AppGlyphs.Warning, null, size = IconSize.large, tint = colors.danger)
            Text(stringResource(R.string.browser_cert_title), Modifier.semantics { heading() }, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
        }
        Text(explanation(certificate), style = MokunText.chrome(TypeSize.body))
        if (certificate.code.isNotEmpty()) SelectionContainer { Text(certificate.code, style = MokunText.mono(TypeSize.caption)) }
        MokunButton(stringResource(R.string.browser_cert_back), onBack, Modifier.padding(top = Space.s4).testTag("BrowserCertificateBack"))
        if (certificate.canProceed) {
            MokunButton(stringResource(R.string.browser_cert_proceed), onProceed, Modifier.testTag("BrowserCertificateProceed"), look = ButtonLook.Destructive)
        }
    }
}

@Composable
private fun explanation(certificate: BrowserCertificate): String {
    val host = certificate.host
    if (!certificate.canProceed) return stringResource(R.string.browser_cert_refused, host)
    return when (certificate.kind) {
        BrowserCertificate.Kind.Untrusted -> stringResource(R.string.browser_cert_untrusted, host)
        BrowserCertificate.Kind.Hostname -> stringResource(R.string.browser_cert_hostname, host)
        BrowserCertificate.Kind.Expired -> stringResource(R.string.browser_cert_expired, host)
        BrowserCertificate.Kind.Other -> stringResource(R.string.browser_cert_other, host)
    }
}
