package app.mokun.kit.asks

/** Kinds of a `pendingUserInput` step; a missing or unknown kind is inferred from the options. */
public enum class UserInputStepKind(public val wire: String) {
    CHOICE("choice"),
    TEXT("text"),
    TREE_SELECT("treeSelect"),
    FILE_SELECT("fileSelect"),
    FORM("form"),
}

/** What the forward button of a walked questionnaire does. */
public enum class UserInputMove { NEXT, SUBMIT }

/** Position in a walked questionnaire, 1-based. */
public data class UserInputProgress(val current: Int, val total: Int)

/**
 * Which controls a blocking question shows. Choice and text are native; the other kinds fall back to a
 * typed answer the runtime parses, with a hint named by [fallbackHint].
 */
public data class UserInputStepPresentation(
    val kind: UserInputStepKind,
    val hasOptions: Boolean,
    val allowFreeform: Boolean,
    /** Options are ticked, not clicked once: a choice step the model marked multi-select. */
    val isMultiSelect: Boolean,
    val stepIndex: Int?,
    val stepCount: Int?,
) {
    val usesNativeKindUI: Boolean get() = kind == UserInputStepKind.CHOICE || kind == UserInputStepKind.TEXT
    val showsOptions: Boolean get() = usesNativeKindUI && hasOptions
    val showsFreeformField: Boolean get() = allowFreeform || !usesNativeKindUI || kind == UserInputStepKind.TEXT

    /** The row under the options: the own-answer field and/or the send button of a multi-select step. */
    val showsAnswerRow: Boolean get() = showsFreeformField || (showsOptions && isMultiSelect)

    /** Several steps: the person walks them back and forth and sends them at the end. */
    val walksSteps: Boolean get() = (stepCount ?: 0) > 1
    val isFirstStep: Boolean get() = (stepIndex ?: 0) == 0
    val isLastStep: Boolean get() = stepCount?.let { (stepIndex ?: 0) >= it - 1 } ?: true
    val forwardMove: UserInputMove get() = if (isLastStep) UserInputMove.SUBMIT else UserInputMove.NEXT

    /** "2 of 3" as numbers; null for a single question. */
    val progress: UserInputProgress?
        get() = if (walksSteps) UserInputProgress((stepIndex ?: 0) + 1, stepCount ?: 0) else null

    /** The kind that has no native picker yet, so the client words its typed-answer hint. */
    val fallbackHint: UserInputStepKind? get() = kind.takeUnless { usesNativeKindUI }

    public companion object {
        public fun of(
            kind: String?,
            hasOptions: Boolean,
            allowFreeform: Boolean,
            multiSelect: Boolean = false,
            stepIndex: Int? = null,
            stepCount: Int? = null,
        ): UserInputStepPresentation {
            val parsed = UserInputStepKind.entries.firstOrNull { it.wire == kind }
                ?: if (hasOptions) UserInputStepKind.CHOICE else UserInputStepKind.TEXT
            return UserInputStepPresentation(
                kind = parsed,
                hasOptions = hasOptions,
                allowFreeform = allowFreeform,
                isMultiSelect = multiSelect && hasOptions && parsed == UserInputStepKind.CHOICE,
                stepIndex = stepIndex,
                stepCount = stepCount,
            )
        }
    }
}
