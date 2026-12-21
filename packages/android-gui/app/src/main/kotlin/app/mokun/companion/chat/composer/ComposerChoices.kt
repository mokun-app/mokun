package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.ModelChoice
import app.mokun.client.wire.ThinkingCapabilities
import app.mokun.kit.run.ThinkingLevelCatalog
import app.mokun.kit.run.ThinkingLevelClamp

/** Which glyph a thinking level wears. */
internal enum class ThinkingGlyph { Quick, Deep, On, Other }

/** One thinking level the picker offers; [label] is null for the three words of a model that names no levels (the screen words them). */
@Immutable
internal data class ThinkingChoice(val id: String, val label: String?, val glyph: ThinkingGlyph, val enabled: Boolean)

/** The thinking levels of the active model, as the runtime broadcasts them. */
internal object ThinkingChoices {
    private val fallbackIds = listOf("auto", "fast", "deep")

    fun choices(caps: ThinkingCapabilities?): List<ThinkingChoice> {
        val levels = caps?.levels.orEmpty()
        if (levels.isNotEmpty()) return levels.map { ThinkingChoice(it.id, displayLabel(it.label.ifEmpty { it.id }), glyph(it.id), true) }
        // A model that names no levels has no control to offer.
        return fallbackIds.map { ThinkingChoice(it, null, glyph(it), enabled = caps == null) }
    }

    /**
     * The level the picker marks: the runtime's resolved level; without it, the stored setting mapped
     * onto the model's own levels.
     */
    fun effective(stored: String, caps: ThinkingCapabilities?, effective: String?): String {
        if (!effective.isNullOrEmpty()) return effective
        if (caps == null) return stored
        val catalog = ThinkingLevelCatalog(caps.isControllable, caps.levels.map { it.id }, caps.defaultLevelId.orEmpty())
        return ThinkingLevelClamp.clamp(stored, catalog)
    }

    /** The row's value: the marked level's label, else its id as a word; null when the screen words it. */
    fun currentLabel(stored: String, caps: ThinkingCapabilities?, effective: String?): String? {
        val shown = effective(stored, caps, effective)
        val choice = choices(caps).firstOrNull { it.id == shown }
        return if (choice != null) choice.label else displayLabel(shown)
    }

    /** A level id or label as a word: first letter up, scripts without case untouched. */
    fun displayLabel(raw: String): String = raw.take(1).uppercase() + raw.drop(1)

    fun glyph(id: String): ThinkingGlyph = when (id) {
        "fast", "off", "none" -> ThinkingGlyph.Quick
        "deep", "high", "xhigh", "max" -> ThinkingGlyph.Deep
        "on" -> ThinkingGlyph.On
        else -> ThinkingGlyph.Other
    }
}

/** Why a model of the computer's providers is paused. */
internal enum class ModelPause { NeedsKey, SignInExpired }

@Immutable
internal data class ModelRow(val id: String, val provider: String, val model: String, val active: Boolean, val pause: ModelPause?)

/** One provider's models in the picker; an empty provider is the flat list of an older host. */
@Immutable
internal data class ModelGroup(val provider: String, val label: String, val rows: List<ModelRow>)

internal object ModelChoices {
    private const val SEPARATOR = '\u001F'

    /** Providers by first appearance, models in the order sent (the runtime sorts them like the Mac picker). */
    fun groups(choices: List<ModelChoice>?, available: List<String>, activeProvider: String?, activeModel: String?): List<ModelGroup> {
        if (choices == null) {
            if (available.isEmpty()) return emptyList()
            return listOf(ModelGroup("", "", available.map { row("", it, activeProvider, activeModel, null) }))
        }
        val order = ArrayList<String>()
        val labels = HashMap<String, String>()
        val rows = HashMap<String, MutableList<ModelRow>>()
        for (choice in choices) {
            if (choice.provider !in rows) {
                order += choice.provider
                labels[choice.provider] = choice.providerLabel
            }
            val pause = choice.paused?.let { if (it == "signInExpired") ModelPause.SignInExpired else ModelPause.NeedsKey }
            rows.getOrPut(choice.provider) { ArrayList() } += row(choice.provider, choice.model, activeProvider, activeModel, pause)
        }
        return order.map { ModelGroup(it, labels[it]?.ifEmpty { null } ?: it, rows.getValue(it)) }
    }

    /** The model is the chat's own when it matches and, in a provider-aware list, so does the provider. */
    fun isActive(provider: String, model: String, activeProvider: String?, activeModel: String?): Boolean =
        model == activeModel && (provider.isEmpty() || provider == activeProvider)

    fun rowId(provider: String, model: String): String = "$provider$SEPARATOR$model"

    fun parse(id: String): Pair<String, String> {
        val cut = id.indexOf(SEPARATOR)
        return if (cut < 0) "" to id else id.substring(0, cut) to id.substring(cut + 1)
    }

    private fun row(provider: String, model: String, activeProvider: String?, activeModel: String?, pause: ModelPause?) =
        ModelRow(rowId(provider, model), provider, model, isActive(provider, model, activeProvider, activeModel), pause)
}

/** The commands and skills, filtered by what was typed. */
internal object CommandFilter {
    fun filter(commands: List<CommandHint>, query: String): List<CommandHint> {
        val needle = query.trim().lowercase()
        if (needle.isEmpty()) return commands
        return commands.filter {
            it.id.lowercase().contains(needle) || it.label.orEmpty().lowercase().contains(needle) || it.detail.orEmpty().lowercase().contains(needle)
        }
    }

    /** What the field gets when a command is picked. */
    fun insertion(command: CommandHint): String = "/${command.id} "
}

/** Full auto lets the agent run commands and edit files without asking: the first switch to it asks once per computer. */
internal object FullAutoConsent {
    fun needsConfirmation(picking: ApprovalMode, current: ApprovalMode?, acknowledged: Boolean): Boolean =
        picking == ApprovalMode.FullAuto && current != ApprovalMode.FullAuto && !acknowledged
}
