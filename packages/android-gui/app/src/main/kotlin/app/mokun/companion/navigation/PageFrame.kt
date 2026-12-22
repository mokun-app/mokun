package app.mokun.companion.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ChromeButton
import app.mokun.design.components.ChromePill
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** How a page is headed and left. */
enum class PageHead {
    /** "Done" at the start, the title large under it. */
    Large,

    /** The title in the middle of the bar, "Done" at the end. */
    Inline,

    /** A page opened from another page: a back button at the start, the title in the middle. */
    Nested,
}

/**
 * A page over the main screen, drawn as a raised sheet with rounded shoulders on the dimmed ground. [leave] is
 * the word on the button that leaves it; [actions] stand at the end of its bar.
 */
@Composable
fun PageFrame(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    head: PageHead = PageHead.Large,
    leave: String = stringResource(R.string.action_done),
    actions: @Composable () -> Unit = {},
    content: @Composable () -> Unit,
) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(topStart = Radius.sheet, topEnd = Radius.sheet)
    Box(modifier.fillMaxSize().background(colors.scrim.compositeOver(colors.windowBackground)).statusBarsPadding().padding(top = Space.s8)) {
        Column(Modifier.fillMaxSize().clip(shape).background(colors.windowBackground).safeDrawingPadding()) {
            Bar(title, head, leave, onBack, actions)
            if (head == PageHead.Large) {
                Text(
                    title,
                    Modifier.semantics { heading() }.padding(start = Space.s20, end = Space.s20, top = Space.s4, bottom = Space.s8),
                    style = MokunText.chrome(TypeSize.pageTitle, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            Box(Modifier.weight(1f)) { content() }
        }
    }
}

@Composable
private fun Bar(title: String, head: PageHead, leave: String, onBack: () -> Unit, actions: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(horizontal = Space.s16).padding(top = Space.s16, bottom = Space.s8)) {
        when (head) {
            PageHead.Large -> ChromePill(leave, onBack, Modifier.align(Alignment.CenterStart))
            PageHead.Nested -> ChromeButton(AppGlyphs.CaretLeft, stringResource(R.string.action_back), onBack, Modifier.align(Alignment.CenterStart))
            PageHead.Inline -> Unit
        }
        if (head != PageHead.Large) {
            Text(
                title,
                Modifier.align(Alignment.Center).semantics { heading() }.padding(horizontal = Space.s64),
                style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        androidx.compose.foundation.layout.Row(Modifier.align(Alignment.CenterEnd), Arrangement.spacedBy(Space.s8), Alignment.CenterVertically) {
            actions()
            if (head == PageHead.Inline) ChromePill(leave, onBack, strong = true)
        }
    }
}
