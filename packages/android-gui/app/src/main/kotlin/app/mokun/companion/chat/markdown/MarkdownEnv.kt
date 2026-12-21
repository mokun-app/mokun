package app.mokun.companion.chat.markdown

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.ImageBitmap

/** Where a markdown picture comes from; the host decodes at screen size. Null: it could not be had. */
interface ChatImageSource {
    /** A picture of the chat's own files (`ref` is the chat-relative reference), pinned from the host. */
    suspend fun chatFile(ref: String): ImageBitmap?

    /** A remote picture, asked for only after the person tapped it. */
    suspend fun remote(url: String): ImageBitmap?

    object None : ChatImageSource {
        override suspend fun chatFile(ref: String): ImageBitmap? = null

        override suspend fun remote(url: String): ImageBitmap? = null
    }
}

/** What a markdown view needs from its surroundings: where links go and where pictures come from. */
@Immutable
class MarkdownEnv(
    val onLink: (String) -> Unit,
    val images: ChatImageSource = ChatImageSource.None,
    /** The chat's file base (`ChatFileLink.chatBase`), to turn an image address into a chat file reference. */
    val fileBase: String? = null,
)

/** A thought reads quieter than an answer: the rail's ink, in the system face. */
enum class MarkdownVoice { Answer, Thought }
