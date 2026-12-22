package app.mokun.companion.chat.markdown

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mokun.companion.R
import app.mokun.companion.chat.transcript.TranscriptGlyphs
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.LocalChatTextSize
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.delay

/** A fenced block: its language, a copy control and the source, scrolling sideways instead of wrapping. */
@Composable
internal fun CodeBlock(language: String, code: String, modifier: Modifier = Modifier, embedded: Boolean = false, size: TextUnit = LocalChatTextSize.current) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    val frame = if (embedded) modifier.fillMaxWidth() else modifier.fillMaxWidth().background(colors.chromeFill, shape).border(1.dp, colors.borderSoft, shape)
    Column(frame) {
        if (!embedded) CodeHeader(language, code)
        val tinted = remember(code, language, colors) { tinted(code, language, colors.inkMuted, colors.success, colors.warning) }
        Text(
            text = tinted,
            style = MokunText.mono((size.value - 1).sp, colors.ink),
            softWrap = false,
            modifier = Modifier.readingStop().horizontalScroll(rememberScrollState()).padding(Space.s12),
        )
    }
}

@Composable
private fun CodeHeader(language: String, code: String) {
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) {
        if (copied) {
            delay(COPIED_MS)
            copied = false
        }
    }
    Row(Modifier.fillMaxWidth().padding(start = Space.s12, top = Space.s4), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Text(language, style = MokunText.chrome(TypeSize.micro, FontWeight.Medium, MokunTheme.colors.inkMuted))
        val label = stringResource(R.string.tr_code_copy)
        Row(
            Modifier.size(TouchTarget, HEADER_HEIGHT).clickable(role = Role.Button) {
                clipboard.setText(AnnotatedString(code))
                copied = true
            },
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MokunIcon(if (copied) AppGlyphs.Check else TranscriptGlyphs.copy, label, size = IconSize.toolbar, tint = MokunTheme.colors.inkSecondary)
        }
    }
}

private fun tinted(code: String, language: String, comment: Color, text: Color, number: Color): AnnotatedString =
    buildAnnotatedString {
        var at = 0
        for (span in CodeTint.spans(code, language)) {
            if (span.start > at) append(code.substring(at, span.start))
            val ink = when (span.tone) {
                CodeTone.Comment -> comment
                CodeTone.Text -> text
                CodeTone.Number -> number
                CodeTone.Plain -> Color.Unspecified
            }
            withStyle(SpanStyle(color = ink)) { append(code.substring(span.start, span.end)) }
            at = span.end
        }
        if (at < code.length) append(code.substring(at))
    }

/** The header is flat; Compose widens a touch on the copy control to the full target. @provenance design */
private val HEADER_HEIGHT = 28.dp

/** How long the check replaces the copy glyph. @provenance design */
private const val COPIED_MS = 1500L
