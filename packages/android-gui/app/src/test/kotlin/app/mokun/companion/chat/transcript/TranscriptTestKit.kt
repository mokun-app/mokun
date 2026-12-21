package app.mokun.companion.chat.transcript

import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.unit.Density
import app.mokun.client.state.StateStore
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.design.theme.MokunTheme
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** A transcript over a state held in a store, with a data source that answers nothing. */
internal class TestChat(messages: List<TestMessage>, generating: Boolean = false, notice: String? = null) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    val store = StateStore(scope)
    val data = object : TranscriptData {
        override suspend fun fullText(sessionId: String, messageId: String): String? = null
        override suspend fun turnSteps(sessionId: String, turnId: String): List<TurnStepSnapshot>? = null
        override suspend fun stepBodies(sessionId: String, messageId: String): StepBodies? = null
        override suspend fun rewind(sessionId: String, runId: String): String? = null
        override suspend fun revertFile(sessionId: String, runId: String, path: String): String? = null
        override suspend fun regenerate(sessionId: String, userMessageId: String, assistantMessageId: String): String? = null
    }

    init {
        store.adoptFrame(frame(messages, generating, notice), 1)
    }

    val model by lazy { TranscriptModel(store, data, "s1", scope) }

    fun push(messages: List<TestMessage>, generating: Boolean = false) = store.adoptFrame(frame(messages, generating, null), 2)

    private fun frame(messages: List<TestMessage>, generating: Boolean, notice: String?): JsonObject = buildJsonObject {
        put("sessionId", "s1")
        put("generating", generating)
        notice?.let { put("generationNotice", it); put("generationPhase", "failed") }
        put("messages", buildJsonArray {
            messages.forEachIndexed { index, m ->
                add(buildJsonObject {
                    put("id", m.id)
                    put("role", m.role)
                    put("text", m.text)
                    put("order", index + 1)
                    put("createdAt", 1_700_000_000_000L + index * 1000L)
                    m.checkpoint?.let { put("checkpointRunId", it) }
                })
            }
        })
    }
}

internal data class TestMessage(val id: String, val role: String, val text: String, val checkpoint: String? = null)

internal val noCallbacks = TranscriptCallbacks(onOpenLink = {}, onEdit = { _, _ -> }, onShare = {}, onOpenMail = {})

@Composable
internal fun Themed(dark: Boolean = false, fontScale: Float = 1f, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale)) { MokunTheme(darkTheme = dark) { androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.background(MokunTheme.colors.windowBackground)) { content() } } }
}

internal object Shots {
    val dir: File = File(System.getProperty("mokun.shots") ?: "build/shots").apply { mkdirs() }

    fun save(node: SemanticsNodeInteraction, name: String) {
        File(dir, "$name.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    }
}

internal const val TABLE_AND_CODE = """Here is the comparison.

| Option | Cost | Note |
| --- | --- | --- |
| Train | 42 | Scenic route, two changes |
| Bus | 18 | Slow but direct |

```kotlin
fun total(a: Int, b: Int): Int {
    // add them up
    return a + b
}
```

That is all, see the [timetable](https://example.org/times)."""
