package app.mokun.kit.agents

/**
 * The computer's language-free problem codes of an automation (preflight facts and skip causes). The phone
 * words a code itself and never shows a subject, which can be a path or a command.
 */
public object AgentProblemCodes {
    public val known: Set<String> = setOf(
        "needs_trust", "model_no_endpoint", "model_unreachable", "mcp_not_connected", "mcp_disconnected",
        "script_not_granted", "folder_missing", "folder_unreadable", "agent_busy", "missed", "queue_removed",
    )

    /** What a runtime message is made of. */
    public sealed interface Reading {
        /** Known codes in order, from a `code:subject; code` list. */
        public data class Codes(val codes: List<String>) : Reading

        /** One machine code this build has no sentence for. */
        public data class Unknown(val code: String) : Reading

        /** Text a person wrote or a tool reported; shown as it is. */
        public data class Plain(val text: String) : Reading
    }

    /** Machine codes (`code:subject; code`) become [Reading.Codes]; a lone snake_case word is [Reading.Unknown]; other text stays. */
    public fun read(text: String): Reading {
        val codes = text.split(';').mapNotNull { part -> part.substringBefore(':').trim().takeIf { it in known } }
        if (codes.isNotEmpty()) return Reading.Codes(codes)
        val trimmed = text.trim()
        val looksLikeCode = '_' in trimmed && ' ' !in trimmed && trimmed.all { it.isLowerCase() || it.isDigit() || it == '_' }
        return if (looksLikeCode) Reading.Unknown(trimmed) else Reading.Plain(text)
    }

    /** A skip record that stands for several identical skips; one skip says nothing extra. */
    public fun skipCount(count: Int?): Int? = count?.takeIf { it > 1 }
}
