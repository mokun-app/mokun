package app.mokun.companion.designs

import android.graphics.Bitmap
import android.util.LruCache
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal data class DesignsUi(
    val loading: Boolean = true,
    val failed: Boolean = false,
    val designs: List<DesignSummary> = emptyList(),
    /** The pages of each design read so far, by design id. */
    val units: Map<String, List<DesignUnit>> = emptyMap(),
    /** Designs whose last read of pages got no answer. */
    val unreachable: Set<String> = emptySet(),
) {
    fun pages(design: DesignSummary): List<DesignPageRef> = DesignListing.pages(units[design.id].orEmpty())
}

/** The Designs page's state: the list of designs and, per design, its pages and their pictures, read when a row or the viewer first needs them. */
internal class DesignsViewModel(val calls: DesignCalls) : ViewModel() {
    private val _ui = MutableStateFlow(DesignsUi())
    private val reading = HashSet<String>()
    private val readingLock = Mutex()
    private var listing: Job? = null
    private val pictures = object : LruCache<String, Bitmap>(PICTURE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    val ui: StateFlow<DesignsUi> = _ui.asStateFlow()

    init {
        refresh()
    }

    fun refresh() {
        if (listing?.isActive == true) return
        _ui.update { it.copy(loading = true, failed = false) }
        listing = viewModelScope.launch {
            val found = calls.directory()
            _ui.update {
                if (found == null) it.copy(loading = false, failed = it.designs.isEmpty())
                else it.copy(loading = false, failed = false, designs = DesignListing.summaries(found.projects, found.folders, found.chats))
            }
        }
    }

    /** Reads the design's pages; [force] reads again even when they are known. */
    fun load(design: DesignSummary, force: Boolean = false) {
        viewModelScope.launch {
            val mine = readingLock.withLock { if ((!force && _ui.value.units[design.id] != null) || !reading.add(design.id)) false else true }
            if (!mine) return@launch
            val found = calls.units(design.readingChatId)
            readingLock.withLock { reading.remove(design.id) }
            _ui.update {
                if (found != null) it.copy(units = it.units + (design.id to found), unreachable = it.unreachable - design.id)
                else it.copy(unreachable = it.unreachable + design.id)
            }
        }
    }

    /** The page's picture: kept while the page does not change, asked of the computer otherwise. */
    suspend fun picture(page: DesignPageRef): Bitmap? {
        pictures.get(page.pictureKey)?.let { return it }
        val made = calls.thumbnail(page, THUMB_EDGE) ?: return null
        pictures.put(page.pictureKey, made)
        return made
    }

    private companion object {
        /** Thumbnails are small; a screenful of rows plus the page picker fits well inside. */
        const val PICTURE_BYTES = 12 * 1024 * 1024
        const val THUMB_EDGE = 480
    }
}
