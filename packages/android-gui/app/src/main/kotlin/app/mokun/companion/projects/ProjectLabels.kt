package app.mokun.companion.projects

import androidx.annotation.StringRes
import app.mokun.companion.R

/** The spoken names of the picker's icons and colours; an id outside the picker has no name and is not offered. */
object ProjectLabels {
    @StringRes
    fun icon(id: String): Int? = when (id) {
        "folder" -> R.string.project_icon_folder
        "rocket-launch" -> R.string.project_icon_rocket_launch
        "briefcase" -> R.string.project_icon_briefcase
        "book-open" -> R.string.project_icon_book_open
        "note-pencil" -> R.string.project_icon_note_pencil
        "file-text" -> R.string.project_icon_file_text
        "code" -> R.string.project_icon_code
        "flask" -> R.string.project_icon_flask
        "lightbulb" -> R.string.project_icon_lightbulb
        "brain" -> R.string.project_icon_brain
        "sparkle" -> R.string.project_icon_sparkle
        "star" -> R.string.project_icon_star
        "heart" -> R.string.project_icon_heart
        "chart-bar" -> R.string.project_icon_chart_bar
        "chart-line-up" -> R.string.project_icon_chart_line_up
        "target" -> R.string.project_icon_target
        "flag" -> R.string.project_icon_flag
        "trophy" -> R.string.project_icon_trophy
        "graduation-cap" -> R.string.project_icon_graduation_cap
        "airplane-tilt" -> R.string.project_icon_airplane_tilt
        "house" -> R.string.project_icon_house
        "shopping-cart" -> R.string.project_icon_shopping_cart
        "calendar" -> R.string.project_icon_calendar
        "leaf" -> R.string.project_icon_leaf
        "fire" -> R.string.project_icon_fire
        "atom" -> R.string.project_icon_atom
        "game-controller" -> R.string.project_icon_game_controller
        "gift" -> R.string.project_icon_gift
        else -> null
    }

    @StringRes
    fun color(id: String): Int? = when (id) {
        "amber" -> R.string.project_color_amber
        "terracotta" -> R.string.project_color_terracotta
        "rose" -> R.string.project_color_rose
        "plum" -> R.string.project_color_plum
        "indigo" -> R.string.project_color_indigo
        "teal" -> R.string.project_color_teal
        "sage" -> R.string.project_color_sage
        "slate" -> R.string.project_color_slate
        else -> null
    }
}
