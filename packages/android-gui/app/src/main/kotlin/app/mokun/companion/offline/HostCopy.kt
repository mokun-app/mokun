package app.mokun.companion.offline

import app.mokun.client.wire.SessionSummary
import app.mokun.client.wire.Wire
import app.mokun.companion.chats.CodeProjectsReply
import app.mokun.companion.chats.KeptCodeProjects
import app.mokun.companion.chats.KeptCopy
import app.mokun.kit.offline.OfflinePaths
import java.text.Normalizer
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * What the phone keeps of one computer: the chat list, every chat that was opened or fetched in the
 * background, long texts, step data and small pictures. All disk work runs on [io] (one thread at a time, so
 * writes land in the order they were asked for). A damaged file reads as absent and is deleted.
 */
class HostCopy(val files: OfflineFiles, private val io: CoroutineDispatcher) : KeptCopy, KeptCodeProjects {
    // region list

    override suspend fun holds(): Boolean = withContext(io) { files.exists(OfflinePaths.SESSIONS) }

    override suspend fun sessions(): List<SessionSummary>? = withContext(io) {
        val bytes = files.read(OfflinePaths.SESSIONS) ?: return@withContext null
        val rows = runCatching { Wire.json.decodeFromString(ListSerializer(SessionSummary.serializer()), bytes.decodeToString()) }.getOrNull()
        if (rows == null) files.remove(OfflinePaths.SESSIONS)
        rows?.filter { !it.isDesignProject }
    }

    override suspend fun saveSessions(sessions: List<SessionSummary>) {
        withContext(io) {
            val text = Wire.json.encodeToString(ListSerializer(SessionSummary.serializer()), sessions)
            files.write(OfflinePaths.SESSIONS, text.toByteArray())
            writeSync(System.currentTimeMillis())
        }
    }

    /** Chats whose kept title, project or text holds [query], newest first. */
    override suspend fun search(query: String): List<SessionSummary> = withContext(io) {
        val needle = fold(query.trim())
        if (needle.isEmpty()) return@withContext emptyList()
        val rows = readSessions().orEmpty()
        val escaped = JsonPrimitive(query.trim()).toString().drop(1).dropLast(1)
        val inText = files.paths("messages").mapNotNull { path ->
            val bytes = files.peek(path) ?: return@mapNotNull null
            if (!bytes.decodeToString().contains(escaped, ignoreCase = true)) return@mapNotNull null
            KeptTranscript.fromBytes(bytes)?.sessionId
        }.toSet()
        rows.filter { row ->
            row.id in inText || listOfNotNull(row.title, row.projectName, row.preview).any { fold(it).contains(needle) }
        }.sortedByDescending { it.updatedAt ?: 0.0 }
    }

    override suspend fun load(): CodeProjectsReply? = readJson(OfflinePaths.CODE_PROJECTS)?.let(CodeProjectsReply::of)

    override suspend fun save(reply: CodeProjectsReply) {
        withContext(io) { files.write(OfflinePaths.CODE_PROJECTS, KeptCodeProjectsJson.encode(reply).toString().toByteArray()) }
    }

    // endregion

    // region transcripts

    suspend fun transcript(sessionId: String): KeptTranscript? = withContext(io) {
        val path = OfflinePaths.transcript(sessionId)
        val bytes = files.read(path) ?: return@withContext null
        val kept = KeptTranscript.fromBytes(bytes)?.takeIf { it.sessionId == sessionId }
        if (kept == null) files.remove(path)
        kept
    }

    suspend fun saveTranscript(kept: KeptTranscript) {
        withContext(io) { files.write(OfflinePaths.transcript(kept.sessionId), kept.toBytes()) }
    }

    suspend fun hasTranscript(sessionId: String): Boolean = withContext(io) { files.exists(OfflinePaths.transcript(sessionId)) }

    /** When the phone's copy of a chat was written, milliseconds; reading it does not change this. Null when it holds none. */
    suspend fun transcriptAge(sessionId: String): Long? = withContext(io) { writtenAt(sessionId) }

    /** [transcriptAge] of many chats at once; chats without a copy are left out. */
    suspend fun writtenAges(ids: List<String>): Map<String, Long> = withContext(io) {
        ids.mapNotNull { id -> writtenAt(id)?.let { id to it } }.toMap()
    }

    /** Forgets one chat, e.g. when it became incognito or was deleted on the computer. */
    override suspend fun forgetChat(sessionId: String) {
        withContext(io) {
            files.remove(OfflinePaths.transcript(sessionId))
            files.paths("turns/${OfflinePaths.safeName(sessionId)}").forEach(files::remove)
            files.paths("texts/${OfflinePaths.safeName(sessionId)}").forEach(files::remove)
        }
    }

    // endregion

    // region step data, texts, pictures

    suspend fun turn(sessionId: String, turnId: String): JsonObject? = readJson(OfflinePaths.turn(sessionId, turnId))

    suspend fun saveTurn(sessionId: String, turnId: String, body: JsonObject) {
        withContext(io) { files.write(OfflinePaths.turn(sessionId, turnId), body.toString().toByteArray()) }
    }

    suspend fun fullText(sessionId: String, messageId: String): String? =
        withContext(io) { files.read(OfflinePaths.text(sessionId, messageId))?.decodeToString() }

    suspend fun saveFullText(sessionId: String, messageId: String, text: String) {
        withContext(io) { files.write(OfflinePaths.text(sessionId, messageId), text.toByteArray()) }
    }

    suspend fun image(key: String): ByteArray? = withContext(io) { files.read(OfflinePaths.image(key)) }

    suspend fun saveImage(key: String, bytes: ByteArray) {
        withContext(io) { files.write(OfflinePaths.image(key), bytes) }
    }

    // endregion

    /** When the computer last answered, milliseconds; null when it never did on this phone. */
    suspend fun lastSync(): Long? = withContext(io) {
        (readJsonBlocking(OfflinePaths.META)?.get(SYNC_KEY) as? JsonPrimitive)?.contentOrNull?.toLongOrNull()
    }

    suspend fun markSynced(at: Long) {
        withContext(io) { writeSync(at) }
    }

    /** Bytes the copy holds now. */
    suspend fun size(): Long = withContext(io) { files.totalBytes() }

    /** Forgets everything of this computer, its queued messages included. */
    suspend fun purge() {
        withContext(io) { files.purge() }
    }

    private suspend fun readJson(path: String): JsonObject? = withContext(io) { readJsonBlocking(path) }

    private fun readJsonBlocking(path: String): JsonObject? {
        val bytes = files.read(path) ?: return null
        val parsed = Wire.objectOf(bytes.decodeToString())
        if (parsed == null) files.remove(path)
        return parsed
    }

    private fun writtenAt(sessionId: String): Long? =
        files.head(OfflinePaths.transcript(sessionId), HEAD_BYTES)?.let(KeptTranscript::savedAtOf)

    private fun readSessions(): List<SessionSummary>? =
        files.read(OfflinePaths.SESSIONS)?.let {
            runCatching { Wire.json.decodeFromString(ListSerializer(SessionSummary.serializer()), it.decodeToString()) }.getOrNull()
        }?.filter { !it.isDesignProject }

    private fun writeSync(at: Long) {
        files.write(OfflinePaths.META, JsonObject(mapOf(SYNC_KEY to JsonPrimitive(at))).toString().toByteArray())
    }

    private fun fold(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).filter { Character.getType(it) != Character.NON_SPACING_MARK.toInt() }.lowercase()

    private companion object {
        const val SYNC_KEY = "lastSync"
        const val HEAD_BYTES = 64
    }
}
