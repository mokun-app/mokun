package app.mokun.kit.report

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Why somebody reports an answer; [wire] is the name in `contracts/answer-report.json`. */
public enum class ReportReason(public val wire: String) {
    Dangerous("dangerous"),
    Hateful("hateful"),
    Sexual("sexual"),
    Misleading("misleading"),
    Other("other"),
}

/** A reported answer as it leaves the phone, the shape of `contracts/answer-report.json` and nothing beyond it. */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
public data class AnswerReport(
    val reason: String,
    val model: String,
    val app: String,
    val locale: String,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val note: String? = null,
    @EncodeDefault(EncodeDefault.Mode.NEVER) val answer: String? = null,
) {
    public fun toJson(): String = Json.encodeToString(this)

    public companion object {
        public const val ENDPOINT: String = "https://report.mokun.app/"

        /** Longest note taken, in UTF-16 units. @provenance contract */
        public const val MAX_NOTE: Int = 1000

        /** Longest answer text sent, in UTF-16 units. @provenance contract */
        public const val MAX_ANSWER: Int = 8000

        /** Longest model name sent, in UTF-16 units. @provenance contract */
        public const val MAX_MODEL: Int = 120

        /** What stands for a model the phone does not know. */
        private const val UNKNOWN_MODEL = "unknown"

        /** [answer] is null unless the person chose to send the text along. */
        public fun of(reason: ReportReason, model: String?, app: String, locale: String, note: String, answer: String?): AnswerReport =
            AnswerReport(
                reason.wire, modelName(model), app, locale,
                note.trim().cut(MAX_NOTE).ifEmpty { null },
                answer?.trim()?.cut(MAX_ANSWER)?.ifEmpty { null },
            )

        /**
         * The model as a report names it. A local model can be a file on the computer, and its folders would
         * tell the owner's name: only the file name is left then.
         */
        public fun modelName(model: String?): String {
            val name = model?.trim().orEmpty()
            val isPath = name.startsWith("/") || name.startsWith("~") || name.startsWith("file:") || '\\' in name || DRIVE.containsMatchIn(name)
            val shown = if (isPath) name.trimEnd('/', '\\').substringAfterLast('/').substringAfterLast('\\') else name
            return shown.cut(MAX_MODEL).ifBlank { UNKNOWN_MODEL }
        }

        private val DRIVE = Regex("^[A-Za-z]:/")

        /** At most [limit] units, never half of a surrogate pair. */
        private fun String.cut(limit: Int): String = when {
            length <= limit -> this
            this[limit - 1].isHighSurrogate() -> take(limit - 1)
            else -> take(limit)
        }
    }
}
