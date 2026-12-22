package app.mokun.companion.shell

import android.content.Context
import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.connection.StopReason
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.BreathingDot
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.FloatingSurface
import app.mokun.design.components.MokunButton
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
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

/**
 * The one statement that the computer is out of reach, floating centred under the header: a capsule while
 * the phone connects, a card with the way out once an attempt has failed or the connection has stopped.
 */
@Composable
fun ConnectionBannerView(banner: ConnectionBanner, onAction: (StopAction) -> Unit, modifier: Modifier = Modifier) {
    if (banner == ConnectionBanner.None) return
    Box(
        modifier.fillMaxWidth().padding(horizontal = Space.s14).padding(top = Space.s8).semantics { liveRegion = LiveRegionMode.Polite },
        contentAlignment = Alignment.TopCenter,
    ) {
        when (banner) {
            ConnectionBanner.None -> Unit
            ConnectionBanner.Connecting -> ConnectingCapsule()
            is ConnectionBanner.Unreachable -> UnreachableCard(banner.lastSyncedAt) { onAction(StopAction.Retry) }
            is ConnectionBanner.Stopped -> StoppedCard(banner, onAction)
        }
    }
}

/** What to check on the computer, then when the phone last heard from it. */
@Composable
private fun unreachableHint(lastSyncedAt: Long?): String {
    val check = stringResource(R.string.banner_unreachable_hint)
    if (lastSyncedAt == null) return check
    return check + " " + stringResource(R.string.banner_last_synced, syncTime(LocalContext.current, lastSyncedAt))
}

/** The clock time today; an earlier day carries its date, so the text stays true however long it stands. */
private fun syncTime(context: Context, at: Long): String {
    val date = if (DateUtils.isToday(at)) 0 else DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH
    return DateUtils.formatDateTime(context, at, DateUtils.FORMAT_SHOW_TIME or date)
}

@Composable
private fun ConnectingCapsule() {
    val colors = MokunTheme.colors
    FloatingSurface(CircleShape) {
        Row(
            Modifier.padding(horizontal = Space.s16, vertical = Space.s10),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s10),
        ) {
            BreathingDot(colors.accent, CONNECTING_DOT, null)
            Text(
                stringResource(R.string.banner_connecting, hostNoun()),
                style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.ink),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun UnreachableCard(lastSyncedAt: Long?, retry: () -> Unit) {
    val colors = MokunTheme.colors
    FloatingSurface(RoundedCornerShape(Radius.composer), Modifier.fillMaxWidth()) {
        Row(
            Modifier.padding(start = Space.s14, end = Space.s12).padding(vertical = Space.s12),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            Box(Modifier.size(BADGE).background(colors.danger.copy(alpha = Opacity.tint), CircleShape), contentAlignment = Alignment.Center) {
                MokunIcon(AppGlyphs.WifiSlash, null, size = IconSize.large, tint = colors.danger)
            }
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                Text(stringResource(R.string.banner_unreachable_title, hostNoun()), style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.ink))
                Text(unreachableHint(lastSyncedAt), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
            }
            RetryCircle(retry)
        }
    }
}

/** A glyph, not a word: "Try again" runs to two lines in several languages beside the hint. */
@Composable
private fun RetryCircle(retry: () -> Unit) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    val label = stringResource(R.string.action_retry)
    Box(
        Modifier
            .size(TouchTarget)
            .clip(CircleShape)
            .background(colors.ink)
            .clickable(role = Role.Button) {
                haptics.perform(Haptic.Tap)
                retry()
            }
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        MokunIcon(AppGlyphs.Retry, null, size = IconSize.large, tint = colors.windowBackground)
    }
}

@Composable
private fun StoppedCard(banner: ConnectionBanner.Stopped, onAction: (StopAction) -> Unit) {
    val colors = MokunTheme.colors
    val copy = StopCopies.of(banner.reason)
    FloatingSurface(RoundedCornerShape(Radius.composer), Modifier.fillMaxWidth()) {
        Column(
            Modifier.fillMaxWidth().padding(Space.s16),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            Text(stringResource(copy.titleRes), style = MokunText.chrome(TypeSize.label, color = colors.ink), textAlign = TextAlign.Center)
            if (copy.actionRes != null && copy.action != null) {
                MokunButton(stringResource(copy.actionRes), { onAction(copy.action) }, look = ButtonLook.Prominent)
            }
        }
    }
}

/** The breathing dot of the connecting capsule. @provenance design */
private val CONNECTING_DOT = 9.dp

/** The tinted circle behind the card's glyph. @provenance design */
private val BADGE = 38.dp
