package app.mokun.companion.settings

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.companion.navigation.pageEnd
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The open-source notices the build writes into the app's assets (`notices/third-party.txt`). A build
 * without the file has no licenses row: nothing is shown that leads nowhere.
 */
internal object Notices {
    const val ASSET = "notices/third-party.txt"

    fun exists(context: Context): Boolean = runCatching { context.assets.open(ASSET).close() }.isSuccess

    fun read(context: Context): String? = runCatching { context.assets.open(ASSET).bufferedReader().use { it.readText() } }.getOrNull()
}

/** The notices as list items: paragraphs, so a long licence text is laid out as it scrolls into view and not all at once. */
internal object NoticeBlocks {
    private val BLANK_LINE = Regex("\\r?\\n[ \\t]*\\r?\\n")

    /**
     * The most lines one item holds, so a licence written without a blank line still becomes several items.
     * @provenance design
     */
    const val MAX_LINES = 40

    fun of(text: String): List<String> =
        text.split(BLANK_LINE).map { it.trim('\r', '\n') }.filter { it.isNotBlank() }
            .flatMap { block -> block.lines().chunked(MAX_LINES).map { it.joinToString("\n") } }
}

/** The licences page inside Settings; the file is read off the main thread and the text is a lazy list. */
@Composable
internal fun NoticesPage(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val blocks by produceState<List<String>?>(null) {
        value = withContext(Dispatchers.IO) { Notices.read(context)?.let(NoticeBlocks::of) }
    }
    NoticesList(blocks.orEmpty(), modifier)
}

@Composable
internal fun NoticesList(blocks: List<String>, modifier: Modifier = Modifier) {
    LazyColumn(
        modifier.fillMaxSize().testTag("NoticesPage"),
        contentPadding = PaddingValues(start = Space.s20, end = Space.s20, top = Space.s8, bottom = pageEnd()),
        verticalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        itemsIndexed(blocks, key = { index, _ -> index }) { _, block ->
            Text(block, Modifier.fillMaxWidth(), style = MokunText.mono(TypeSize.caption, MokunTheme.colors.inkSecondary))
        }
    }
}
