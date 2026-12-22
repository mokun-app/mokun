package app.mokun.companion.files

import android.util.Base64
import app.mokun.client.api.CompanionDownloads
import app.mokun.client.api.Fetched
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.net.NoAnswerCause
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.projects.str
import app.mokun.kit.policy.ChatFileLink
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl

/** What the computer lets the phone read of one chat's files, and where copies of them are kept while they are looked at. */
internal class ChatFiles(
    val sessionId: String,
    private val downloads: CompanionDownloads,
    private val workspace: HostLine?,
    private val copies: File,
) {
    /** The file's bytes in memory, cut at [limit]. A code chat's repo file is read from its folders when the chat's own route has none. */
    suspend fun bytes(ref: String, limit: Long = MAX_FILE_BYTES): Fetched<ByteArray> {
        val url = downloads.artifactUrl(sessionId, ref) ?: return Fetched.NoAnswer(NoAnswerCause.Unreachable)
        val served = downloads.bytes(url, limit)
        if (served is Fetched.Done) return served
        return workspaceBytes(ref, limit) ?: served
    }

    /** A copy of the file in its own folder under its own name: what the system's apps and the share sheet take. */
    suspend fun copy(ref: String, name: String): Fetched<File> {
        val target = freshFile(name)
        val url = downloads.artifactUrl(sessionId, ref) ?: return Fetched.NoAnswer(NoAnswerCause.Unreachable)
        val served = downloads.toFile(url, target, MAX_FILE_BYTES)
        if (served is Fetched.Done) return served
        discard(target)
        val read = workspaceBytes(ref, MAX_FILE_BYTES) as? Fetched.Done ?: return served
        return withContext(Dispatchers.IO) {
            val again = freshFile(name)
            again.writeBytes(read.value)
            Fetched.Done(again, read.contentType, emptyMap())
        }
    }

    /** The computer's rendering of a page ([format] of `ARTIFACT_EXPORT_FORMATS`) as a file named [name]. */
    suspend fun export(ref: String, format: String, name: String): Fetched<File> {
        val target = freshFile(name)
        val url = downloads.artifactUrl(sessionId, ref, mapOf("export" to format)) ?: return Fetched.NoAnswer(NoAnswerCause.Unreachable)
        val made = downloads.toFile(url, target, MAX_EXPORT_BYTES, CompanionDownloads.EXPORT_DEADLINE)
        if (made !is Fetched.Done) discard(target)
        return made
    }

    /** The route's address for the web view's own requests. */
    fun artifactUrl(ref: String, query: Map<String, String> = emptyMap()): HttpUrl? = downloads.artifactUrl(sessionId, ref, query)

    fun pageDownloads(): CompanionDownloads = downloads

    private suspend fun freshFile(name: String): File = withContext(Dispatchers.IO) {
        val folder = File(copies, UUID.randomUUID().toString()).apply { mkdirs() }
        File(folder, safeName(name))
    }

    private suspend fun workspaceBytes(ref: String, limit: Long): Fetched.Done<ByteArray>? {
        val line = workspace ?: return null
        if (ChatFileLink.namesComputerPath(ref)) return null
        for (root in WORKSPACE_ROOTS) {
            val params = buildJsonObject {
                put("path", ref)
                put("root", root)
                put("encoding", "base64")
                put("maxBytes", JsonPrimitive(limit))
            }
            val answer = (line.call("readWorkspaceFile", params) as? HostResult.Done)?.value?.str("contentBase64") ?: continue
            val bytes = withContext(Dispatchers.Default) { runCatching { Base64.decode(answer, Base64.DEFAULT) }.getOrNull() } ?: continue
            return Fetched.Done(bytes, null, emptyMap())
        }
        return null
    }

    companion object {
        /** The artifact route's own cap on a file it serves. */
        const val MAX_FILE_BYTES: Long = 10L * 1024 * 1024

        /** A rendered export (slides with pictures, a long PDF) is larger than the file it renders. */
        const val MAX_EXPORT_BYTES: Long = 128L * 1024 * 1024

        private val WORKSPACE_ROOTS = listOf("working-folder", "workspace")

        /** One chat's files over the connection of the surface the chat runs on. */
        fun of(connection: CompanionConnection, sessionId: String, isCode: Boolean, copies: File): ChatFiles {
            val downloads = CompanionDownloads(connection.pinnedHttp, { connection.currentBaseUrl })
            val workspace = if (isCode) HostLine.over(connection.actions, sessionId) else null
            return ChatFiles(sessionId, downloads, workspace, copies)
        }

        /** The name with nothing in it that could leave the folder it is saved in. */
        fun safeName(name: String): String =
            name.map { if (it == '/' || it == '\\' || it.isISOControl()) '_' else it }.joinToString("").trim().trimStart('.').ifEmpty { "file" }

        /** Removes the copy's own folder; disk work, so never on the main thread. */
        suspend fun discard(file: File?) {
            file ?: return
            withContext(Dispatchers.IO) { runCatching { file.parentFile?.deleteRecursively() } }
        }
    }
}
