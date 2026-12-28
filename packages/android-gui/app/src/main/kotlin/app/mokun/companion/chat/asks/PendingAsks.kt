package app.mokun.companion.chat.asks

import androidx.compose.runtime.Immutable
import app.mokun.companion.chat.rail.FileDiff
import app.mokun.companion.chat.composer.flag
import app.mokun.companion.chat.composer.int
import app.mokun.companion.chat.composer.obj
import app.mokun.companion.chat.composer.objects
import app.mokun.companion.chat.composer.text
import app.mokun.companion.chat.composer.texts
import app.mokun.kit.asks.UserInputAnswered
import app.mokun.kit.asks.UserInputChoice
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** How a remembered answer is saved; the phone calls the channel of its kind. */
internal enum class RememberKind { Path, Rule, Prefix, McpTool, Mode, Other }

/** One scope an approval may be remembered for. */
@Immutable
internal data class RememberOption(
    val id: String,
    val kind: RememberKind,
    val label: String,
    val help: String,
    /** The folder label, the settings rule, the approval mode, or the first name of [values]. */
    val value: String,
    val values: List<String>,
    /** How far a remembered command reaches (`project`, `global`); null from an older computer. */
    val scope: String? = null,
) {
    val names: List<String> get() = values.ifEmpty { listOf(value) }
}

/** One argument of the call, worded by the runtime. */
@Immutable
internal data class PermissionField(val label: String, val value: String, val hint: String?, val block: Boolean, val depth: Int) {
    val isGroup: Boolean get() = value.isEmpty()
}

/** The card's text as the runtime builds it. */
@Immutable
internal data class PermissionCard(
    val title: String,
    val subtitle: String,
    val preview: String?,
    val fields: List<PermissionField>,
    val sentence: String?,
    val alwaysLabel: String,
    val options: List<RememberOption>,
    /** The runtime's verdict on the ask; all null from an older computer. */
    val canAllow: Boolean? = null,
    val refused: Boolean? = null,
    val flagged: Boolean? = null,
    /** The unified diff of a file edit, possibly of several files; null for every other ask and from an older computer. */
    val diff: String? = null,
)

/** What the card says the ask is: a command to run, a dry run's question, or a call the phone does not know. */
internal enum class AskKind { Command, DryRun, Refused, Unknown }

/**
 * The runtime's parked approval, as the phone reads it. Every field is read leniently, so a reshaped one
 * never takes the card down; what cannot be told safely makes the ask [AskKind.Unknown], which is shown as
 * such and never allowed.
 */
@Immutable
internal data class PermissionAsk(
    val toolCallId: String?,
    val toolName: String,
    val reason: String?,
    val safetyWarning: String?,
    val safetyLevel: String?,
    val purpose: String?,
    val requestedBy: String?,
    val isDryRun: Boolean,
    val card: PermissionCard?,
    val kind: AskKind,
) {
    /** Only a known kind with a call id to answer may be allowed, and never against the runtime's flag. */
    val canAllow: Boolean get() = (kind == AskKind.Command || kind == AskKind.DryRun) && card?.canAllow != false

    val isFlagged: Boolean get() = card?.flagged ?: !safetyWarning.isNullOrEmpty()

    /** The text the person reads before the button: the preview, else the reason. */
    val previewLines: List<String> get() = listOfNotNull(card?.preview?.takeIf { it.isNotEmpty() } ?: reason?.takeIf { it.isNotEmpty() })

    /** The change the card shows as a diff, file by file; empty when there is none. */
    val diffFiles: List<FileDiff> get() = card?.diff?.let(FileDiff::split).orEmpty()

    /** A diff that names all its files says what the preview says, so it stands in its place. */
    val showsPreview: Boolean get() = diffFiles.let { files -> files.isEmpty() || files.any { it.path == null } }

    companion object {
        private val knownLevels = setOf("destructive", "secret_exposure", "secret_write")

        fun of(raw: JsonObject?): PermissionAsk? {
            raw ?: return null
            val level = raw.text("safetyLevel")
            val callId = raw.text("toolCallId")
            val dry = raw.obj("dryRun") != null
            val card = raw.obj("presentation")?.let(::cardOf)
            // The raw level decides only for a computer that sends no flags.
            val unflagged = card?.canAllow == null
            val kind = when {
                callId.isNullOrEmpty() -> AskKind.Unknown
                card?.refused ?: (level == "secret_write") -> AskKind.Refused
                unflagged && !level.isNullOrEmpty() && level !in knownLevels -> AskKind.Unknown
                dry -> AskKind.DryRun
                else -> AskKind.Command
            }
            return PermissionAsk(
                toolCallId = callId,
                toolName = raw.text("toolName").orEmpty(),
                reason = raw.text("reason"),
                safetyWarning = raw.text("safetyWarning"),
                safetyLevel = level,
                purpose = raw.text("purpose")?.trim()?.takeIf { it.isNotEmpty() },
                requestedBy = raw.obj("requestedBy")?.text("name"),
                isDryRun = dry,
                card = card,
                kind = kind,
            )
        }

        private fun cardOf(card: JsonObject): PermissionCard = PermissionCard(
            title = card.text("title").orEmpty(),
            subtitle = card.text("subtitle").orEmpty(),
            preview = card.text("preview"),
            fields = card.objects("fields").map(::fieldOf),
            sentence = card.text("sentence")?.takeIf { it.isNotEmpty() },
            alwaysLabel = card.text("alwaysLabel").orEmpty(),
            options = card.objects("alwaysOptions").mapNotNull(::optionOf),
            canAllow = card.flag("canAllow"),
            refused = card.flag("refused"),
            flagged = card.flag("flagged"),
            diff = card.text("diff")?.takeIf { it.isNotBlank() },
        )

        private fun fieldOf(row: JsonObject) = PermissionField(
            label = row.text("label").orEmpty(),
            value = row.text("value").orEmpty(),
            hint = row.text("hint")?.takeIf { it.isNotEmpty() },
            block = row.flag("block") == true,
            depth = (row.int("depth") ?: 0).coerceIn(0, MAX_DEPTH),
        )

        private fun optionOf(row: JsonObject): RememberOption? {
            val id = row.text("id") ?: return null
            val kind = when (row.text("kind")) {
                "path" -> RememberKind.Path
                "rule" -> RememberKind.Rule
                "prefix" -> RememberKind.Prefix
                "mcpTool" -> RememberKind.McpTool
                "mode" -> RememberKind.Mode
                else -> RememberKind.Other
            }
            return RememberOption(id, kind, row.text("label").orEmpty(), row.text("help").orEmpty(), row.text("value").orEmpty(), row.texts("values"), row.text("scope"))
        }

        /** Nesting beyond this reads as the deepest level; a reshaped payload cannot push text off screen. @provenance cap */
        private const val MAX_DEPTH = 6
    }
}

@Immutable
internal data class UserInputOption(val id: String, val label: String, val description: String?)

/** The step of the questionnaire on screen. */
@Immutable
internal data class PendingInput(
    val id: String?,
    val kind: String?,
    val question: String?,
    val reason: String?,
    val options: List<UserInputOption>,
    val allowFreeform: Boolean,
    val multiSelect: Boolean,
    val placeholder: String?,
    val stepIndex: Int?,
    val stepCount: Int?,
    val answered: UserInputAnswered?,
) {
    val choices: List<UserInputChoice> get() = options.map { UserInputChoice(it.id, it.label) }

    companion object {
        fun of(raw: JsonObject?): PendingInput? {
            raw ?: return null
            return PendingInput(
                id = raw.text("id"),
                kind = raw.text("kind"),
                question = raw.text("question"),
                reason = raw.text("reason"),
                options = raw.objects("options").mapNotNull { row -> row.text("id")?.let { UserInputOption(it, row.text("label") ?: it, row.text("description")) } },
                allowFreeform = raw.flag("allowFreeform") == true,
                multiSelect = raw.flag("multiSelect") == true,
                placeholder = raw.text("placeholder"),
                stepIndex = raw.int("stepIndex"),
                stepCount = raw.int("stepCount"),
                answered = raw.obj("answered")?.let(::answeredOf),
            )
        }

        private fun answeredOf(row: JsonObject): UserInputAnswered? {
            val answer = row.text("answer") ?: return null
            val ids = (row["optionIds"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
            return UserInputAnswered(answer, row.text("optionId"), ids, row.text("customText"))
        }

        /** The same ask still on screen after an answer went out: the runtime did not take it. */
        fun didNotGoThrough(before: PendingInput, after: PendingInput?): Boolean =
            after != null && after.id == before.id && after.stepIndex == before.stepIndex && after.question == before.question
    }
}
