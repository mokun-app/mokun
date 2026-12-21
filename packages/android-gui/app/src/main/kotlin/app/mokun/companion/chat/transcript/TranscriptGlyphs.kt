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
    val share: Int get() = action("design.share")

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
        "browser" to 0xE0F4, // browser
        "memory" to 0xE74E, // brain
        "image" to 0xE2CA, // image
        "tool" to 0xE5D4, // wrench
    )

    /** MCP draws a vector logomark on the other clients; here the plug glyph stands for it. */
    fun forStep(icon: PresentationIcon): Int = when (icon) {
        PresentationIcon.Mcp -> AppGlyphs.Plug
        else -> stepIcons.getValue(icon.name.lowercase())
    }
}
