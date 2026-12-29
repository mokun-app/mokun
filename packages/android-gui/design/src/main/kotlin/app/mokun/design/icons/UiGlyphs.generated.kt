// GENERATED from contracts/ui-actions.json by scripts/design/generate-android-glyphs.mjs — do not edit; run `npm run android-glyphs:generate`.

package app.mokun.design.icons

/** One state of an action: the English base label (accessible name) and the Phosphor codepoint. */
public data class GlyphState(val label: String, val codePoint: Int)

/** An action's resting state and, for a toggle, its pressed state. */
public data class UiActionSpec(val rest: GlyphState, val on: GlyphState?)

/** Every labelled action of `contracts/ui-actions.json`, by id. */
public val UiActionTable: Map<String, UiActionSpec> = mapOf(
    "pane.fill" to UiActionSpec(GlyphState("Fill the window", 0xE0A2), GlyphState("Show the chat", 0xE09A)),
    "element.select" to UiActionSpec(GlyphState("Select an element", 0xE7C8), GlyphState("Stop selecting", 0xE7C8)),
    "design.back" to UiActionSpec(GlyphState("Back to all designs", 0xE138), null),
    "design.mode.edit" to UiActionSpec(GlyphState("Edit page", 0xE3B4), null),
    "design.mode.comment" to UiActionSpec(GlyphState("Comment", 0xE17A), null),
    "design.mode.operate" to UiActionSpec(GlyphState("Try it", 0xE3D0), null),
    "design.panel" to UiActionSpec(GlyphState("Show page panel", 0xEC24), GlyphState("Hide page panel", 0xEC24)),
    "design.comment" to UiActionSpec(GlyphState("Comments", 0xE17C), null),
    "design.controls" to UiActionSpec(GlyphState("Controls", 0xE434), null),
    "design.applyEdit" to UiActionSpec(GlyphState("Apply", 0xE182), null),
    "design.sendAgain" to UiActionSpec(GlyphState("Send this comment again", 0xE398), null),
    "design.present" to UiActionSpec(GlyphState("Present", 0xE654), null),
    "design.export" to UiActionSpec(GlyphState("Export", 0xE20C), null),
    "design.toChat" to UiActionSpec(GlyphState("In a chat project…", 0xE168), null),
    "design.toCode" to UiActionSpec(GlyphState("Have it built as an app…", 0xE1BC), null),
    "design.open" to UiActionSpec(GlyphState("Open in Design", 0xE590), null),
    "design.improveInDesign" to UiActionSpec(GlyphState("Improve in Design", 0xE6A2), null),
    "design.compareWithApp" to UiActionSpec(GlyphState("Compare with the running app", 0xE836), null),
    "page.reload" to UiActionSpec(GlyphState("Reload", 0xE036), null),
    "message.regenerate" to UiActionSpec(GlyphState("Regenerate response", 0xE036), null),
    "message.fork" to UiActionSpec(GlyphState("Fork from here", 0xE278), null),
    "file.mention" to UiActionSpec(GlyphState("Mention a file", 0xE2A2), null),
    "message.copy" to UiActionSpec(GlyphState("Copy response", 0xE1CA), null),
    "message.edit" to UiActionSpec(GlyphState("Edit message", 0xE3AE), null),
    "message.restore" to UiActionSpec(GlyphState("Restore checkpoint", 0xE08A), null),
)

/** The icon-only concepts (close, more, back), by id. */
public val UiGlyphTable: Map<String, Int> = mapOf(
    "close" to 0xE4F6,
    "more" to 0xE1FE,
    "back" to 0xE138,
)
