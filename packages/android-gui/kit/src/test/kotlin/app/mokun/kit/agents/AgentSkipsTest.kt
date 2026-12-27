package app.mokun.kit.agents

import kotlin.test.Test
import kotlin.test.assertEquals

class AgentSkipsTest {
    @Test
    fun onlyARepeatedSkipIsCounted() {
        assertEquals(null, AgentSkips.repeated(null))
        assertEquals(null, AgentSkips.repeated(1))
        assertEquals(4, AgentSkips.repeated(4))
    }
}
