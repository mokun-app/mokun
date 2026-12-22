package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SpeechRulesTest {
    @Test
    fun weighsDenseScriptsThreefold() {
        assertEquals(3 * 4, TalkTurnPolicy.latinEquivalentLength("今日晴れ"))
        assertEquals(5, TalkTurnPolicy.latinEquivalentLength("a b c d e"))
    }

    @Test
    fun noiseNeedsAWordAndALength() {
        assertTrue(TalkTurnPolicy.isNoise("...", afterQuestion = true))
        assertTrue(TalkTurnPolicy.isNoise("ok", afterQuestion = false))
        assertFalse(TalkTurnPolicy.isNoise("ok", afterQuestion = true))
        assertFalse(TalkTurnPolicy.isNoise("good morning", afterQuestion = false))
    }

    @Test
    fun aBackchannelOverTheAnswerIsDroppedButALongSentenceIsATurn() {
        assertEquals(TalkTurnPolicy.Verdict.Drop, TalkTurnPolicy.verdict("yes ok", speaking = true))
        assertEquals(TalkTurnPolicy.Verdict.Submit, TalkTurnPolicy.verdict("wait, I have a question", speaking = true))
        assertEquals(TalkTurnPolicy.Verdict.Submit, TalkTurnPolicy.verdict("yes", speaking = true, bargedIn = true, afterQuestion = true))
    }

    @Test
    fun bargeInNeedsLengthOrAFinalResultWithEchoCancellation() {
        assertFalse(TalkTurnPolicy.isBargeIn("stop it", speaking = true))
        assertTrue(TalkTurnPolicy.isBargeIn("stop it", speaking = true, isFinal = true, fullDuplex = true))
        assertFalse(TalkTurnPolicy.isBargeIn("stop it", speaking = true, isFinal = true, fullDuplex = false))
        assertTrue(TalkTurnPolicy.isBargeIn("please stop talking now", speaking = true))
        assertFalse(TalkTurnPolicy.isBargeIn("please stop talking now", speaking = false))
    }

    @Test
    fun submitDelayFollowsFinality() {
        assertEquals(700, TalkTurnPolicy.submitDelayMs(true))
        assertEquals(1800, TalkTurnPolicy.submitDelayMs(false))
        assertTrue(TalkTurnPolicy.endsWithQuestion("Shall we? "))
        assertFalse(TalkTurnPolicy.endsWithQuestion(null))
    }

    @Test
    fun aLateRepeatOfTheLastHandOverIsNotANewTurn() {
        assertTrue(TalkRepeatGuard.isEcho("what is the weather", "Hey, what is the weather", 1_000))
        assertFalse(TalkRepeatGuard.isEcho("what is the weather", "what is the weather", 5_000))
        assertFalse(TalkRepeatGuard.isEcho("something else", "what is the weather", 1_000))
        assertTrue(TalkRepeatGuard.isOwnVoice("the sea is deep", "Remember: The sea is deep and wide."))
        assertFalse(TalkRepeatGuard.isOwnVoice("hi", "hi there friend"))
    }

    @Test
    fun anUtteranceEndsAfterVoiceThenQuiet() {
        val d = UtteranceEndDetector()
        var t = 0L
        repeat(10) { d.ingest(0.05f, t); t += 50 }
        assertFalse(d.isUtteranceOver)
        repeat(10) { d.ingest(0.8f, t); t += 50 }
        assertFalse(d.isUtteranceOver)
        repeat(14) { d.ingest(0.02f, t); t += 50 }
        assertTrue(d.isUtteranceOver)
        d.reset()
        assertFalse(d.isUtteranceOver)
    }

    @Test
    fun aClickIsNotAnUtterance() {
        val d = UtteranceEndDetector()
        var t = 0L
        d.ingest(0.05f, t)
        repeat(2) { t += 50; d.ingest(0.9f, t) }
        repeat(20) { t += 50; d.ingest(0.02f, t) }
        assertFalse(d.isUtteranceOver)
    }

    @Test
    fun levelMapsDecibelsOntoZeroToOne() {
        assertEquals(0f, AudioLevel.normalized(0f))
        assertEquals(1f, AudioLevel.normalized(1f))
        assertTrue(AudioLevel.normalized(0.03f) in 0.4f..0.9f)
        assertEquals(0f, AudioLevel.ofRecognizerDb(-2f))
        assertEquals(1f, AudioLevel.ofRecognizerDb(10f))
        assertEquals(0f, AudioLevel.ofPcm16(ShortArray(4), 4))
    }

    @Test
    fun onlyIsolatedOutputsOrAWorkingCancellerOnTheBuiltInPairListenWhileSpeaking() {
        val speaker = TalkRoute(TalkRoute.Output.BuiltIn, inputBuiltIn = true)
        assertFalse(TalkAudioPlan.listensWhilePlaying(speaker, cancellerWorks = false))
        assertTrue(TalkAudioPlan.listensWhilePlaying(speaker, cancellerWorks = true))
        assertTrue(TalkAudioPlan.listensWhilePlaying(TalkRoute(TalkRoute.Output.Wired, true), cancellerWorks = false))
        assertTrue(TalkAudioPlan.listensWhilePlaying(TalkRoute(TalkRoute.Output.Bluetooth, false), cancellerWorks = false))
        assertFalse(TalkAudioPlan.listensWhilePlaying(TalkRoute(TalkRoute.Output.Usb, false, false), cancellerWorks = true))
        assertTrue(TalkAudioPlan.listensWhilePlaying(TalkRoute(TalkRoute.Output.Usb, false, true), cancellerWorks = false))
        assertFalse(TalkAudioPlan.listensWhilePlaying(TalkRoute(TalkRoute.Output.Other, true), cancellerWorks = true))
    }

    private fun voice(name: String, tag: String, net: Boolean = false, quality: Int = 300, installed: Boolean = true) =
        VoiceChoice(name, tag, net, quality, installed)

    @Test
    fun picksTheBestOfflineVoiceAndNeverANetworkOne() {
        val voices = listOf(
            voice("de-net", "de-DE", net = true, quality = 500),
            voice("de-low", "de-DE", quality = 200),
            voice("de-at", "de-AT", quality = 400),
            voice("en", "en-US"),
            voice("de-missing", "de-CH", installed = false, quality = 600),
        )
        assertEquals("de-low", SpokenLanguage.pick(voices, "de-DE", "en-US")?.name)
        assertEquals("de-at", SpokenLanguage.pick(voices, "de", "en-US")?.name)
        assertEquals("en", SpokenLanguage.pick(voices, "fr", "en-US")?.name)
        assertNull(SpokenLanguage.pick(listOf(voice("net", "fr-FR", net = true)), "fr", "fr-FR"))
    }

    @Test
    fun detectedLanguageNeedsConfidence() {
        assertEquals("de", SpokenLanguage.detected(listOf("de" to 0.9f, "nl" to 0.05f)))
        assertNull(SpokenLanguage.detected(listOf("de" to 0.5f)))
    }

    @Test
    fun theRouteFollowsThePlatformsPriority() {
        val builtIn = listOf(DeviceKind.BuiltIn)
        assertEquals(TalkRoute(TalkRoute.Output.BuiltIn, inputBuiltIn = true), TalkRoutes.of(builtIn, builtIn))
        assertEquals(TalkRoute.Output.Wired, TalkRoutes.of(listOf(DeviceKind.BuiltIn, DeviceKind.Bluetooth, DeviceKind.Wired), builtIn).output)
        assertEquals(TalkRoute.Output.Bluetooth, TalkRoutes.of(listOf(DeviceKind.BuiltIn, DeviceKind.Bluetooth), builtIn).output)
        assertEquals(TalkRoute.Output.Other, TalkRoutes.of(listOf(DeviceKind.BuiltIn, DeviceKind.Other), builtIn).output)
        val headset = TalkRoutes.of(listOf(DeviceKind.Usb), listOf(DeviceKind.Usb))
        assertEquals(TalkRoute(TalkRoute.Output.Usb, inputBuiltIn = false, sharesDeviceWithInput = true), headset)
        assertFalse(TalkRoutes.of(listOf(DeviceKind.Wired), listOf(DeviceKind.Wired)).inputBuiltIn)
    }
}

class TalkAvailabilityTest {
    @Test
    fun everyConditionIsNeeded() {
        assertTrue(TalkAvailability.canTalk(connected = true, chatExists = true, composerEmpty = true, recognizerOnDevice = true))
        assertFalse(TalkAvailability.canTalk(connected = false, chatExists = true, composerEmpty = true, recognizerOnDevice = true))
        assertFalse(TalkAvailability.canTalk(connected = true, chatExists = false, composerEmpty = true, recognizerOnDevice = true))
        assertFalse(TalkAvailability.canTalk(connected = true, chatExists = true, composerEmpty = false, recognizerOnDevice = true))
        assertFalse(TalkAvailability.canTalk(connected = true, chatExists = true, composerEmpty = true, recognizerOnDevice = false))
    }
}
