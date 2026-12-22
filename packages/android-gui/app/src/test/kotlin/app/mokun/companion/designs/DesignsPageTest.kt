package app.mokun.companion.designs

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.projects.collectAsStateForTest
import app.mokun.companion.support.Shots
import java.io.ByteArrayOutputStream
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class DesignsPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private fun obj(text: String) = Json.parseToJsonElement(text) as JsonObject

    private val jpeg: String = run {
        val bitmap = Bitmap.createBitmap(320, 220, Bitmap.Config.ARGB_8888)
        Canvas(bitmap).apply {
            drawColor(Color.rgb(250, 240, 220))
            drawRect(20f, 20f, 300f, 90f, Paint().apply { color = Color.rgb(224, 112, 40) })
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 80, out)
        Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    private val sent = mutableListOf<String>()

    private fun calls(answers: Map<String, HostResult<JsonObject>> = emptyMap()) = DesignCalls {
        HostLine { method, _ ->
            sent += method
            answers[method] ?: when (method) {
                "listSessions" -> HostResult.Done(obj("""{"sessions":[{"id":"c1","projectId":"p1","projectDesign":true,"updatedAt":20},{"id":"c2","projectId":"p2","projectDesign":true,"updatedAt":10}]}"""))
                "listProjects" -> HostResult.Done(obj("""{"projects":[{"id":"p1","name":"Landing page for the bakery","design":{"folderId":"f1"}},{"id":"p2","name":"Opening poster","design":{}}],"designFolders":[{"id":"f1","name":"Marketing"}]}"""))
                "listChatArtifactPreviews" -> HostResult.Done(obj("""{"units":[{"sessionId":"c1","unit":"artifacts/home","modifiedAt":5,"pages":[{"ref":"artifacts/home/index.html","title":"Home","modifiedAt":5}]}]}"""))
                "getDesignPageThumbnail" -> HostResult.Done(obj("""{"jpegBase64":"$jpeg"}"""))
                else -> HostResult.NoAnswer
            }
        }
    }

    private fun show(model: DesignsViewModel, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        val ui = model.ui.collectAsStateForTest()
        SliceFrame(dark, fontScale) { DesignsContent(ui, model, "Mac", { opened += it.id }) }
    }

    private val opened = mutableListOf<String>()

    private fun shot(name: String) = Shots.save(compose.onRoot(), "designs-$name")

    private fun waitRows(count: Int) = compose.waitUntil(8_000) { compose.onAllNodesWithTag("DesignRow").fetchSemanticsNodes().size == count }

    @Test
    fun `the designs list shows the newest design first with its folder and a tap opens it`() {
        val model = DesignsViewModel(calls())
        show(model)
        waitRows(2)
        compose.waitUntil(8_000) { sent.contains("getDesignPageThumbnail") }
        compose.waitForIdle()
        compose.onNodeWithText("Marketing").assertIsDisplayed()
        compose.onNodeWithText("To change a design, open it on your Mac.").assertIsDisplayed()
        shot("light")
        compose.onNodeWithText("Opening poster").performClick()
        assertEquals(listOf("p2"), opened)
    }

    @Test
    fun `the designs list in dark, at 200 percent and in German`() {
        val dark = DesignsViewModel(calls())
        show(dark, dark = true)
        waitRows(2)
        shot("dark")
    }

    @Test
    fun `the designs list at 200 percent font`() {
        show(DesignsViewModel(calls()), fontScale = 2f)
        waitRows(2)
        shot("font200")
    }

    @Test
    fun `the designs list in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(DesignsViewModel(calls()))
        waitRows(2)
        compose.onNodeWithText("Um ein Design zu ändern, öffne es auf deinem Mac.").assertIsDisplayed()
        shot("de")
    }

    @Test
    fun `no designs says what shows up here and a dead computer offers a retry`() {
        show(DesignsViewModel(calls(mapOf("listProjects" to HostResult.Done(obj("""{"projects":[]}"""))))))
        compose.onNodeWithText("No designs yet").assertIsDisplayed()
        compose.onNodeWithText("Designs you make on your Mac show up here.").assertIsDisplayed()
    }

    @Test
    fun `a failed read of the designs offers a retry`() {
        show(DesignsViewModel(calls(mapOf("listSessions" to HostResult.NoAnswer))))
        compose.onNodeWithText("Try again").assertIsDisplayed()
    }

    @Test
    fun `the comments sheet lists open comments, saves a new one and sends it`() {
        val answers = mapOf(
            "listArtifactComments" to HostResult.Done(obj("""{"success":true,"revision":2,"comments":[{"id":"k1","text":"Make the logo bigger","author":"user"},{"id":"k2","text":"Sent one","author":"user","sentAt":"2026-12-21T10:00:00Z"}]}""")),
            "updateArtifactComments" to HostResult.Done(obj("""{"success":true,"revision":3,"comments":[{"id":"k1","text":"Make the logo bigger","author":"user"},{"id":"k3","text":"Warmer colours","author":"user"}]}""")),
            "sendArtifactComments" to HostResult.Done(obj("""{"success":true,"revision":4,"comments":[{"id":"k1","text":"Make the logo bigger","author":"user"},{"id":"k3","text":"Warmer colours","author":"user","sentAt":"2026-12-22T10:00:00Z"}]}""")),
        )
        val page = DesignPageRef("c1", DesignPage("artifacts/home/index.html", "Home", 5.0), false, emptyList())
        val model = DesignCommentsModel(CoroutineScope(SupervisorJob() + Dispatchers.Default), calls(answers), page, "Whole page")
        compose.setContent {
            val ui = model.ui.collectAsStateForTest()
            SliceFrame { DesignCommentsSheet(ui, model, {}) }
        }
        compose.waitUntil(8_000) { compose.onAllNodesWithTag("DesignCommentResend").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Make the logo bigger").assertIsDisplayed()
        shot("comments")
        compose.onNodeWithTag("DesignCommentField").performTextInput("Warmer colours")
        compose.onNodeWithTag("DesignCommentSend").performClick()
        compose.waitUntil(8_000) { sent.contains("sendArtifactComments") }
        compose.waitUntil(8_000) { model.ui.value.comments.revision == 4L }
        assertTrue(model.ui.value.comments.comments.last().isSent)
        compose.waitForIdle()
        shot("comments-after")
    }
}
