package app.mokun.companion.files

import android.graphics.Bitmap
import app.mokun.client.api.Fetched
import app.mokun.client.net.NoAnswerCause
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Why a file could not be shown. */
internal sealed interface FileFailure {
    /** The computer answered and said why (its own text), or only a status. */
    data class Refused(val status: Int, val text: String?) : FileFailure

    /** Nothing answered. */
    data object Unreachable : FileFailure

    /** The file is larger than the phone takes. */
    data object TooLarge : FileFailure

    /** The bytes are no picture or no document the phone can draw. */
    data object Unreadable : FileFailure
}

/** What the viewer shows for one file. */
internal sealed interface ViewerContent {
    data object Loading : ViewerContent

    data class Failed(val reason: FileFailure) : ViewerContent

    /** A page or SVG: loaded by the locked web view, not downloaded. */
    data object Page : ViewerContent

    data class Markdown(val text: String) : ViewerContent

    /** A text file in blocks of lines, so a long log lays out only what is on screen. */
    data class Text(val chunks: List<String>) : ViewerContent

    data class Picture(val bitmap: Bitmap) : ViewerContent

    data class Pdf(val file: File) : ViewerContent

    /** A file the phone does not draw: the system's apps take it, after it is fetched. */
    data object System : ViewerContent
}

/** What making a copy for another app is doing. */
internal sealed interface Handoff {
    data object Idle : Handoff

    data class Preparing(val format: ShareFormat) : Handoff

    data class Failed(val reason: FileFailure) : Handoff

    /** No app took it. */
    data object NoApp : Handoff
}

/**
 * One file on screen: reads it by the renderer table, and makes the copies the share sheet and the system's
 * apps take. Copies it displays from are removed on [close]; copies given away are left to the sweep, a
 * receiving app may still be reading them. [scope] is the screen's: it ends with it.
 */
internal class FileViewerModel(
    private val scope: CoroutineScope,
    private val files: ChatFiles,
    val ref: String,
    val name: String,
    private val handoff: FileHandoff,
    val offeredExports: List<String>? = null,
    private val decodeOn: kotlinx.coroutines.CoroutineDispatcher = Dispatchers.Default,
) {
    val kind: ViewerKind = ViewerKind.of(ref)
    val formats: List<ShareFormat> = SharePolicy.formats(ref, offeredExports)

    private val _content = MutableStateFlow<ViewerContent>(if (kind == ViewerKind.Web) ViewerContent.Page else ViewerContent.Loading)
    private val _handoff = MutableStateFlow<Handoff>(Handoff.Idle)
    private var copy: File? = null
    private var loading: Job? = null
    private var handing: Job? = null

    val content: StateFlow<ViewerContent> = _content.asStateFlow()
    val handingOff: StateFlow<Handoff> = _handoff.asStateFlow()

    init {
        scope.launch { handoff.sweep() }
        load()
    }

    fun load() {
        if (kind == ViewerKind.Web) return
        loading?.cancel()
        _content.value = if (kind == ViewerKind.System) ViewerContent.System else ViewerContent.Loading
        if (kind == ViewerKind.System) return
        loading = scope.launch { _content.value = read() }
    }

    private suspend fun read(): ViewerContent = when (kind) {
        ViewerKind.Markdown, ViewerKind.Text -> text()
        ViewerKind.Image -> picture()
        ViewerKind.Pdf -> pdf()
        ViewerKind.Web, ViewerKind.System -> _content.value
    }

    private suspend fun text(): ViewerContent = when (val got = files.bytes(ref)) {
        is Fetched.Done -> {
            // A lossy decode: one stray byte must not blank the document.
            val text = withContext(decodeOn) { String(got.value, Charsets.UTF_8) }
            if (kind == ViewerKind.Markdown) ViewerContent.Markdown(text) else ViewerContent.Text(withContext(decodeOn) { text.split('\n').chunked(LINES_PER_CHUNK).map { it.joinToString("\n") } })
        }
        else -> ViewerContent.Failed(failure(got))
    }

    private suspend fun picture(): ViewerContent = when (val got = files.bytes(ref)) {
        is Fetched.Done -> withContext(decodeOn) { PictureDecoder.decode(got.value) }?.let(ViewerContent::Picture)
            ?: ViewerContent.Failed(FileFailure.Unreadable)
        else -> ViewerContent.Failed(failure(got))
    }

    private suspend fun pdf(): ViewerContent = when (val got = files.copy(ref, name)) {
        is Fetched.Done -> {
            copy = got.value
            ViewerContent.Pdf(got.value)
        }
        else -> ViewerContent.Failed(failure(got))
    }

    /** Makes the copy of [format] and gives it to [onReady] with its type (true: an app took it); one at a time. */
    fun hand(format: ShareFormat, onReady: (File, String) -> Boolean) {
        if (handing?.isActive == true) return
        _handoff.value = Handoff.Preparing(format)
        handing = scope.launch {
            val made = if (format == ShareFormat.File) copyAsIs() else files.export(ref, format.export.orEmpty(), SharePolicy.fileName(format, name))
            _handoff.value = when (made) {
                is Fetched.Done -> if (onReady(made.value, SharePolicy.mime(format, made.value.name))) Handoff.Idle else Handoff.NoApp
                else -> Handoff.Failed(failure(made))
            }
        }
    }

    private suspend fun copyAsIs(): Fetched<File> {
        copy?.let { return Fetched.Done(it, null, emptyMap()) }
        return files.copy(ref, name)
    }

    fun dismissHandoff() {
        _handoff.value = Handoff.Idle
    }

    /** The screen is gone: stops what is running and removes the copy it displayed. */
    fun close() {
        scope.cancel()
        copy?.parentFile?.let { folder -> kotlin.concurrent.thread { runCatching { folder.deleteRecursively() } } }
    }

    private fun failure(got: Fetched<*>): FileFailure = when (got) {
        is Fetched.Refused -> FileFailure.Refused(got.status, got.message)
        is Fetched.NoAnswer -> if (got.cause == NoAnswerCause.TooLarge) FileFailure.TooLarge else FileFailure.Unreachable
        is Fetched.Done -> FileFailure.Unreadable
    }

    private companion object {
        /** Lines laid out as one block: small enough to measure at once, large enough to keep the list short. */
        const val LINES_PER_CHUNK = 40
    }
}
