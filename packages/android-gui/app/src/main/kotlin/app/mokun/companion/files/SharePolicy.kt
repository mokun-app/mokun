package app.mokun.companion.files

/**
 * What an artifact can be shared as. The computer renders an HTML page into a self-contained file
 * (`GET /api/artifacts/<chat>/<ref>?export=<format>`), so a page is shared as that export, never as a bare
 * HTML file whose styles and pictures the receiver would not have. Any other file is shared as it is.
 */
internal enum class ShareFormat(val export: String?, val extension: String?, val mime: String?) {
    File(null, null, null),
    Page("html", "html", "text/html"),
    Pdf("pdf", "pdf", "application/pdf"),
    Picture("png", "png", "image/png"),
    Slides("pptx", "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"),
}

internal object SharePolicy {
    /** A page's formats: the page, a PDF and a picture always, slides when the computer lists them for the unit. */
    fun formats(path: String, offered: List<String>? = null): List<ShareFormat> {
        if (!isPage(path)) return listOf(ShareFormat.File)
        val slides = offered?.contains("pptx") == true
        return listOf(ShareFormat.Page, ShareFormat.Pdf, ShareFormat.Picture) + if (slides) listOf(ShareFormat.Slides) else emptyList()
    }

    fun isPage(path: String): Boolean = extensionOf(path) in setOf("html", "htm")

    /** The real name with the export's extension, so the receiving app shows what it is. */
    fun fileName(format: ShareFormat, original: String): String {
        val name = original.replace('/', '_')
        val extension = format.extension ?: return name
        val stem = name.substringBeforeLast('.', name).takeIf { name.contains('.') } ?: name
        return (stem.ifEmpty { "artifact" }) + "." + extension
    }

    /** The type the receiving app is told: the export's own, else by the file's extension. */
    fun mime(format: ShareFormat, name: String): String = format.mime
        ?: android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(extensionOf(name))
        ?: "application/octet-stream"
}
