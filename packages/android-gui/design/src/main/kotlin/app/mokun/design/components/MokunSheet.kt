package app.mokun.design.components

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space

/**
 * A bottom sheet for a menu or a short choice; whole pages are navigation destinations, not sheets. A sheet
 * showing a page of its own passes [onBack]: Back then leaves that page, and closes the sheet once it is null.
 * It covers the lower half at least; a taller one opens there and is pulled up, unless it is [full]. A [held] one asks for an answer: neither a swipe nor Back closes it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MokunSheet(onDismiss: () -> Unit, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null, full: Boolean = false, held: Boolean = false, arrangement: Arrangement.Vertical = Arrangement.Top, content: @Composable ColumnScope.() -> Unit) {
    val colors = MokunTheme.colors
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        modifier = modifier,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = full || held, confirmValueChange = { !held || it != SheetValue.Hidden }),
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = !held),
        shape = RoundedCornerShape(topStart = Radius.sheet, topEnd = Radius.sheet),
        containerColor = colors.windowBackground,
        scrimColor = colors.scrim,
        dragHandle = { SheetHandle() },
    ) {
        // Inside the sheet, because its window has the back handling; one registered outside is never asked.
        BackHandler(enabled = held || onBack != null) { onBack?.invoke() }
        Column(Modifier.heightIn(min = LocalWindowInfo.current.containerDpSize.height / 2 - HANDLE_HEIGHT), verticalArrangement = arrangement, content = content)
    }
}

/** What the handle takes of the sheet's half. @provenance derived */
private val HANDLE_HEIGHT = Space.s12 * 2 + Space.s4

/** The bar that shows the sheet can be pulled down. It is silent: Back closes the sheet, and Material's own handle speaks its library's words. */
@Composable
private fun SheetHandle() {
    Box(
        Modifier.padding(vertical = Space.s12).size(width = Space.s32, height = Space.s4)
            .background(MokunTheme.colors.inkMuted, CircleShape).clearAndSetSemantics {},
    )
}
