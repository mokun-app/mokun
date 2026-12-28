package app.mokun.companion.chat.asks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import app.mokun.companion.chat.rail.DiffStat
import app.mokun.companion.chat.rail.DiffView
import app.mokun.companion.chat.rail.FileDiff
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The change an edit would make, one file after the other, scrolling inside the card so the answers stay on screen. */
@Composable
internal fun DiffBox(files: List<FileDiff>) {
    val colors = MokunTheme.colors
    val windowHeight = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
    SelectionContainer {
        Column(
            Modifier
                .testTag("ApprovalDiff")
                .fillMaxWidth()
                .heightIn(max = min(DIFF_MAX_HEIGHT, windowHeight * DIFF_WINDOW_SHARE))
                .clip(RoundedCornerShape(Radius.tile))
                .background(colors.panelMuted)
                .verticalScroll(rememberScrollState())
                .padding(vertical = Space.s10),
            verticalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            files.forEach { file ->
                Column(verticalArrangement = Arrangement.spacedBy(Space.s6)) {
                    file.path?.let { FileHeader(it, file) }
                    DiffView(file.diff)
                }
            }
        }
    }
}

@Composable
private fun FileHeader(path: String, file: FileDiff) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            path,
            style = MokunText.chrome(TypeSize.label),
            maxLines = 1,
            overflow = TextOverflow.MiddleEllipsis,
            modifier = Modifier.weight(1f),
        )
        // Counts of the shown lines alone would understate a capped change.
        if (!file.isCut) DiffStat(file.additions, file.deletions)
    }
}

/** @provenance design */
private val DIFF_MAX_HEIGHT = 240.dp

/** A landscape or small phone gives the diff less, so header and buttons fit beside it. @provenance design */
private const val DIFF_WINDOW_SHARE = 0.35f
