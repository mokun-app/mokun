package app.mokun.companion.chat.transcript

import app.mokun.client.wire.PresentationIcon
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.UiActionTable

/**
 * The Phosphor glyphs the transcript draws. Actions take their code point from the shared action table;
 * the step icons are the Tauri client's list (`Icon.tsx`), which a test compares to these.
 */
internal object TranscriptGlyphs {
    private fun action(id: String): Int = requireNotNull(UiActionTable[id]) { "unknown action $id" }.rest.codePoint

    val copy: Int get() = action("message.copy")
    val regenerate: Int get() = action("message.regenerate")
    val edit: Int get() = action("message.edit")
    val restore: Int get() = action("message.restore")

    /** Phosphor `export`. */
    const val share = 0xEAF0

    /** Phosphor `speaker-high`. */
    const val speak = 0xE44A

    /** Step icon id (the wire's name) to code point. */
    val stepIcons: Map<String, Int> = mapOf(
        "read" to 0xE0E6, // book-open
        "write" to 0xEBC6, // pencil-simple-line
        "terminal" to 0xEAE8, // terminal-window
        "web" to 0xE288, // globe
        "search" to 0xE30C, // magnifying-glass
        "git" to 0xE278, // git-branch
        "document" to 0xE23A, // file-text
        "browser" to AppGlyphs.Compass,
        "memory" to 0xE74E, // brain
        "image" to 0xE2CA, // image
        "tool" to 0xE5D4, // wrench
    )

    /** MCP draws a vector logomark on the other clients; here the plug glyph stands for it. */
    fun forStep(icon: PresentationIcon): Int = when (icon) {
        PresentationIcon.Mcp -> AppGlyphs.Plug
        else -> stepIcons.getValue(icon.name.lowercase())
    }

    private val imageExt = setOf("png", "jpg", "jpeg", "gif", "heic", "heif", "tiff", "tif", "webp", "bmp", "ico", "avif", "raw")
    private val htmlExt = setOf("html", "htm", "xhtml")
    private val textExt = setOf("txt", "log", "md", "markdown", "rst", "adoc", "tex", "pdf", "docx", "doc", "docm", "dotx", "odt", "rtf", "pages", "epub", "mobi")
    private val sheetExt = setOf("xlsx", "xls", "xlsm", "xltx", "ods", "numbers", "csv")
    private val archiveExt = setOf("zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "dmg", "iso")
    private val codeExt = setOf(
        "swift", "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "pyw", "ipynb", "rb", "go", "rs", "c", "h", "cc", "cpp", "cxx", "hpp",
        "java", "kt", "kts", "cs", "php", "lua", "r", "dart", "ex", "exs", "sh", "zsh", "bash", "fish", "ps1", "css", "scss", "sass", "less",
        "sql", "graphql", "gql", "proto", "yaml", "yml", "toml", "ini", "cfg", "env", "json", "jsonl", "ndjson", "xml",
    )

    /** The glyph of a changed file by its extension, the family table of the iPhone's `ArtifactFileKind`. */
    fun forFile(path: String): Int {
        val ext = path.substringAfterLast('/').substringAfterLast('.', "").lowercase()
        return when (ext) {
            in imageExt -> AppGlyphs.Images
            in htmlExt -> AppGlyphs.Compass
            in textExt -> AppGlyphs.FileText
            in sheetExt -> AppGlyphs.Grid
            in archiveExt -> AppGlyphs.Archive
            in codeExt -> AppGlyphs.Code
            else -> AppGlyphs.File
        }
    }
}
