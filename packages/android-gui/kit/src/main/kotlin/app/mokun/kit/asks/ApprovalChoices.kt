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
        /**
         * The runtime's [canAllow], [refused] and [flagged] (`PermissionAskFlags`) decide; [safetyLevel] and
         * [safetyWarning] stand in for a computer that sends none.
         */
        public fun make(
            safetyLevel: String?,
            isDryRun: Boolean,
            safetyWarning: String?,
            alwaysOptionIds: List<String>,
            canAllow: Boolean? = null,
            refused: Boolean? = null,
            flagged: Boolean? = null,
        ): ApprovalChoices {
            val kind = when {
                refused ?: (safetyLevel == "secret_write") -> Kind.REFUSED
                isDryRun -> Kind.DRY_RUN
                else -> Kind.COMMAND
            }
            return ApprovalChoices(kind, canAllow ?: (kind != Kind.REFUSED), flagged ?: !safetyWarning.isNullOrEmpty(), alwaysOptionIds)
        }
    }
}
