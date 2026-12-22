package app.mokun.companion.chat.transcript

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.companion.shell.LocalChatTopInset
import app.mokun.design.components.keyedItems
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import kotlinx.coroutines.launch

/**
 * The transcript's list. It is laid out from its end: the newest row is index 0, so a growing newest row
 * extends upward and leaves the reader's line where it is, and "following" is just "at index 0". A drag
 * stops following, resting at the bottom resumes it, and sending always does.
 */
@Composable
internal fun TranscriptList(
    rows: List<RowUi>,
    ctx: RowContext,
    footer: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    state: LazyListState = rememberLazyListState(),
) {
    val density = LocalDensity.current.density
    val scope = rememberCoroutineScope()
    var following by remember { mutableStateOf(true) }
    val dragged by state.interactionSource.collectIsDraggedAsState()
    val distance by remember(state) { derivedStateOf { distanceFromBottom(state) } }
    val atBottom = TranscriptFollow.isAtBottom(distance, density)

    LaunchedEffect(state) {
        snapshotFlow { phase(state, dragged) to TranscriptFollow.isAtBottom(distanceFromBottom(state), density) }.collect { (phase, bottom) ->
            following = TranscriptFollow.following(phase, bottom, following)
        }
    }
    val newest = rows.lastOrNull()
    LaunchedEffect(newest?.key, rows.size) {
        val sent = (newest as? RowUi.Msg)?.message?.role == "user"
        if (sent) following = true
        if (following) state.scrollToItem(0)
    }
    val reversed = remember(rows) { rows.asReversed() }
    Box(modifier.fillMaxSize()) {
        LazyColumn(
            state = state,
            reverseLayout = true,
            modifier = Modifier.fillMaxSize().testTag("TranscriptList"),
            contentPadding = PaddingValues(start = Space.s20, end = Space.s20, top = LocalChatTopInset.current + Space.s8, bottom = Space.s16),
            verticalArrangement = Arrangement.spacedBy(Space.s24, Alignment.Top),
        ) {
            item(key = "footer") { footer() }
            keyedItems(reversed, key = { it.key }, contentType = { if (it is RowUi.Live) "live" else (it as RowUi.Msg).message.role }) { row ->
                TranscriptRowView(row, ctx)
            }
        }
        if (TranscriptFollow.showsJump(following, TranscriptFollow.isFar(distance, density))) {
            JumpButton(Modifier.align(Alignment.BottomCenter).padding(bottom = Space.s16)) {
                scope.launch {
                    following = true
                    state.scrollToItem(0)
                }
            }
        }
    }
}

private fun phase(state: LazyListState, dragged: Boolean): ScrollPhase = when {
    dragged -> ScrollPhase.Interacting
    state.isScrollInProgress -> ScrollPhase.Decelerating
    else -> ScrollPhase.Idle
}

private fun distanceFromBottom(state: LazyListState): Float {
    val info = state.layoutInfo
    return TranscriptFollow.distanceFromBottom(
        state.firstVisibleItemIndex, state.firstVisibleItemScrollOffset, info.visibleItemsInfo.map { it.size },
    )
}

@Composable
private fun JumpButton(modifier: Modifier, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Box(
        modifier.size(TouchTarget).background(colors.panelBackground, CircleShape).border(1.dp, colors.border, CircleShape)
            .clickable(onClick = onClick).semantics { role = Role.Button }.testTag("JumpToLatest"),
        contentAlignment = Alignment.Center,
    ) {
        MokunIcon(AppGlyphs.CaretDown, stringResource(R.string.tr_jump_to_latest), size = IconSize.toolbar)
    }
}
