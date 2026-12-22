package app.mokun.companion.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToIndex
import app.mokun.companion.projects.SliceFrame
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class NoticesPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun `paragraphs become items and long ones are cut by lines`() {
        val long = (1..95).joinToString("\n") { "line $it" }
        val blocks = NoticeBlocks.of("Alpha 1.0 - MIT\r\n\r\n\r\nBeta 2.0 - Apache-2.0\n  \n$long\n")
        assertEquals(listOf("Alpha 1.0 - MIT", "Beta 2.0 - Apache-2.0"), blocks.take(2))
        assertEquals(3, blocks.size - 2)
        assertTrue(blocks.drop(2).all { it.lines().size <= NoticeBlocks.MAX_LINES })
        assertEquals(emptyList(), NoticeBlocks.of(" \n\n "))
    }

    @Test
    fun `the page shows the notices the build wrote and scrolls a long text`() {
        val text = (1..300).joinToString("\n\n") { "Library $it 1.0 - Apache-2.0" }
        compose.setContent { SliceFrame(false, 1f) { NoticesList(NoticeBlocks.of(text)) } }
        compose.onNodeWithText("Library 1 1.0 - Apache-2.0").assertIsDisplayed()
        compose.onNodeWithTag("NoticesPage").performScrollToIndex(299)
        compose.onNodeWithText("Library 300 1.0 - Apache-2.0").assertIsDisplayed()
    }
}
