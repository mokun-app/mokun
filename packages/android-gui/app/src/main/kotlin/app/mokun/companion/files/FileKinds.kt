package app.mokun.companion.files

/** The family of a file by its extension alone: the table the viewer's renderer choice starts from. */
internal enum class FileKind {
    Image, Pdf, Html, Text, Code, Spreadsheet, Presentation, Document, Archive, Audio, Video, Data, Unknown;

    companion object {
        private val table: Map<String, FileKind> = buildMap {
            fun put(kind: FileKind, vararg extensions: String) = extensions.forEach { put(it, kind) }
            put(Image, "png", "jpg", "jpeg", "gif", "heic", "heif", "tiff", "tif", "webp", "bmp", "ico", "avif", "raw")
            put(Pdf, "pdf")
            put(Html, "html", "htm", "xhtml")
            put(Presentation, "pptx", "ppt", "pptm", "potx", "odp", "key")
            put(Spreadsheet, "xlsx", "xls", "xlsm", "xltx", "ods", "numbers", "csv")
            put(Document, "docx", "doc", "docm", "dotx", "odt", "rtf", "pages", "epub", "mobi")
            put(Archive, "zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "dmg", "iso")
            put(Audio, "mp3", "wav", "aac", "flac", "ogg", "m4a", "wma", "opus", "aiff")
            put(Video, "mp4", "mov", "avi", "mkv", "webm", "m4v", "flv", "wmv", "ogv")
            put(Data, "db", "sqlite", "sqlite3", "parquet", "arrow", "feather", "pkl", "npy", "npz", "hdf5", "h5", "json", "jsonl", "ndjson", "xml")
            put(Text, "txt", "log", "md", "markdown", "rst", "adoc", "tex")
            put(
                Code,
                "swift", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "pyw", "ipynb", "rb", "go", "rs",
                "c", "h", "cc", "cpp", "cxx", "hpp", "java", "kt", "kts", "cs", "vb", "fs",
                "php", "lua", "r", "dart", "ex", "exs", "erl", "hs", "ml", "clj", "zig",
                "sh", "zsh", "bash", "fish", "ps1", "css", "scss", "sass", "less", "sql", "graphql", "gql", "proto",
                "yaml", "yml", "toml", "ini", "cfg", "env", "dockerfile", "tf", "hcl",
            )
        }

        fun ofExtension(extension: String): FileKind = table[extension.lowercase()] ?: Unknown

        fun ofPath(path: String): FileKind = ofExtension(extensionOf(path))
    }
}

/** The lowercase extension of a path's last segment; empty when it has none. */
internal fun extensionOf(path: String): String {
    val name = path.substringAfterLast('/')
    return if (name.contains('.')) name.substringAfterLast('.').lowercase() else ""
}

/** Which renderer previews a file: the one table every client reads (`contracts/canvas-renderers.json`). */
internal enum class CanvasRenderer {
    Html, Markdown, Image, Pdf, Office, Table, Notebook, Audio, Video, Source;

    companion object {
        private val byExtension: Map<String, CanvasRenderer> = buildMap {
            fun put(renderer: CanvasRenderer, vararg extensions: String) = extensions.forEach { put(it, renderer) }
            put(Html, "html", "htm", "xhtml")
            put(Markdown, "md", "markdown")
            put(Image, "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "svg")
            put(Pdf, "pdf")
            put(Office, "docx", "docm", "doc", "rtf", "odt", "pptx", "pptm", "ppt", "odp", "xlsm")
            put(Table, "csv", "tsv", "xlsx", "xls", "ods")
            put(Notebook, "ipynb")
            put(Audio, "mp3", "m4a", "aac", "wav", "flac")
            put(Video, "mp4", "m4v", "mov")
        }
        private val sourceExtras = setOf("json", "jsonl", "ndjson", "xml")

        /** The renderer of [path]; null when it has none and opens in the system's app. */
        fun resolve(path: String): CanvasRenderer? {
            val extension = extensionOf(path)
            if (extension.isEmpty()) return null
            byExtension[extension]?.let { return it }
            if (extension in sourceExtras) return Source
            return when (FileKind.ofExtension(extension)) {
                FileKind.Text, FileKind.Code -> Source
                else -> null
            }
        }
    }
}

/**
 * How the phone shows one file. Pages and SVG stay in the locked web view, which loads them over the
 * pinned route so the computer's policy applies; markdown and text read a copy natively; pictures and PDF
 * are drawn here; everything else (recordings, documents, tables) goes to the system's app.
 */
internal enum class ViewerKind {
    Web, Markdown, Text, Image, Pdf, System;

    /** Every kind but a page reads the downloaded bytes. */
    val readsCopy: Boolean get() = this != Web

    companion object {
        fun of(path: String): ViewerKind = when (CanvasRenderer.resolve(path)) {
            CanvasRenderer.Html -> Web
            CanvasRenderer.Image -> if (extensionOf(path) == "svg") Web else Image
            CanvasRenderer.Markdown -> Markdown
            CanvasRenderer.Source, CanvasRenderer.Notebook -> Text
            CanvasRenderer.Pdf -> Pdf
            CanvasRenderer.Office, CanvasRenderer.Table, CanvasRenderer.Audio, CanvasRenderer.Video, null -> System
        }
    }
}
