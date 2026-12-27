package app.mokun.kit.policy

import app.mokun.kit.markdown.CitationMarkers
import kotlin.test.Test
import kotlin.test.assertEquals

class PhoneLinkTest {
    private fun opens(url: String, number: Boolean = false) = AppOpenRoute.opensOnPhone(url, number)

    @Test
    fun webAndContactLinksOpenWhateverTheirWords() {
        for (url in listOf("https://example.com/a", "HTTP://example.com", "mailto:sam@example.com", "tel:+100")) {
            assertEquals(true, opens(url), url)
            assertEquals(true, opens(url, number = true), url)
        }
    }

    @Test
    fun aFileOpensInThePreviewButNotAsASourceNumber() {
        for (url in listOf("file:///work/atlas/notes.md", "notes/plan.md", "my plan.md")) {
            assertEquals(true, opens(url), url)
            assertEquals(false, opens(url, number = true), url)
        }
    }

    @Test
    fun otherSchemesAndBareAnchorsNeverOpen() {
        for (url in listOf("mokun://agent/x", "custom:thing", "#section", "?q=1")) assertEquals(false, opens(url), url)
    }

    @Test
    fun linkingLeavesAnAnswerThatArrivedLinkedAlone() {
        val linked = "Beds face south [1](<https://example.com/a>) and drain well [2](file:///work/atlas/soil.pdf)."
        assertEquals(linked, CitationMarkers.linked(linked, listOf("https://example.com/a", "file:///work/atlas/soil.pdf")))
    }
}
