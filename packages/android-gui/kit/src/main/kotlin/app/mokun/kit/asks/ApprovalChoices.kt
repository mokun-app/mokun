package app.mokun.kit.asks

/** How an approval card reads and which buttons it offers, derived from the parked ask alone. */
public data class ApprovalChoices(
    val kind: Kind,
    val canAllow: Boolean,
    /** Safety-flagged: Deny is the emphasised button, Allow the destructive-role one. */
    val denyIsDefault: Boolean,
    /** The scope ids the runtime offered, in its order; none for a flagged call, a refusal or a dry run. */
    val remember: List<String>,
) {
    public enum class Kind {
        COMMAND,

        /** A dry run's question about one MCP tool: allow runs it for real, deny skips it. */
        DRY_RUN,

        /** The runtime refuses to run it (a secret write): there is no Allow at all. */
        REFUSED,
    }

    /** The one scope "Always" grants on the first tap; several open a menu of them. */
    val directRemember: String? get() = remember.singleOrNull()

    public companion object {
        public fun make(safetyLevel: String?, isDryRun: Boolean, safetyWarning: String?, alwaysOptionIds: List<String>): ApprovalChoices {
            val kind = when {
                safetyLevel == "secret_write" -> Kind.REFUSED
                isDryRun -> Kind.DRY_RUN
                else -> Kind.COMMAND
            }
            return ApprovalChoices(kind, kind != Kind.REFUSED, !safetyWarning.isNullOrEmpty(), alwaysOptionIds)
        }
    }
}
