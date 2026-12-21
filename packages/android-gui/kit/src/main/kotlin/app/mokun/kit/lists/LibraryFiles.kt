package app.mokun.kit.lists

/** The Library's type families; a file's family comes from its extension, HTML's from the manifest's spec kind. */
public enum class LibraryCategory {
    DOCUMENTS,
    PRESENTATIONS,
    SPREADSHEETS,
    DASHBOARDS,
    IMAGES,
    WEB_PAGES,

    /** Everything else; only listed under "All". */
    OTHER;

    public companion object {
        /** The chips, in order; [OTHER] has none. */
        public val chips: List<LibraryCategory> = listOf(DOCUMENTS, PRESENTATIONS, SPREADSHEETS, DASHBOARDS, IMAGES, WEB_PAGES)

        private val images = setOf("png", "jpg", "jpeg", "gif", "heic", "heif", "tiff", "tif", "webp", "bmp", "ico", "avif", "raw")
        private val html = setOf("html", "htm", "xhtml")
        private val presentations = setOf("pptx", "ppt", "pptm", "potx", "odp", "key")
        private val spreadsheets = setOf("xlsx", "xls", "xlsm", "xltx", "ods", "numbers", "csv")
        private val documents = setOf(
            "docx", "doc", "docm", "dotx", "odt", "rtf", "pages", "epub", "mobi", "pdf",
            "txt", "log", "md", "markdown", "rst", "adoc", "tex",
        )

        public fun of(path: String, specKind: String?): LibraryCategory {
            val name = path.substringAfterLast('/')
            val extension = if (name.contains('.')) name.substringAfterLast('.').lowercase() else ""
            return when (extension) {
                in html -> if (specKind == "dashboard") DASHBOARDS else WEB_PAGES
                in images -> IMAGES
                in presentations -> PRESENTATIONS
                in spreadsheets -> SPREADSHEETS
                in documents -> DOCUMENTS
                else -> OTHER
            }
        }

        /** Chips worth showing: the chip categories that occur in [categories], in chip order. */
        public fun present(categories: List<LibraryCategory>): List<LibraryCategory> {
            val seen = categories.toSet()
            return chips.filter { it in seen }
        }
    }
}

/** Which files a Library list shows. */
public enum class ProjectFilesFilter {
    ALL,
    KEPT,
    FROM_CHATS,
    IN_CONTEXT;

    public companion object {
        /** The chips worth showing: All, the selected one and every filter that has files. */
        public fun visible(counts: Map<ProjectFilesFilter, Int>, selected: ProjectFilesFilter): List<ProjectFilesFilter> =
            entries.filter { it == ALL || it == selected || (counts[it] ?: 0) > 0 }
    }
}
