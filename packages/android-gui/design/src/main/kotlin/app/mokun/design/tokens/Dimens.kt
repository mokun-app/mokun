package app.mokun.design.tokens

import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Spacing steps named by value, the Mac `MokunSpace` scale the iPhone mirrors. */
object Space {
    val s0 = 0.dp
    val s1 = 1.dp
    val s2 = 2.dp
    val s4 = 4.dp
    val s6 = 6.dp
    val s8 = 8.dp
    val s10 = 10.dp
    val s12 = 12.dp
    val s14 = 14.dp
    val s16 = 16.dp
    val s20 = 20.dp
    val s24 = 24.dp
    val s28 = 28.dp
    val s32 = 32.dp
    val s40 = 40.dp
    val s48 = 48.dp
    val s64 = 64.dp
}

/** Corner radii by role, the Mac `MokunRadius` values. */
object Radius {
    val badge = 4.dp
    val row = 8.dp
    val tile = 9.dp
    val textField = 9.dp
    val control = 10.dp
    val panel = 12.dp
    val card = 14.dp
    val bubble = 16.dp
    val emptyCard = 18.dp
    val composer = 20.dp

    /** A group card and a menu. */
    val group = 26.dp

    /** The shoulders of a sheet or a page drawn as one. */
    val sheet = 38.dp
}

/** Glyph sizes, the Mac `MokunIconSize` values. */
object IconSize {
    val statusDot = 6.dp
    val tiny = 11.dp
    val caption = 12.dp
    val control = 14.dp
    val title = 15.dp
    val toolbar = 16.dp
    val large = 20.dp
    val prominent = 22.dp
    val empty = 24.dp
    val hero = 26.dp
    val display = 28.dp
}

/** Text sizes by role on the phone's ramp; the system scales them with the font size setting. */
object TypeSize {
    val body = 17.sp
    val callout = 16.sp
    val label = 15.sp
    val caption = 13.sp
    val badge = 12.sp
    val micro = 11.sp
    val heading = 20.sp
    val panelTitle = 22.sp
    val pageTitle = 34.sp
}

/** The smallest touch target: Material's 48 dp. */
val TouchTarget = 48.dp
