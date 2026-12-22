package app.mokun.companion.files

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.mokun.companion.R
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** A PDF on disk, one page at a time: the platform's renderer reads one page at once, so reads queue. */
internal class PdfPages private constructor(private val renderer: PdfRenderer, private val descriptor: ParcelFileDescriptor) {
    val count: Int = renderer.pageCount
    private val one = Mutex()

    /** Page [index] drawn [widthPx] wide on white; null when the page cannot be read. */
    suspend fun render(index: Int, widthPx: Int): Bitmap? = one.withLock {
        withContext(Dispatchers.IO) {
            runCatching {
                renderer.openPage(index).use { page ->
                    val height = (widthPx.toFloat() * page.height / page.width).toInt().coerceAtLeast(1)
                    val bitmap = Bitmap.createBitmap(widthPx, height, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    bitmap
                }
            }.getOrNull()
        }
    }

    suspend fun close() = one.withLock { withContext(Dispatchers.IO) { runCatching { renderer.close(); descriptor.close() } } }

    companion object {
        /** Opens [file]; null when it is no PDF the platform reads. */
        suspend fun open(file: File): PdfPages? = withContext(Dispatchers.IO) {
            runCatching {
                val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                try {
                    PdfPages(PdfRenderer(descriptor), descriptor)
                } catch (e: Exception) {
                    descriptor.close()
                    throw e
                }
            }.getOrNull()
        }
    }
}

/** The pages of a PDF, drawn as they scroll into view. */
@Composable
internal fun PdfView(file: File, onUnreadable: () -> Unit, modifier: Modifier = Modifier) {
    var pages by remember(file) { mutableStateOf<PdfPages?>(null) }
    LaunchedEffect(file) {
        pages = PdfPages.open(file)
        if (pages == null) onUnreadable()
    }
    DisposableEffect(file) { onDispose { pages?.let { opened -> Thread { kotlinx.coroutines.runBlocking { opened.close() } }.start() } } }
    val opened = pages ?: return
    BoxWithConstraints(modifier.fillMaxWidth().testTag("PdfView")) {
        val widthPx = with(LocalDensity.current) { (maxWidth - Space.s16 * 2).roundToPx() }.coerceAtLeast(1)
        LazyColumn(Modifier.background(MokunTheme.colors.windowBackground), verticalArrangement = Arrangement.spacedBy(Space.s12)) {
            items(opened.count, key = { it }) { index -> PdfPage(opened, index, widthPx) }
        }
    }
}

@Composable
private fun PdfPage(pages: PdfPages, index: Int, widthPx: Int) {
    var bitmap by remember(pages, index, widthPx) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(pages, index, widthPx) { bitmap = pages.render(index, widthPx) }
    val shown = bitmap
    val label = stringResource(R.string.files_pdf_page, index + 1, pages.count)
    if (shown == null) {
        androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth().padding(horizontal = Space.s16).background(MokunTheme.colors.panelMuted).padding(vertical = Space.s64))
    } else {
        Image(
            shown.asImageBitmap(),
            contentDescription = null,
            contentScale = ContentScale.FillWidth,
            modifier = Modifier.fillMaxWidth().padding(horizontal = Space.s16).semantics { contentDescription = label },
        )
    }
}
