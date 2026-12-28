package app.mokun.companion.chat.asks

import app.mokun.companion.chat.rail.DiffKind
import app.mokun.companion.chat.rail.DiffLines
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

internal const val PANTRY_DIFF = "--- notes/pantry.txt\n+++ notes/pantry.txt\n@@ -1,3 +1,4 @@\n rice\n-peas\n+leeks\n+oats\n salt"

internal const val SHOPPING_DIFF = "--- /dev/null\n+++ notes/shopping.txt\n@@ -0,0 +1,2 @@\n+bread\n+apples"

class AsksDiffTest {
    private fun ask(diff: String?) = requireNotNull(PermissionAsk.of(permission(command = "workspace_edit: notes/pantry.txt", diff = diff)))

    @Test
    fun `without a diff the card keeps its preview`() {
        listOf(null, "", "  \n").forEach { diff ->
            val ask = ask(diff)
            assertNull(ask.card?.diff)
            assertTrue(ask.diffFiles.isEmpty())
            assertTrue(ask.showsPreview)
            assertEquals(listOf("workspace_edit: notes/pantry.txt"), ask.previewLines)
        }
    }

    @Test
    fun `a diff is read with its path and counts and replaces the preview`() {
        val ask = ask(PANTRY_DIFF)
        val file = ask.diffFiles.single()
        assertEquals("notes/pantry.txt", file.path)
        assertEquals(2 to 1, file.additions to file.deletions)
        assertFalse(ask.showsPreview)
    }

    @Test
    fun `several files come one after the other, a new one under its own name`() {
        val files = ask("$PANTRY_DIFF\n\n$SHOPPING_DIFF").diffFiles
        assertEquals(listOf("notes/pantry.txt", "notes/shopping.txt"), files.map { it.path })
        assertEquals(listOf(2 to 1, 2 to 0), files.map { it.additions to it.deletions })
    }

    @Test
    fun `a changed line that starts with header signs is still shown and counted`() {
        val diff = "--- db/seed.sql\n+++ db/seed.sql\n@@ -1,2 +1,2 @@\n--- old remark\n+++ counter\n done"
        val file = ask(diff).diffFiles.single()
        assertEquals(1 to 1, file.additions to file.deletions)
        assertEquals(listOf(DiffKind.Hunk, DiffKind.Removed, DiffKind.Added, DiffKind.Context), DiffLines.of(file.diff).map { it.kind })
        assertEquals("-- old remark", DiffLines.of(file.diff)[1].text)
    }

    @Test
    fun `a capped diff is known as one, so no short count is shown for it`() {
        val files = ask("$PANTRY_DIFF\n…[diff truncated at 200 lines]\n\n$SHOPPING_DIFF").diffFiles
        assertEquals(listOf(true, false), files.map { it.isCut })
        assertEquals("…[diff truncated at 200 lines]", DiffLines.of(files[0].diff).last().text)
    }

    @Test
    fun `a diff that names no file stands beside the preview, which says where`() {
        val ask = ask("@@ -1 +1 @@\n-peas\n+leeks")
        assertNull(ask.diffFiles.single().path)
        assertTrue(ask.showsPreview)
    }
}
