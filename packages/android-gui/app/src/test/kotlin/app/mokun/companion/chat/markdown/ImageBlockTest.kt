package app.mokun.companion.chat.markdown

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.test.junit4.createComposeRule
import app.mokun.companion.projects.SliceFrame
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class ImageBlockTest {
    @get:Rule
    val compose = createComposeRule()

    private class Source(private val picture: ImageBitmap?) : ChatImageSource {
        var asked = 0

        override suspend fun chatFile(ref: String): ImageBitmap? {
            asked += 1
            return picture
        }

        override suspend fun remote(url: String): ImageBitmap? = null
    }

    @Test
    fun `a picture asked for before the chat had an id is asked for again once it has one`() {
        val draft = Source(null)
        val chat = Source(ImageBitmap(4, 4))
        var images: ChatImageSource by mutableStateOf(draft)
        compose.setContent {
            SliceFrame(dark = false, fontScale = 1f) { ImageBlock("Lake", "artifacts/lake.png", MarkdownEnv(onLink = {}, images = images, fileBase = "")) }
        }
        compose.waitForIdle()
        compose.runOnUiThread { images = chat }
        compose.waitForIdle()
        assertEquals(listOf(1, 1), listOf(draft.asked, chat.asked))
    }
}
