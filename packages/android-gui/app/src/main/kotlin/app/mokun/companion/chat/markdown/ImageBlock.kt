package app.mokun.companion.chat.markdown

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.chat.transcript.TranscriptGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.policy.ChatFileLink
import app.mokun.kit.policy.RemoteImagePolicy

/** What loading a picture came to. */
private sealed interface Loaded {
    data object Pending : Loaded

    data object Failed : Loaded

    data class Done(val bitmap: ImageBitmap) : Loaded
}

/**
 * One markdown image. A file of the chat comes through the chat's image source; a remote address loads
 * only after a tap ([RemoteImagePolicy], the computer's rule); anything else shows its description.
 */
@Composable
internal fun ImageBlock(alt: String, url: String, env: MarkdownEnv) {
    val remote = RemoteImagePolicy.isRemote(url)
    val ref = if (remote) null else env.fileBase?.let { ChatFileLink.refForAddress(url, it) }
    var requested by remember(url) { mutableStateOf(false) }
    var state by remember(url, env.images) { mutableStateOf<Loaded>(Loaded.Pending) }
    val wanted = if (remote) requested else ref != null
    LaunchedEffect(url, wanted, env.images) {
        if (!wanted) return@LaunchedEffect
        val bitmap = if (remote) env.images.remote(url) else ref?.let { env.images.chatFile(it) }
        state = bitmap?.let(Loaded::Done) ?: Loaded.Failed
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        when {
            remote && !requested -> RemotePlaceholder(alt, url) { requested = true }
            !wanted -> Description(alt, url)
            else -> when (val shown = state) {
                is Loaded.Done -> Picture(shown.bitmap, alt)
                Loaded.Failed -> {
                    Description(alt, url)
                    if (remote) Note(stringResource(R.string.tr_image_unavailable))
                }
                Loaded.Pending -> CircularProgressIndicator(Modifier.padding(Space.s12), strokeWidth = Space.s2, color = MokunTheme.colors.inkMuted)
            }
        }
    }
}

@Composable
private fun Picture(bitmap: ImageBitmap, alt: String) {
    val described = alt.ifEmpty { stringResource(R.string.tr_image) }
    Image(
        bitmap = bitmap,
        contentDescription = described,
        contentScale = ContentScale.Fit,
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.control)).semantics { contentDescription = described },
    )
}

@Composable
private fun RemotePlaceholder(alt: String, url: String, onLoad: () -> Unit) {
    val host = RemoteImagePolicy.hostLabel(url)
    Description(alt, url)
    Note(if (host.isEmpty()) stringResource(R.string.tr_remote_image) else stringResource(R.string.tr_remote_image_from, host))
    TextButton(onClick = onLoad, modifier = Modifier.heightIn(min = TouchTarget)) {
        Text(stringResource(R.string.tr_load_image), style = MokunText.chrome(TypeSize.label, FontWeight.Medium, MokunTheme.colors.accent))
    }
}

@Composable
private fun Description(alt: String, url: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
        MokunIcon(TranscriptGlyphs.stepIcons.getValue("image"), null, size = IconSize.toolbar, tint = MokunTheme.colors.inkSecondary)
        Text(alt.ifEmpty { url }, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, MokunTheme.colors.inkSecondary), maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Note(text: String) = Text(text, style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted))

