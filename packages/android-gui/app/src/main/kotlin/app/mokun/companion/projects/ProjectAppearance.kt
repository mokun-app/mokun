package app.mokun.companion.projects

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import app.mokun.design.theme.MokunTheme

/**
 * A project's look: a Phosphor icon id and a palette colour id, as the computer's manifest stores them. The
 * ids and colours are the Mac's `ProjectAppearance`; an id this build does not know falls back to the folder
 * and the quiet ink.
 */
object ProjectAppearance {
    const val DEFAULT_ICON = "folder"
    const val DEFAULT_COLOR = "amber"

    /** The palette in the Mac's order, which is also the picker's. */
    val colorIds: List<String> = listOf("amber", "terracotta", "rose", "plum", "indigo", "teal", "sage", "slate")

    /** The icons the picker offers: the iPhone's curated subset of the catalog. */
    val pickerIcons: List<String> = listOf(
        "folder", "rocket-launch", "briefcase", "book-open", "note-pencil", "file-text",
        "code", "flask", "lightbulb", "brain", "sparkle", "star", "heart", "chart-bar",
        "chart-line-up", "target", "flag", "trophy", "graduation-cap", "airplane-tilt",
        "house", "shopping-cart", "calendar", "leaf", "fire", "atom", "game-controller", "gift",
    )

    private val light = mapOf(
        "amber" to 0xFFBD7A2E, "terracotta" to 0xFFCD6B54, "rose" to 0xFFC8677C, "plum" to 0xFF946CA9,
        "indigo" to 0xFF6776BD, "teal" to 0xFF3B948F, "sage" to 0xFF739A66, "slate" to 0xFF737B86,
    )

    private val dark = mapOf(
        "amber" to 0xFFE29252, "terracotta" to 0xFFE18E78, "rose" to 0xFFDF8FA0, "plum" to 0xFFB992CE,
        "indigo" to 0xFF909FDC, "teal" to 0xFF67BDB4, "sage" to 0xFF95BE85, "slate" to 0xFF9EA8B4,
    )

    /** Phosphor codepoints by icon id: the whole catalog of the Mac, so a project made there still draws its own glyph. */
    private val codePoints: Map<String, Int> = mapOf(
        "folder" to 0xE24A, "folder-open" to 0xE256, "rocket-launch" to 0xE3FE,
        "briefcase" to 0xE0EE, "book-open" to 0xE0E6, "notebook" to 0xE34E,
        "note-pencil" to 0xE34C, "file-text" to 0xE23A, "code" to 0xE1BC,
        "terminal-window" to 0xEAE8, "bug" to 0xE5F4, "gear" to 0xE270,
        "wrench" to 0xE5D4, "flask" to 0xE79E, "lightbulb" to 0xE2DC,
        "brain" to 0xE74E, "sparkle" to 0xE6A2, "star" to 0xE46A,
        "heart" to 0xE2A8, "palette" to 0xE6C8, "paint-brush" to 0xE6F0,
        "camera" to 0xE10E, "image" to 0xE2CA, "music-notes" to 0xE340,
        "video" to 0xE740, "chart-bar" to 0xE150, "chart-line-up" to 0xE156,
        "presentation-chart" to 0xE656, "table" to 0xE476, "database" to 0xE1DE,
        "globe" to 0xE288, "planet" to 0xE652, "compass" to 0xE1C8,
        "map-pin" to 0xE316, "airplane-tilt" to 0xE5D6, "house" to 0xE2C2,
        "buildings" to 0xE102, "shopping-cart" to 0xE41E, "currency-dollar" to 0xE550,
        "calendar" to 0xE108, "clock" to 0xE19A, "target" to 0xE47C,
        "flag" to 0xE244, "trophy" to 0xE67E, "graduation-cap" to 0xE62C,
        "chat-circle" to 0xE168, "envelope" to 0xE214, "users" to 0xE4D6,
        "shield-check" to 0xE40C, "leaf" to 0xE2DA, "tree" to 0xE6DA,
        "sun" to 0xE472, "moon" to 0xE330, "fire" to 0xE242,
        "lightning" to 0xE2DE, "atom" to 0xE5E4, "robot" to 0xE762,
        "game-controller" to 0xE26E, "puzzle-piece" to 0xE596, "gift" to 0xE276,
        "coffee" to 0xE1C2, "magnifying-glass" to 0xE30C, "tag" to 0xE478,
        "bookmark-simple" to 0xE0EA, "pencil-simple" to 0xE3B4, "microphone" to 0xE326,
    )

    fun codePoint(id: String?): Int = codePoints[id] ?: codePoints.getValue(DEFAULT_ICON)

    /** The colour of [id] for the given theme; null when the id is not a palette colour. */
    fun color(id: String?, dark: Boolean): Color? = (if (dark) this.dark else light)[id]?.let(::Color)

    /** The colour in the current theme, the secondary ink for an unknown or missing id. */
    @Composable
    fun themed(id: String?): Color = color(id, MokunTheme.colors.isDark) ?: MokunTheme.colors.inkSecondary
}
