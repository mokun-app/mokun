package app.mokun.kit.markdown

/** Spaces and tabs as the markdown grammar trims them: Unicode space separators and the tab, no line breaks. */
internal fun Char.isInlineSpace(): Boolean = this == '\t' || Character.getType(this) == Character.SPACE_SEPARATOR.toInt()

/** Inline spaces and line breaks (LF, CR, VT, FF, NEL, LS, PS). */
internal fun Char.isSpaceOrBreak(): Boolean =
    isInlineSpace() || this == '\n' || this == '\r' || this == '\u000B' || this == '\u000C' ||
        this == '\u0085' || this == '\u2028' || this == '\u2029'

internal fun String.trimInlineSpaces(): String = trim { it.isInlineSpace() }

internal fun String.trimSpacesAndBreaks(): String = trim { it.isSpaceOrBreak() }

/** The number of user-perceived characters, as a width estimate counts them. */
internal fun String.graphemeCount(): Int {
    if (isEmpty()) return 0
    val iterator = java.text.BreakIterator.getCharacterInstance()
    iterator.setText(this)
    var count = 0
    while (iterator.next() != java.text.BreakIterator.DONE) count++
    return count
}
