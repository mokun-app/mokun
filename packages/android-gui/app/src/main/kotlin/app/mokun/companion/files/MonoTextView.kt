package app.mokun.companion.files

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** A text or source file as the phone shows it: monospaced, wrapped to the screen, selectable; only the blocks on screen are laid out. */
@Composable
internal fun MonoTextView(chunks: List<String>, modifier: Modifier = Modifier) {
    SelectionContainer(modifier.testTag("MonoText")) {
        LazyColumn(contentPadding = PaddingValues(horizontal = Space.s12, vertical = Space.s16)) {
            itemsIndexed(chunks, key = { index, _ -> index }) { _, block ->
                Text(block, style = MokunText.mono(TypeSize.label, MokunTheme.colors.ink))
            }
        }
    }
}
