package app.mokun.design.components

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import app.mokun.design.theme.MokunTheme

/**
 * A bottom sheet for a menu or a short choice; whole pages are navigation destinations, not sheets. A sheet
 * showing a page of its own passes [onBack]: Back then leaves that page, and closes the sheet once it is null.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MokunSheet(onDismiss: () -> Unit, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val colors = MokunTheme.colors
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        modifier = modifier,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = colors.panelBackground,
        scrimColor = colors.scrim,
    ) {
        // Inside the sheet, because its window has the back handling; one registered outside is never asked.
        BackHandler(enabled = onBack != null) { onBack?.invoke() }
        content()
    }
}
