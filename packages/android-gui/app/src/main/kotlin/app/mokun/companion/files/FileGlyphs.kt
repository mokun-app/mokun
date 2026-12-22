package app.mokun.companion.files

import app.mokun.design.icons.AppGlyphs

/** The icon of a file row: a picture, a page, a document; the family comes from the renderer table. */
internal object FileGlyphs {
    private const val IMAGE = 0xE2CA
    private const val PAGE = AppGlyphs.Compass
    private const val DOCUMENT = 0xE23A

    fun forPath(path: String): Int = when (CanvasRenderer.resolve(path)) {
        CanvasRenderer.Image -> IMAGE
        CanvasRenderer.Html -> PAGE
        else -> DOCUMENT
    }
}
