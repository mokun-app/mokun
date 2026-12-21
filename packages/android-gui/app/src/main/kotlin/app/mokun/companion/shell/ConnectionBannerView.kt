package app.mokun.companion.shell

import android.content.Context
import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import app.mokun.client.connection.StopReason
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** What the card says and offers for a stop that only an action ends. */
data class StopCopy(val titleRes: Int, val actionRes: Int?, val action: StopAction?)

enum class StopAction { PairAgain, OpenSettings, Retry, Computers }

object StopCopies {
    fun of(reason: StopReason): StopCopy = when (reason) {
        StopReason.NeedsPairing, StopReason.TokenRevoked -> StopCopy(R.string.stop_needs_pairing, R.string.action_pair_again, StopAction.PairAgain)
        StopReason.TokenLost -> StopCopy(R.string.stop_token_lost, R.string.action_pair_again, StopAction.PairAgain)
        StopReason.PinMismatch -> StopCopy(R.string.stop_pin_mismatch, R.string.action_pair_again, StopAction.PairAgain)
        StopReason.LocalNetworkDenied -> StopCopy(R.string.stop_local_network, R.string.action_open_settings, StopAction.OpenSettings)
        StopReason.SurfaceForbidden -> StopCopy(R.string.stop_surface_forbidden, R.string.action_computers, StopAction.Computers)
        is StopReason.SurfaceRefused -> StopCopy(R.string.stop_surface_refused, R.string.action_retry, StopAction.Retry)
    }
}

/** The one statement that the computer is out of reach: a quiet capsule while it connects or reads the copy, a card with the way out after a stop. */
@Composable
fun ConnectionBannerView(banner: ConnectionBanner, onAction: (StopAction) -> Unit, modifier: Modifier = Modifier) {
    when (banner) {
        ConnectionBanner.None -> Unit
        ConnectionBanner.Connecting -> Capsule(stringResource(R.string.banner_connecting), AppGlyphs.Plug, modifier)
        is ConnectionBanner.Offline -> Capsule(offlineText(banner.lastSyncedAt), AppGlyphs.Clock, modifier)
        is ConnectionBanner.Stopped -> StoppedCard(banner, onAction, modifier)
    }
}

@Composable
private fun offlineText(lastSyncedAt: Long?): String {
    if (lastSyncedAt == null) return stringResource(R.string.banner_offline)
    return stringResource(R.string.banner_offline_synced, syncTime(LocalContext.current, lastSyncedAt))
}

/** The clock time today; an earlier day carries its date, so the text stays true however long it stands. */
private fun syncTime(context: Context, at: Long): String {
    val date = if (DateUtils.isToday(at)) 0 else DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH
    return DateUtils.formatDateTime(context, at, DateUtils.FORMAT_SHOW_TIME or date)
}

@Composable
private fun Capsule(text: String, glyph: Int, modifier: Modifier) {
    val colors = MokunTheme.colors
    Row(
        modifier
            .padding(horizontal = Space.s16, vertical = Space.s6)
            .background(colors.chromeFill, RoundedCornerShape(percent = 50))
            .padding(horizontal = Space.s12, vertical = Space.s6)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s6),
    ) {
        MokunIcon(glyph, null, size = IconSize.caption, tint = colors.inkMuted)
        Text(text, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
    }
}

@Composable
private fun StoppedCard(banner: ConnectionBanner.Stopped, onAction: (StopAction) -> Unit, modifier: Modifier) {
    val colors = MokunTheme.colors
    val copy = StopCopies.of(banner.reason)
    Column(
        modifier
            .fillMaxWidth()
            .padding(Space.s16)
            .background(colors.panelBackground, RoundedCornerShape(Radius.card))
            .padding(Space.s16)
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Text(stringResource(copy.titleRes), style = MokunText.chrome(TypeSize.label, color = colors.ink), textAlign = TextAlign.Center)
        if (copy.actionRes != null && copy.action != null) {
            MokunButton(stringResource(copy.actionRes), { onAction(copy.action) }, look = ButtonLook.Prominent)
        }
    }
}
