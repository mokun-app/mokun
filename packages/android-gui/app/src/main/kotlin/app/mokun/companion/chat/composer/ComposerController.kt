package app.mokun.companion.chat.composer

/** What other screens of a chat may ask of its composer. */
interface ComposerController {
    /** Opens a message for editing; the screen asks first when that would replace unsent typing. */
    fun requestEdit(messageId: String, text: String)

    /** Puts text at the end of the field, on a line of its own. */
    fun insertText(text: String)
}

/** A message waiting for the person to confirm replacing the draft. */
internal data class PendingEdit(val messageId: String, val text: String)
