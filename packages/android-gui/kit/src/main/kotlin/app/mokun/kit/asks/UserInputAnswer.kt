package app.mokun.kit.asks

public data class UserInputChoice(val id: String, val label: String)

/** What a client sends for one step (`resolveUserInput` params); the runtime re-checks the ids. */
public data class UserInputSubmission(
    /** Readable answer: the picked labels, then the typed text. */
    val answer: String,
    val optionId: String? = null,
    /** Multi-select choice, in option order. */
    val optionIds: List<String>? = null,
    /** Text typed next to ticked options. */
    val customText: String? = null,
)

/** The answer a walked step already holds, shown as chosen when the person comes back to it. */
public data class UserInputAnswered(
    val answer: String,
    val optionId: String? = null,
    val optionIds: List<String>? = null,
    val customText: String? = null,
) {
    /** The picked options and the typed text to put back: an answer without picked options was typed. */
    public fun restored(): Pair<Set<String>, String> {
        val picked = (optionIds ?: optionId?.let { listOf(it) } ?: emptyList()).toSet()
        return picked to (if (picked.isEmpty()) answer else customText ?: "")
    }
}

/** Pure answer composition for the blocking user-input prompt. */
public object UserInputAnswerComposer {
    /** A tap on one option of a pick-one step answers at once. */
    public fun single(option: UserInputChoice): UserInputSubmission = UserInputSubmission(option.label, optionId = option.id)

    /** The own answer typed instead of an option; null while the field is blank. */
    public fun typed(text: String): UserInputSubmission? = text.trim().takeIf { it.isNotEmpty() }?.let { UserInputSubmission(it) }

    /** The ticked options plus the typed text; null while there is nothing to send. */
    public fun multi(options: List<UserInputChoice>, selected: Set<String>, text: String): UserInputSubmission? {
        val picked = options.filter { it.id in selected }
        if (picked.isEmpty()) return typed(text)
        val custom = text.trim()
        val labels = picked.joinToString(", ") { it.label }
        return UserInputSubmission(
            answer = if (custom.isEmpty()) labels else "$labels; $custom",
            optionIds = picked.map { it.id },
            customText = custom.ifEmpty { null },
        )
    }

    /** The answer a walked step sends: the chosen option of a pick-one step, else what multi or typed composes. */
    public fun stepAnswer(
        options: List<UserInputChoice>,
        selected: Set<String>,
        text: String,
        multiSelect: Boolean,
    ): UserInputSubmission? {
        if (multiSelect) return multi(options, selected, text)
        return options.firstOrNull { it.id in selected }?.let(::single) ?: typed(text)
    }

    public fun toggled(selected: Set<String>, id: String): Set<String> = if (id in selected) selected - id else selected + id
}
