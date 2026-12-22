package app.mokun.kit.agents

import app.mokun.kit.agents.AgentProblemCodes.Reading
import kotlin.test.Test
import kotlin.test.assertEquals

class AgentProblemCodesTest {
    @Test
    fun aLedgerListBecomesItsKnownCodesInOrder() {
        assertEquals(
            Reading.Codes(listOf("needs_trust", "model_unreachable")),
            AgentProblemCodes.read("needs_trust:/work/atlas/.mokun/agents/digest.md; model_unreachable:local; strange_code:x"),
        )
    }

    @Test
    fun aBareKnownCodeIsACode() {
        assertEquals(Reading.Codes(listOf("agent_busy")), AgentProblemCodes.read("agent_busy"))
    }

    @Test
    fun aSnakeCaseWordWeDoNotKnowIsNotShownAsText() {
        assertEquals(Reading.Unknown("lane_busy"), AgentProblemCodes.read("  lane_busy "))
    }

    @Test
    fun sentencesAndSingleWordsStayAsWritten() {
        assertEquals(Reading.Plain("The tool failed: no space left"), AgentProblemCodes.read("The tool failed: no space left"))
        assertEquals(Reading.Plain("timeout"), AgentProblemCodes.read("timeout"))
        assertEquals(Reading.Plain("Not_a_code"), AgentProblemCodes.read("Not_a_code"))
    }

    @Test
    fun onlyARepeatedSkipIsCounted() {
        assertEquals(null, AgentProblemCodes.skipCount(null))
        assertEquals(null, AgentProblemCodes.skipCount(1))
        assertEquals(4, AgentProblemCodes.skipCount(4))
    }
}
