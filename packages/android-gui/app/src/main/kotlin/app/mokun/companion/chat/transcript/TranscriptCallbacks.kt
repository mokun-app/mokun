package app.mokun.companion.chat.transcript

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ChatMessage
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.chat.markdown.ChatImageSource

/** What the transcript hands to the rest of the app; every one is the host's to carry out. */
@Immutable
class TranscriptCallbacks(
    /** A link in prose or a step page: the host routes it (chat file, dev origin, or an external browser). */
    val onOpenLink: (String) -> Unit,
    /** Edit a user message: the composer takes the text. */
    val onEdit: (messageId: String, text: String) -> Unit,
    /** Hand text to the system share sheet. */
    val onShare: (String) -> Unit,
    /** Open an e-mail draft in the mail app (`mailto:` address). */
    val onOpenMail: (String) -> Unit = {},
    /** The chat's browser: a page of the project's dev server, or the page a browser step was on. */
    val showInBrowser: (BrowserTarget) -> Unit = {},
    /** Open a file of the chat (a link or the files-changed card). */
    val onOpenFile: (String) -> Unit = {},
    /** Read a message aloud; null hides the control. */
    val onSpeak: ((messageId: String, text: String) -> Unit)? = null,
    /** Report an answer to the people who make Mokun. */
    val onReport: (ChatMessage) -> Unit = {},
    /** Continue a run that stopped before finishing. */
    val onContinue: () -> Unit = {},
    val images: ChatImageSource = ChatImageSource.None,
    /** The chat's file base (`ChatFileLink.chatBase`), for resolving a markdown image address. */
    val fileBase: String? = null,
    /** The plan approval card, drawn by its own package; null draws nothing for a plan row. */
    val planCard: (@Composable (ChatMessage) -> Unit)? = null,
)
