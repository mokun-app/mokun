package app.mokun.kit.share

import app.mokun.kit.contractJson
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ShareIntakeTest {
    @Test
    fun limitsAreTheAttachmentContract() {
        val limits = contractJson("attachment-wire").jsonObject.getValue("limits").jsonObject
        assertEquals(limits.getValue("maxPerMessage").jsonPrimitive.content.toInt(), ShareIntake.MAX_FILES)
        assertEquals(limits.getValue("maxInlineBytes").jsonPrimitive.content.toLong(), ShareIntake.MAX_FILE_BYTES)
    }

    @Test
    fun onlyForeignContentAddressesAreCopied() {
        val own = "app.mokun.companion"
        assertTrue(ShareIntake.acceptsUri("content", "com.example.photos.provider", own))
        assertFalse(ShareIntake.acceptsUri("file", "", own))
        assertFalse(ShareIntake.acceptsUri(null, "x", own))
        assertFalse(ShareIntake.acceptsUri("content", "app.mokun.companion", own))
        assertFalse(ShareIntake.acceptsUri("content", "APP.MOKUN.COMPANION.files", own))
        assertFalse(ShareIntake.acceptsUri("content", "app.mokun.companion@evil.example", own))
        assertTrue(ShareIntake.acceptsUri("content", "app.mokun.companionx", own))
    }

    @Test
    fun namesLoseSeparatorsAndGainAnExtension() {
        assertEquals("passwd", ShareIntake.fileName("../../etc/passwd", null, 1))
        assertEquals("photo.jpg", ShareIntake.fileName("photo", "image/jpeg", 1))
        assertEquals("photo.png", ShareIntake.fileName("photo.png", "image/jpeg", 1))
        assertEquals("shared-3", ShareIntake.fileName(null, null, 3))
        assertEquals("shared-2.pdf", ShareIntake.fileName("..", "application/pdf", 2))
        assertEquals("hidden", ShareIntake.fileName(".hidden", null, 1))
        assertEquals("a b.txt", ShareIntake.fileName("a\u0000 b\n.txt", null, 1))
    }

    @Test
    fun longNamesFitAndKeepTheirExtension() {
        val name = ShareIntake.fileName("é".repeat(200) + ".pdf", null, 1)
        assertTrue(name.endsWith(".pdf"))
        assertTrue(name.toByteArray().size <= 120)
        assertTrue(name.removeSuffix(".pdf").all { it == 'é' })
    }

    @Test
    fun clashesAreNumberedBeforeTheExtension() {
        assertEquals("a.txt", ShareIntake.uniqueName("a.txt", emptySet()))
        assertEquals("a 2.txt", ShareIntake.uniqueName("a.txt", setOf("a.txt")))
        assertEquals("a 3.txt", ShareIntake.uniqueName("a.txt", setOf("a.txt", "a 2.txt")))
        assertEquals("note 2", ShareIntake.uniqueName("note", setOf("note")))
    }

    @Test
    fun subjectLeadsUnlessTheTextHoldsIt() {
        assertEquals("Title\nhttps://x.example", ShareIntake.messageText("Title", "https://x.example"))
        assertEquals("Title and more", ShareIntake.messageText("Title", "Title and more"))
        assertEquals("only", ShareIntake.messageText(null, " only "))
        assertEquals("subject", ShareIntake.messageText("subject", null))
    }

    @Test
    fun batchIdsAreUuidsOnly() {
        assertTrue(ShareIntake.isBatchId("123e4567-e89b-12d3-a456-426614174000"))
        assertFalse(ShareIntake.isBatchId("../123e4567-e89b-12d3-a456-426614174000"))
        assertFalse(ShareIntake.isBatchId(null))
    }

    @Test
    fun aShareExpiresAfterADay() {
        assertFalse(ShareIntake.expired(createdAtMs = 0, nowMs = ShareIntake.RETENTION_MS))
        assertTrue(ShareIntake.expired(createdAtMs = 0, nowMs = ShareIntake.RETENTION_MS + 1))
    }

    @Test
    fun payloadKinds() {
        assertEquals(SharePayload.File, ShareKinds.of(hasStream = true, text = "x"))
        assertEquals(SharePayload.WebLink, ShareKinds.of(false, " https://example.org/a?b=1 "))
        assertEquals(SharePayload.Text, ShareKinds.of(false, "see https://example.org"))
        assertNull(ShareKinds.of(false, "  "))
    }
}
