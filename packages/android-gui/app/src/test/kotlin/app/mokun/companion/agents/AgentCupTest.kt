package app.mokun.companion.agents

import app.mokun.companion.R
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentCupTest {
    private val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "contracts").isDirectory }

    @Test
    fun `every drink of the shared set has its own cup`() {
        val drinks = File(root, "design/sub-agent-icons").listFiles { file -> file.extension == "svg" }.orEmpty().map { it.nameWithoutExtension }
        assertTrue("the shared set was not read", drinks.size > 1)
        assertEquals(drinks.size, drinks.map(::agentCupDrawable).toSet().size)
    }

    @Test
    fun `an unknown or missing drink is an espresso`() {
        assertEquals(R.drawable.sub_agent_espresso, agentCupDrawable(null))
        assertEquals(R.drawable.sub_agent_espresso, agentCupDrawable("tea"))
        assertEquals(R.drawable.sub_agent_latte, agentCupDrawable(" Latte "))
    }
}
