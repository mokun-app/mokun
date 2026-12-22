package app.mokun.companion.library

import app.mokun.companion.files.FileKind
import app.mokun.design.icons.AppGlyphs

/** The icon of a library row by the family of its file, the iPhone's pairing: a web page is a compass, a sheet a table. */
internal object LibraryGlyphs {
    private const val CODE = 0xE1BC
    private const val TABLE = 0xE476
    private const val PRESENTATION = 0xE656
    private const val ARCHIVE = 0xE00C
    private const val WAVEFORM = 0xE802
    private const val VIDEO = 0xE740
    private const val DATABASE = 0xE1DE

    fun forPath(path: String): Int = when (FileKind.ofPath(path)) {
        FileKind.Image -> AppGlyphs.Image
        FileKind.Html -> AppGlyphs.Compass
        FileKind.Pdf, FileKind.Text, FileKind.Document -> AppGlyphs.FileText
        FileKind.Code -> CODE
        FileKind.Spreadsheet -> TABLE
        FileKind.Presentation -> PRESENTATION
        FileKind.Archive -> ARCHIVE
        FileKind.Audio -> WAVEFORM
        FileKind.Video -> VIDEO
        FileKind.Data -> DATABASE
        FileKind.Unknown -> AppGlyphs.File
    }
}
