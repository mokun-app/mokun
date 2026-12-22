package app.mokun.companion.drawer

import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space

/** The drawer's one set of sizes, so the rows of every page sit on one grid, as on the iPhone. */
object DrawerMetrics {
    /** A row's title: a step over body, so the drawer reads as roomy as the phone's own sidebars. @provenance design */
    val titleSize = 18.sp
    val inset = Space.s24
    val rowPadding = Space.s16
    val navPadding = Space.s16
    val glyph = IconSize.prominent
    val glyphFont = IconSize.prominent
    val primaryGlyph = IconSize.display
    val glyphSpacing = Space.s14
    val groupGap = Space.s24
    val sectionGap = Space.s20
    val primaryGap = Space.s8

    /** The open chat's raised card sits this far in from the drawer's edges. */
    val fillInset = Space.s12
    val statusDot = 8.dp
}
