package app.mokun.kit.speech

import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun sentence(index: Int, text: String, run: Int = 1, tag: String? = "en") = PendingSentence(run, index, text, tag)

class SpeechChunksTest {
    @Test
    fun theFirstSentenceOfARunGoesAloneEvenWhenShort() {
        val queue = mutableListOf(sentence(0, "Hello."), sentence(1, "Second one."))
        val chunk = SpeechChunks.take(queue, startOfRun = true)!!
        assertEquals("Hello.", chunk.text)
        assertEquals(listOf(0), chunk.completed)
        assertEquals(1, queue.size)
    }

    @Test
    fun laterShortSentencesMergeUpToAComfortableLength() {
        val short = "This is a short sentence."
        val queue = (1..8).map { sentence(it, short) }.toMutableList()
        val chunk = SpeechChunks.take(queue, startOfRun = false)!!
        assertEquals(listOf(1, 2, 3, 4, 5), chunk.completed)
        assertTrue(chunk.text.startsWith("$short $short"))
        assertEquals(3, queue.size)
    }

    @Test
    fun anotherRunOrLanguageIsNeverMerged() {
        val queue = mutableListOf(sentence(0, "One."), sentence(0, "Two.", run = 2), sentence(1, "Drei.", run = 2, tag = "de"))
        assertEquals(listOf(0), SpeechChunks.take(queue, startOfRun = false)!!.completed)
        assertEquals(listOf(0), SpeechChunks.take(queue, startOfRun = false)!!.completed)
        assertEquals("Drei.", SpeechChunks.take(queue, startOfRun = false)!!.text)
        assertNull(SpeechChunks.take(queue, startOfRun = false))
    }

    @Test
    fun aSentenceLongerThanTheEngineTakesIsSplitBetweenWordsAndCompletesOnItsLastPiece() {
        val words = (1..120).joinToString(" ") { "word$it" }
        val queue = mutableListOf(sentence(5, "$words."))
        val chunks = generateSequence { SpeechChunks.take(queue, startOfRun = false) }.toList()
        assertTrue(chunks.size >= 3, chunks.size.toString())
        assertTrue(chunks.all { TalkTurnPolicy.latinEquivalentLength(it.text) <= SpeechChunks.MAX_LENGTH })
        assertEquals(listOf(5), chunks.flatMap { it.completed })
        assertEquals(listOf(5), chunks.last().completed)
        assertEquals("$words.", chunks.joinToString(" ") { it.text })
    }

    @Test
    fun chineseSentencesJoinWithoutASpace() {
        val queue = mutableListOf(sentence(1, "你好。", tag = "zh"), sentence(2, "再见。", tag = "zh"))
        assertEquals("你好。再见。", SpeechChunks.take(queue, startOfRun = false)!!.text)
    }

    @Test
    fun routesByScriptNeverByWords() {
        assertEquals(SpeechRoute(SpeechEngine.KokoroChinese, "zh"), SpeechVoiceMap.route("今天天气很好，我们去公园。", "zh-CN"))
        assertEquals(SpeechRoute(SpeechEngine.Supertonic, "ja"), SpeechVoiceMap.route("今日は天気がいいです", "ja"))
        assertEquals(SpeechRoute(SpeechEngine.Supertonic, "ja"), SpeechVoiceMap.route("漢字だけ", "ja-JP"))
        assertEquals(SpeechRoute(SpeechEngine.Supertonic, "de"), SpeechVoiceMap.route("Guten Tag", "de-AT"))
        assertEquals(SpeechRoute(SpeechEngine.Supertonic, "na"), SpeechVoiceMap.route("Hello", "xx"))
        assertEquals(SpeechRoute(SpeechEngine.Supertonic, "na"), SpeechVoiceMap.route("Hello", null))
    }

    @Test
    fun theChosenVoiceCountsOnlyForItsOwnEngine() {
        val voices = listOf(SpeechVoice("supertonic:M2", "supertonic", 6, "M2"), SpeechVoice("kokoro-zh:10", "kokoro-zh", 10, "zh-F8"))
        assertEquals(6, SpeechVoiceMap.sid(SpeechEngine.Supertonic, "supertonic:M2", voices))
        assertEquals(3, SpeechVoiceMap.sid(SpeechEngine.KokoroChinese, "supertonic:M2", voices))
        assertEquals(10, SpeechVoiceMap.sid(SpeechEngine.KokoroChinese, "kokoro-zh:10", voices))
        assertEquals(0, SpeechVoiceMap.sid(SpeechEngine.Supertonic, null, voices))
        assertEquals(2f, SpeechVoiceMap.pace(9.0))
        assertEquals(0.5f, SpeechVoiceMap.pace(0.1))
    }

    @Test
    fun voiceLabelsAndSpeedsFollowTheIphonePicker() {
        val many = SpeechVoice("supertonic:F1", "supertonic", 0, "F1", languages = listOf("en", "de", "fr", "es"))
        val one = SpeechVoice("kokoro-zh:0", "kokoro-zh", 0, "af_maple", languages = listOf("en"))
        assertEquals("Multilingual", SpeechVoiceLabel.languages(many, Locale.ENGLISH, "Multilingual"))
        assertEquals("English", SpeechVoiceLabel.languages(one, Locale.ENGLISH, "Multilingual"))
        assertEquals(listOf("supertonic:F1", "kokoro-zh:0"), SpeechVoiceLabel.ordered(listOf(one, many)).map { it.id })
        assertEquals(listOf(0.8, 1.0, 1.2, 1.5), SpeechVoiceLabel.speeds(1.2))
        assertEquals(listOf(0.8, 1.0, 1.1, 1.2, 1.5), SpeechVoiceLabel.speeds(1.1))
        assertFalse(SpeechVoiceLabel.speeds(1.0).isEmpty())
    }
}
