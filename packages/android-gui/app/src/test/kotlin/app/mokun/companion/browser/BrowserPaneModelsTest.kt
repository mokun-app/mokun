package app.mokun.companion.browser

import app.mokun.kit.browser.Rc
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BrowserPaneModelsTest {
    private fun state(json: String): BrowserPaneState = BrowserPaneState.of(Json.parseToJsonElement(json) as JsonObject)!!

    @Test
    fun `tabs carry title, address and the active and crashed marks, and a tab without an id is dropped`() {
        val s = state("""{"tabs":[{"id":"a","title":"One","url":"https://one.test/","active":false,"favicon":"data:image/png;base64,AAAA"},
            {"id":"b","title":"Two","url":"https://two.test/","active":true,"crashed":true},{"title":"No id"}]}""")
        assertEquals(listOf("a", "b"), s.tabs.map { it.id })
        assertEquals("b", s.activeTabId)
        assertTrue(s.activeTabCrashed)
        assertEquals("data:image/png;base64,AAAA", s.tabs[0].favicon)
        assertNull(s.tabs[1].favicon)
    }

    @Test
    fun `a failed address carries the dev task behind it`() {
        val s = state("""{"loadError":{"url":"http://localhost:5173/","message":"net::ERR_CONNECTION_REFUSED",
            "task":{"taskId":"t9","command":"npm run dev","status":"exited","exitCode":1,"log":["a","b"]}}}""")
        val error = s.loadError!!
        assertEquals("net::ERR_CONNECTION_REFUSED", error.message)
        assertEquals(BrowserDevTask("t9", "npm run dev", running = false, exitCode = 1, signal = null, log = listOf("a", "b")), error.task)
        assertEquals(true, state("""{"loadError":{"url":"x","message":"m","task":{"taskId":"t","command":"c","status":"running"}}}""").loadError!!.task!!.running)
        assertNull(state("""{"loadError":{"url":"x","message":"m","task":{"taskId":"t"}}}""").loadError!!.task, "a task without a command reads as absent")
    }

    @Test
    fun `a certificate keeps what the page needs and an unknown kind reads as other`() {
        val c = state("""{"certificate":{"host":"printer.test:8443","kind":"hostname","code":"ERR_CERT_COMMON_NAME_INVALID","canProceed":true}}""").certificate!!
        assertEquals(BrowserCertificate("printer.test:8443", BrowserCertificate.Kind.Hostname, "ERR_CERT_COMMON_NAME_INVALID", true), c)
        val odd = state("""{"certificate":{"host":"h","kind":"surprise"}}""").certificate!!
        assertEquals(BrowserCertificate.Kind.Other, odd.kind)
        assertFalse(odd.canProceed, "nothing says it may be accepted")
        assertNull(state("""{"certificate":{"kind":"expired"}}""").certificate)
    }

    @Test
    fun `an agent intent has its regions, step and age, and a reshaped one reads as absent`() {
        val i = state("""{"agentIntent":{"seq":12,"verb":"drag","rect":{"x":10,"y":20,"width":30,"height":40},"to":{"x":100,"y":120,"width":8,"height":8},
            "step":{"index":2,"total":5},"ageMs":300,"tabId":"b"}}""").agentIntent!!
        assertEquals(AgentIntent(12, AgentIntent.Verb.Drag, Rc(10.0, 20.0, 30.0, 40.0), Rc(100.0, 120.0, 8.0, 8.0), 2, 5, 300.0, "b"), i)
        assertEquals(AgentIntent.Verb.Hover, state("""{"agentIntent":{"seq":1,"verb":"wiggle","rect":{"x":0,"y":0,"width":1,"height":1}}}""").agentIntent!!.verb)
        assertNull(state("""{"agentIntent":{"seq":1,"verb":"click","rect":{"x":0}}}""").agentIntent)
        assertNull(state("""{"agentIntent":{"verb":"click","rect":{"x":0,"y":0,"width":1,"height":1}}}""").agentIntent)
    }

    @Test
    fun `the four kinds of prompt`() {
        fun prompt(body: String) = state("""{"prompt":{"id":"p1","site":"example.test",$body}}""").prompt!!.kind
        assertEquals(BrowserPrompt.Kind.Dialog("prompt", "Name?", "Ada"), prompt(""""kind":"dialog","dialog":"prompt","message":"Name?","defaultValue":"Ada""""))
        assertEquals(BrowserPrompt.Kind.Dialog("alert", "", ""), prompt(""""kind":"dialog""""), "a bare dialog is an alert")
        assertEquals(
            BrowserPrompt.Kind.Select(listOf(BrowserPrompt.Option("A", false), BrowserPrompt.Option("B", true)), 1),
            prompt(""""kind":"select","options":[{"label":"A"},{"label":"B","disabled":true}],"selected":1"""),
        )
        assertEquals(BrowserPrompt.Kind.Auth("Staging"), prompt(""""kind":"auth","realm":"Staging""""))
        assertEquals(BrowserPrompt.Kind.ComputerOnly(file = true), prompt(""""kind":"file""""))
        assertEquals(BrowserPrompt.Kind.ComputerOnly(file = false), prompt(""""kind":"passkey""""))
        assertNull(state("""{"prompt":{"kind":"dialog"}}""").prompt, "no id, no prompt")
    }

    @Test
    fun `what the agent did last, the log revision and who drives`() {
        val s = state("""{"lastAction":{"actor":"agent","label":"Clicked Buy"},"agentActing":true,"logRevision":4,"userDriving":true}""")
        assertEquals(BrowserLastAction("agent", "Clicked Buy"), s.lastAction)
        assertTrue(s.agentActing)
        assertEquals(4, s.logRevision)
        assertTrue(s.userDriving)
        assertNull(state("""{"lastAction":{"actor":"agent"}}""").lastAction)
    }
}
