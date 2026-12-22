package app.mokun.companion.chat.info

import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.num
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/** What state a sub-agent run is in; a word this build does not know reads as the run having stopped. */
enum class RunState {
    Running,
    Completed,
    Failed,
    Interrupted,
    ;

    companion object {
        fun of(wire: String?): RunState = when (wire) {
            "running" -> Running
            "completed" -> Completed
            "failed" -> Failed
            else -> Interrupted
        }
    }
}

/** One step a sub-agent took, as its run lists it. */
data class SubAgentStep(val id: String, val title: String, val subtitle: String?, val phase: String)

/** A sub-agent run of this chat: what it was asked, what it did and what it reported. */
data class SubAgentRun(
    val callId: String,
    val name: String,
    val icon: String?,
    val title: String?,
    val state: RunState,
    val brief: String?,
    val report: String?,
    val activity: String?,
    val startedAtMs: Long?,
    val endedAtMs: Long?,
    val steps: List<SubAgentStep>,
    val omittedSteps: Int,
    val turns: Int?,
    val promptTokens: Long?,
    val completionTokens: Long?,
    val costUsd: Double?,
) {
    val isRunning: Boolean get() = state == RunState.Running

    companion object {
        /** Reads one `subAgentRun` object; null when it names no run. */
        fun of(messageId: String, raw: JsonObject): SubAgentRun? {
            val name = raw.str("name") ?: return null
            val usage = raw.sub("usage")
            return SubAgentRun(
                callId = raw.str("spawnToolCallId") ?: raw.str("agentId") ?: messageId,
                name = name,
                icon = raw.str("icon"),
                title = raw.str("title")?.trim()?.takeIf(String::isNotEmpty),
                state = RunState.of(raw.str("status")),
                brief = raw.str("brief")?.trim()?.takeIf(String::isNotEmpty),
                report = raw.str("report")?.trim()?.takeIf(String::isNotEmpty),
                activity = raw.str("activity")?.trim()?.takeIf(String::isNotEmpty),
                startedAtMs = raw.long("startedAt"),
                endedAtMs = raw.long("endedAt"),
                steps = raw.items("steps").mapIndexedNotNull { i, s -> s.str("title")?.let { SubAgentStep(s.str("id") ?: "$i", it, s.str("subtitle"), s.str("phase").orEmpty()) } },
                omittedSteps = raw.long("omittedSteps")?.toInt() ?: 0,
                turns = raw.long("turns")?.toInt(),
                promptTokens = usage?.long("promptTokens"),
                completionTokens = usage?.long("completionTokens"),
                costUsd = usage?.num("costUsd"),
            )
        }
    }
}

/** What a background task of this chat is doing. */
enum class TaskState {
    Running,
    Done,
    Stopped,
    Failed,
    ;

    companion object {
        fun of(wire: String?): TaskState = when (wire) {
            "running" -> Running
            "completed" -> Done
            "killed" -> Stopped
            else -> Failed
        }
    }
}

/** A command the chat left running in the background; only its program name is carried. */
data class BackgroundTask(val id: String, val title: String, val state: TaskState, val startedAtMs: Long?, val endedAtMs: Long?) {
    companion object {
        fun all(raw: JsonArray?): List<BackgroundTask> = raw.orEmpty().mapNotNull { element ->
            val row = element as? JsonObject ?: return@mapNotNull null
            val id = row.str("id") ?: return@mapNotNull null
            BackgroundTask(id, row.str("title").orEmpty(), TaskState.of(row.str("status")), row.long("startedAtMs"), row.long("endedAtMs"))
        }
    }
}

/** Where a listed file came from, as the computer states it. */
sealed interface FileOrigin {
    data class Chat(val sessionId: String) : FileOrigin

    data class Design(val name: String) : FileOrigin

    data class Automation(val name: String) : FileOrigin

    data object User : FileOrigin

    data object Unknown : FileOrigin

    companion object {
        fun of(raw: JsonObject?): FileOrigin = when (raw?.str("kind")) {
            "chat" -> raw.str("sessionId")?.let(::Chat) ?: Unknown
            "design" -> raw.str("designName")?.let(::Design) ?: Unknown
            "automation" -> raw.str("name")?.let(::Automation) ?: Unknown
            "user" -> User
            else -> Unknown
        }
    }
}

/** One file of this chat from `GET api/artifacts/<id>`: a ref like `artifacts/report.html` or `uploads/brief.pdf`. */
data class ChatFile(val path: String, val size: Long?, val inContext: Boolean, val origin: FileOrigin, val modifiedAtMs: Long? = null) {
    val name: String get() = path.substringAfterLast('/')

    /** Kept in the project's library. */
    val isKept: Boolean get() = path.startsWith("library/")

    /** A file of this chat itself, or one of the library this chat kept; other chats' and designs' files belong to the Library. */
    fun belongsTo(sessionId: String): Boolean = !isKept || origin == FileOrigin.Chat(sessionId)

    /** The folder of the chat's own file, when that says something. */
    val kind: FileKind? get() = when {
        path.startsWith("skill_output/") -> FileKind.SkillOutput
        path.startsWith("uploads/") -> FileKind.Upload
        else -> null
    }

    companion object {
        fun all(result: JsonObject?, sessionId: String): List<ChatFile> = result?.items("artifacts").orEmpty().mapNotNull { row ->
            val path = row.str("path") ?: return@mapNotNull null
            ChatFile(path, row.long("size"), row.bool("inContext") == true, FileOrigin.of(row.sub("origin")), row.long("modifiedAt"))
        }.filter { it.belongsTo(sessionId) }
    }
}

enum class FileKind { SkillOutput, Upload }

/** A source a message of this chat cites. */
data class ChatSource(val url: String, val title: String, val favicon: String?, val opensInBrowser: Boolean)

