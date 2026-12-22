package app.mokun.companion.chat.markdown

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.LinkInteractionListener
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit

/** The colours the inline spans take from the surface they sit on. */
internal data class InlineColors(val link: Color, val codeFill: Color, val codeInk: Color)

/** An inline reading as drawable text; a link runs through [onLink], which the screen routes. */
internal fun InlineText.toAnnotated(base: TextUnit, colors: InlineColors, onLink: (String) -> Unit): AnnotatedString =
    buildAnnotatedString {
        for (run in runs) {
            val style = when {
                run.isCitation -> SpanStyle(
                    color = colors.link,
                    fontSize = base * CITATION_SCALE,
                    fontWeight = FontWeight.SemiBold,
                    baselineShift = BaselineShift.Superscript,
                    fontFamily = FontFamily.Default,
                )
                run.code -> SpanStyle(
                    fontFamily = FontFamily.Monospace,
                    fontSize = base * CODE_SCALE,
                    background = colors.codeFill,
                    color = colors.codeInk,
                )
                else -> SpanStyle(
                    fontWeight = if (run.bold) FontWeight.Bold else null,
                    fontStyle = if (run.italic) FontStyle.Italic else null,
                    textDecoration = if (run.strike) TextDecoration.LineThrough else null,
                    color = if (run.link != null) colors.link else Color.Unspecified,
                )
            }
            val link = run.link
            if (link == null) {
                withStyle(style) { append(run.text) }
            } else {
                withLink(LinkAnnotation.Clickable(link, styles = NO_LINK_STYLE, linkInteractionListener = LinkInteractionListener { onLink(link) })) {
                    withStyle(style) { append(run.text) }
                }
            }
        }
    }

/** A link takes its colour from the run itself and is never underlined, as on the iPhone. */
private val NO_LINK_STYLE = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.None))

/** Citation numbers sit smaller and raised, like a footnote. @provenance design */
private const val CITATION_SCALE = 0.72f

/** Inline code at a little under the prose size, so its x-height matches. @provenance design */
private const val CODE_SCALE = 0.86f
