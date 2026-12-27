package app.mokun.companion.chat.composer

import androidx.compose.ui.unit.dp
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.ComposerQueueItem
import app.mokun.client.wire.ModelChoice
import app.mokun.client.wire.ThinkingCapabilities
import app.mokun.client.wire.ThinkingLevel
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking

class ComposerRulesTest {
    @Test
    fun `the button at the end follows the table`() {
        assertEquals(Trailing.None, ComposerButtons.of(generating = false, canSubmit = false))
        assertEquals(Trailing.Send, ComposerButtons.of(generating = false, canSubmit = true))
        assertEquals(Trailing.SendAndStop, ComposerButtons.of(generating = true, canSubmit = true))
        assertEquals(Trailing.Stop, ComposerButtons.of(generating = true, canSubmit = false))
    }

    @Test
    fun `nothing is sent while a file uploads or a first send runs, and an empty field needs a file`() {
        assertFalse(ComposerButtons.canSubmit(hasText = true, hasFiles = false, uploading = true, sending = false))
        assertFalse(ComposerButtons.canSubmit(hasText = true, hasFiles = false, uploading = false, sending = true))
        assertFalse(ComposerButtons.canSubmit(hasText = false, hasFiles = false, uploading = false, sending = false))
        assertTrue(ComposerButtons.canSubmit(hasText = false, hasFiles = true, uploading = false, sending = false))
    }

    @Test
    fun `the field grows to a third of the window and a quick downward swipe hides the keyboard`() {
        assertEquals(240f, ComposerFieldRules.maxHeight(800.dp).value, 0.01f)
        assertTrue(ComposerFieldRules.isDismissSwipe(dx = 5f, dy = 40f, velocityY = 900f))
        assertFalse(ComposerFieldRules.isDismissSwipe(dx = 5f, dy = 10f, velocityY = 900f))
        assertFalse(ComposerFieldRules.isDismissSwipe(dx = 60f, dy = 40f, velocityY = 900f))
        assertFalse(ComposerFieldRules.isDismissSwipe(dx = 5f, dy = 40f, velocityY = 100f))
    }

    @Test
    fun `a readable picture of the right size and no place goes as it is, anything else is re-encoded`() {
        assertTrue(ImagePlan.leavesAsIs("a.PNG", 2048, hasLocation = false))
        assertFalse(ImagePlan.leavesAsIs("a.png", 2049, hasLocation = false))
        assertFalse(ImagePlan.leavesAsIs("a.jpg", 100, hasLocation = true))
        assertFalse(ImagePlan.leavesAsIs("a.heic", 100, hasLocation = false))
        assertFalse(ImagePlan.leavesAsIs("a.jpg", null, hasLocation = false))
    }

    @Test
    fun `vector and animated pictures are never touched`() {
        assertFalse(ImagePlan.isRaster("logo.svg", "image/svg+xml"))
        assertFalse(ImagePlan.isRaster("loop.gif", null))
        assertTrue(ImagePlan.isRaster("shot.heic", null))
        assertTrue(ImagePlan.isRaster("x", "image/webp"))
        assertFalse(ImagePlan.isRaster("notes.txt", "text/plain"))
    }

    @Test
    fun `a photo is always encoded and never the original`() = runBlocking {
        val codec = FakeCodec(jpeg = byteArrayOf(1, 2))
        val made = AttachmentPrep(codec).photo(FakeItem("raw", ByteArray(50)), "photo-1.jpg")
        assertEquals("photo-1.jpg", (made as Prepared.Ready).filename)
        assertEquals(listOf<Byte>(1, 2), made.bytes.toList())
        assertEquals(1, codec.encodes)
        Unit
    }

    @Test
    fun `a file over the limit is refused before it is read`() = runBlocking {
        var read = false
        val big = object : PickedItem {
            override val name = "huge.mov"
            override val mimeType: String? = null
            override val declaredBytes: Long? = AttachmentLimits.MAX_INLINE_BYTES + 1

            override suspend fun read(limit: Long): ByteArray? { read = true; return null }
        }
        val made = AttachmentPrep(FakeCodec()).file(big)
        assertTrue(made is Prepared.Failed && made.notice is ComposerNotice.FileTooLarge)
        assertFalse(read)
        Unit
    }

    @Test
    fun `a picture file in a readable format at a fitting size is sent untouched and a large one is re-encoded as jpeg`() = runBlocking {
        val small = AttachmentPrep(FakeCodec(edge = 500)).file(FakeItem("a.png", ByteArray(10), "image/png"))
        assertEquals("a.png", (small as Prepared.Ready).filename)
        assertEquals(10, small.bytes.size)
        val large = AttachmentPrep(FakeCodec(edge = 4000, jpeg = byteArrayOf(7))).file(FakeItem("big.png", ByteArray(10), "image/png"))
        assertEquals("big.jpg", (large as Prepared.Ready).filename)
        assertEquals(listOf<Byte>(7), large.bytes.toList())
        val located = AttachmentPrep(FakeCodec(edge = 500, location = true, jpeg = byteArrayOf(8))).file(FakeItem("here.jpg", ByteArray(10), "image/jpeg"))
        assertEquals(listOf<Byte>(8), (located as Prepared.Ready).bytes.toList())
        Unit
    }

    @Test
    fun `full auto asks once per computer and only when switching to it`() {
        assertTrue(FullAutoConsent.needsConfirmation(ApprovalMode.FullAuto, ApprovalMode.Ask, acknowledged = false))
        assertFalse(FullAutoConsent.needsConfirmation(ApprovalMode.FullAuto, ApprovalMode.Ask, acknowledged = true))
        assertFalse(FullAutoConsent.needsConfirmation(ApprovalMode.FullAuto, ApprovalMode.FullAuto, acknowledged = false))
        assertFalse(FullAutoConsent.needsConfirmation(ApprovalMode.Plan, ApprovalMode.Ask, acknowledged = false))
    }

    @Test
    fun `models group by provider and a paused one cannot be picked`() {
        val groups = ModelChoices.groups(
            listOf(ModelChoice("a", "Alpha", "m1"), ModelChoice("b", "Beta", "m2", paused = "missingKey"), ModelChoice("a", "Alpha", "m3")),
            emptyList(), "a", "m3",
        )
        assertEquals(listOf("Alpha", "Beta"), groups.map { it.label })
        assertEquals(listOf("m1", "m3"), groups[0].rows.map { it.model })
        assertEquals(listOf(false, true), groups[0].rows.map { it.active })
        assertEquals(ModelPause.NeedsKey, groups[1].rows.single().pause)
        assertEquals("a" to "m3", ModelChoices.parse(ModelChoices.rowId("a", "m3")))
    }

    @Test
    fun `an older computer lists models flat and the row ids still parse`() {
        val groups = ModelChoices.groups(null, listOf("m1", "m2"), null, "m2")
        assertEquals(1, groups.size)
        assertEquals("", groups[0].provider)
        assertEquals(listOf(false, true), groups[0].rows.map { it.active })
        assertEquals("" to "m2", ModelChoices.parse(groups[0].rows[1].id))
    }

    @Test
    fun `thinking offers the model's own levels, else the three words disabled for a model that cannot`() {
        val caps = ThinkingCapabilities(controllable = true, levels = listOf(ThinkingLevel("low", "low"), ThinkingLevel("high", "high")), defaultLevelId = "low")
        assertEquals(listOf("low", "high"), ThinkingChoices.choices(caps).map { it.id })
        assertEquals("Low", ThinkingChoices.choices(caps)[0].label)
        assertEquals("high", ThinkingChoices.effective("auto", "high"))
        assertEquals("High", ThinkingChoices.currentLabel("auto", caps, "high"))
        // An older computer reports no effective level: the stored setting shows as it is.
        assertEquals("max", ThinkingChoices.effective("max", null))
        assertEquals("Max", ThinkingChoices.currentLabel("max", caps, ""))
        val none = ThinkingCapabilities(controllable = false)
        assertTrue(ThinkingChoices.choices(none).none { it.enabled })
        assertTrue(ThinkingChoices.choices(null).all { it.enabled })
    }

    @Test
    fun `commands are found by id, label or detail and a pick becomes a slash command`() {
        val all = listOf(CommandHint("compact", "Compact", "Shrink the chat", false), CommandHint("pdf", "PDF skill", null, true))
        assertEquals(listOf("compact"), CommandFilter.filter(all, " SHRINK ").map { it.id })
        assertEquals(listOf("pdf"), CommandFilter.filter(all, "pdf").map { it.id })
        assertEquals(2, CommandFilter.filter(all, "").size)
        assertEquals("/compact ", CommandFilter.insertion(all[0]))
    }

    @Test
    fun `queue rows carry the computer's own steering rules`() {
        val rows = QueueRow.of(
            listOf(
                ComposerQueueItem(id = "a", text = "one"),
                ComposerQueueItem(id = "b", text = "two", steerable = false, steerBlockedReason = "after the run"),
                ComposerQueueItem(id = null, text = "legacy"),
                ComposerQueueItem(id = "d", text = "four", steer = true),
            ),
            pendingSteer = setOf("a"),
        )
        assertEquals(listOf("a", "b", "legacy-2", "d"), rows.map { it.key })
        assertEquals(listOf(false, false, false, false), rows.map { it.canSteer })
        assertEquals("after the run", rows[1].blockedCaption)
        assertTrue(rows[0].steering)
        assertTrue(rows[3].steering)
        assertFalse(rows[2].canEdit)
        assertTrue(rows[1].canEdit)
    }

    @Test
    fun `a draft record survives being written and read, and an empty one is nothing`() {
        val record = DraftRecord(
            text = "half a thought",
            createdSessionId = "s-9",
            chips = listOf(AttachmentChip("c1", "a.png", kind = "image", bytes = 12, limited = true, limitation = "too big")),
            files = listOf(StoredFile("f1", "b.txt", "/x/b", 5, uploadedId = "up-1")),
        )
        assertEquals(record, DraftRecord.decode(record.encode()))
        assertTrue(DraftRecord().isEmpty)
        assertTrue(DraftRecord.decode("not json").isEmpty)
        assertTrue(DraftRecord.decode(null).isEmpty)
    }

    @Test
    fun `an attach reply that is not a clear success is a rejection with the computer's words`() {
        val ok = kotlinx.serialization.json.Json.parseToJsonElement("""{"success":true,"attachment":{"id":"a1","label":"x.pdf","kind":"document"}}""")
        assertEquals("a1", (AttachOutcome.of(ok, "x.pdf") as AttachOutcome.Attached).chip.id)
        val no = kotlinx.serialization.json.Json.parseToJsonElement("""{"success":false,"reason":"unsupported"}""")
        assertEquals("unsupported", (AttachOutcome.of(no, "x") as AttachOutcome.Rejected).reason)
        assertTrue(AttachOutcome.of(null, "x") is AttachOutcome.Rejected)
        assertNotNull(AttachmentChip.of(kotlinx.serialization.json.Json.parseToJsonElement("""{"id":"z"}""") as kotlinx.serialization.json.JsonObject))
    }
}
