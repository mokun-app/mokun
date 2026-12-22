package app.mokun.companion.browser

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.companion.automations.RunAge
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

private val MARK_SIDE = 40.dp
private val HERO_SIDE = 72.dp
private val TILE_MIN_WIDTH = 150.dp

/**
 * Shown while no page is open: a hero with the address entry, this chat's running servers as cards and the project's
 * recent pages as tiles. An empty section stays out; the hero alone is the page.
 */
@Composable
internal fun BrowserLaunchpadView(launchpad: BrowserLaunchpad, open: (String) -> Unit, focusAddress: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).verticalScroll(rememberScrollState()).padding(Space.s16).testTag("BrowserLaunchpad"),
        verticalArrangement = Arrangement.spacedBy(Space.s24),
    ) {
        Hero(focusAddress)
        if (launchpad.servers.isNotEmpty()) {
            Section(stringResource(R.string.browser_running_here)) {
                for (server in launchpad.servers) key(server.url) { ServerCard(server, open) }
            }
        }
        if (launchpad.recent.isNotEmpty()) {
            Section(stringResource(R.string.browser_recent)) { RecentTiles(launchpad.recent, open) }
        }
    }
}

@Composable
private fun Hero(focusAddress: () -> Unit) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    Column(Modifier.fillMaxWidth().padding(top = Space.s16), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.s12)) {
        Box(Modifier.size(HERO_SIDE).background(colors.chromeFill, RoundedCornerShape(Radius.emptyCard)).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.Globe, null, size = IconSize.display, tint = colors.inkSecondary)
        }
        Text(stringResource(R.string.browser_new_page), Modifier.semantics { heading() }, style = MokunText.prose(TypeSize.panelTitle, FontWeight.SemiBold))
        Text(stringResource(R.string.browser_new_page_hint), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary), textAlign = TextAlign.Center)
        Row(
            Modifier.padding(top = Space.s4).fillMaxWidth().defaultMinSize(minHeight = TouchTarget).background(colors.panelBackground, CircleShape).border(1.dp, colors.border, CircleShape)
                .clip(CircleShape).clickable(role = Role.Button) { haptics.perform(Haptic.Tap); focusAddress() }.padding(horizontal = Space.s16, vertical = Space.s14)
                .testTag("BrowserLaunchpadAddress"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8),
        ) {
            MokunIcon(AppGlyphs.Search, null, size = IconSize.large, tint = colors.inkMuted)
            Text(stringResource(R.string.browser_address_or_search), style = MokunText.chrome(TypeSize.body, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s10)) {
        Text(title, Modifier.semantics { heading() }, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, MokunTheme.colors.inkMuted))
        content()
    }
}

@Composable
private fun cardLook(): Modifier {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.card)
    return Modifier.fillMaxWidth().clip(shape).background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape)
}

@Composable
private fun ServerCard(server: BrowserLaunchpad.Server, open: (String) -> Unit) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    val locale = LocalConfiguration.current.locales[0]
    val now = System.currentTimeMillis()
    val started = server.startedAtMs?.let { stringResource(R.string.browser_started, RunAge.ago(minOf(it, now), now, locale, abbreviated = true)) }
    val detail = BrowserLaunchpad.serverDetail(server.scriptName, started)
    Row(
        cardLook().clickable(role = Role.Button) { haptics.perform(Haptic.Tap); open(server.url) }.padding(Space.s12).testTag("BrowserServer"),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Mark(server.favicon, BrowserFavicon.host(server.url))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(BrowserLaunchpad.shortAddress(server.url), style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (detail != null) Text(detail, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
    }
}

/** Tiles of at least [TILE_MIN_WIDTH], as many to a row as fit. */
@Composable
private fun RecentTiles(recent: List<BrowserLaunchpad.Recent>, open: (String) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val gap = Space.s10
        val perRow = ((maxWidth + gap) / (TILE_MIN_WIDTH + gap)).toInt().coerceAtLeast(1)
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            for (row in recent.chunked(perRow)) {
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    for (page in row) RecentTile(page, open, Modifier.weight(1f))
                    repeat(perRow - row.size) { Box(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
private fun RecentTile(page: BrowserLaunchpad.Recent, open: (String) -> Unit, modifier: Modifier) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    val host = BrowserFavicon.host(page.url)
    Column(
        modifier.then(cardLook()).clickable(role = Role.Button) { haptics.perform(Haptic.Tap); open(page.url) }.padding(Space.s12).testTag("BrowserRecent"),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Mark(page.favicon, host)
        Column(verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(page.title.ifEmpty { BrowserLaunchpad.shortAddress(page.url) }, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold), maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(host, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

private val icons = LruCache<String, ImageBitmap>(64)

/** The decoded icon, once per distinct URL; null when the computer sent none that is acceptable. */
private fun faviconImage(dataUrl: String?): ImageBitmap? {
    dataUrl ?: return null
    icons.get(dataUrl)?.let { return it }
    val bytes = BrowserFavicon.imageData(dataUrl) ?: return null
    val image = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() ?: return null
    icons.put(dataUrl, image)
    return image
}

/** The page icon in a square, else a letter tile tinted by host. */
@Composable
private fun Mark(favicon: String?, host: String) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    val image = remember(favicon) { faviconImage(favicon) }
    Box(Modifier.size(MARK_SIDE).clip(shape).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        if (image != null) {
            Box(Modifier.fillMaxSize().background(colors.chromeFill, shape).padding(Space.s8)) {
                Image(image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
            }
        } else {
            val tints = with(colors.tints) { listOf(blue, indigo, purple, pink, orange, green) }
            val tint = Color(tints[BrowserFavicon.tintIndex(host, tints.size)])
            Box(Modifier.fillMaxSize().background(tint.copy(alpha = Opacity.tintStrong), shape), contentAlignment = Alignment.Center) {
                Text(BrowserFavicon.letter(host), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold, tint))
            }
        }
    }
}
