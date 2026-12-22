package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlinx.serialization.json.Json

class SpeechStatusTest {
    @Test
    fun readsTheStatusTheComputerSends() {
        val text = """
            {"engines":{"supertonic":{"available":true,"extra":1}},
             "voices":[{"id":"supertonic:F1","engine":"supertonic","sid":0,"name":"F1","gender":"female","languages":["en","de"]}],
             "terms":{"version":2,"accepted":false,"title":"Terms","text":"Intro\n- one"},
             "settings":{"voiceId":null,"speed":1.2},"unknown":true}
        """.trimIndent()
        val status = Json { ignoreUnknownKeys = true }.decodeFromString(SpeechStatus.serializer(), text)
        assertEquals(1.2, status.playback.speed)
        assertEquals(null, status.playback.voiceId)
        assertEquals("supertonic:F1", status.voices.single().id)
        assertFalse(status.terms.accepted)
        assertEquals(2, status.terms.version)
    }
}
