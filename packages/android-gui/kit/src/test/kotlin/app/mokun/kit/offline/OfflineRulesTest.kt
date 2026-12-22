package app.mokun.kit.offline

import app.mokun.kit.offline.OfflineBudget.Entry
import app.mokun.kit.offline.OfflinePrefetch.Candidate
import app.mokun.kit.offline.OfflinePrefetch.Conditions
import app.mokun.kit.offline.OfflinePrefetch.MessageFacts
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class OfflineRulesTest {
    @Test
    fun budgetDropsTheOldestUseFirstAndNeverTheState() {
        val entries = listOf(
            Entry("messages/a.json", 60, modified = 30),
            Entry("messages/b.json", 60, modified = 10),
            Entry("outbox.json", 60, modified = 1),
            Entry("images/c.bin", 60, modified = 20),
        )
        assertEquals(listOf("messages/b.json", "images/c.bin"), OfflineBudget.victims(entries, budget = 130))
        assertEquals(emptyList(), OfflineBudget.victims(entries, budget = 240))
    }

    @Test
    fun budgetStopsAsSoonAsItFits() {
        val entries = listOf(Entry("a", 100, 1), Entry("b", 100, 2), Entry("c", 100, 3))
        assertEquals(listOf("a"), OfflineBudget.victims(entries, budget = 200))
    }

    @Test
    fun theDefaultBudgetIs150MiB() {
        assertEquals(157_286_400L, OfflineBudget.DEFAULT_BYTES)
    }

    @Test
    fun idsBecomeSafeFileNames() {
        assertEquals("a_b_c", OfflinePaths.safeName("a/b\\c"))
        assertEquals("_", OfflinePaths.safeName(".."))
        assertEquals("_", OfflinePaths.safeName(""))
        assertEquals("s-1.x_y", OfflinePaths.safeName("s-1.x:y"))
        assertEquals("turns/_/t.json", OfflinePaths.turn("..", "t"))
        assertEquals("messages/chat_1.json", OfflinePaths.transcript("chat 1"))
    }

    @Test
    fun runningAndIncognitoChatsLeaveNothing() {
        assertTrue(OfflineWrites.mayKeepTranscript("s1", incognito = false, generating = false, hasMessages = true))
        assertFalse(OfflineWrites.mayKeepTranscript("s1", incognito = true, generating = false, hasMessages = true))
        assertFalse(OfflineWrites.mayKeepTranscript("s1", incognito = false, generating = true, hasMessages = true))
        assertFalse(OfflineWrites.mayKeepTranscript("", incognito = false, generating = false, hasMessages = true))
        assertFalse(OfflineWrites.mayKeepTranscript("s1", incognito = false, generating = false, hasMessages = false))
    }

    @Test
    fun prefetchNeedsAFreeNetworkAndAWindow() {
        val free = Conditions(inWindow = true, connected = true, metered = false, dataSaver = false)
        assertTrue(OfflinePrefetch.allows(free))
        assertFalse(OfflinePrefetch.allows(free.copy(metered = true)))
        assertFalse(OfflinePrefetch.allows(free.copy(dataSaver = true)))
        assertFalse(OfflinePrefetch.allows(free.copy(inWindow = false)))
        assertFalse(OfflinePrefetch.allows(free.copy(connected = false)))
    }

    @Test
    fun targetsAreTheNewestChatsWithoutAFreshCopy() {
        val rows = (1..40).map { Candidate("s$it", it * 1000.0, isDesignProject = false, isArchived = false) } +
            Candidate("design", 99_000.0, isDesignProject = true, isArchived = false) +
            Candidate("old", 98_000.0, isDesignProject = false, isArchived = true)
        val copies = mapOf("s40" to 40_000L, "s39" to 1L)
        val targets = OfflinePrefetch.targets(rows) { copies[it] }.map { it.id }
        assertEquals(29, targets.size)
        assertEquals("s39", targets.first())
        assertFalse("s40" in targets)
        assertFalse("design" in targets || "old" in targets)
        assertEquals("s11", targets.last())
    }

    @Test
    fun detailsTakeTheNewestDeferredTurnsAndTexts() {
        val messages = (1..10).map { MessageFacts("m$it", turnId = "t$it", bodiesDeferred = it % 2 == 0, textDeferred = it > 7) }
        val details = OfflinePrefetch.details(messages)
        assertEquals(listOf("t10", "t8", "t6", "t4", "t2"), details.turnIds)
        assertEquals(listOf("m10", "m9", "m8"), details.textMessageIds)
    }

    @Test
    fun aChatWithMessagesButNoCopyOfflineSaysSo() {
        assertTrue(OfflinePrefetch.lacksCopy(messageCount = 3, connected = false, holdsCopy = false))
        assertFalse(OfflinePrefetch.lacksCopy(messageCount = 3, connected = true, holdsCopy = false))
        assertFalse(OfflinePrefetch.lacksCopy(messageCount = 3, connected = false, holdsCopy = true))
        assertFalse(OfflinePrefetch.lacksCopy(messageCount = 0, connected = false, holdsCopy = false))
    }
}
