package app.mokun.companion.chat.composer

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** A file picked in a draft chat, held on the phone until the first send has created the chat on the computer. */
internal data class StoredFile(
    val id: String,
    val filename: String,
    val path: String,
    val bytes: Long,
    /** The computer's attachment id once uploaded, kept so a retried send does not upload twice. */
    val uploadedId: String? = null,
)

/** What the composer of one chat keeps across a restart. */
internal data class DraftRecord(
    val text: String = "",
    /** The chat a draft's first send already created: a retried send goes into it, never into a second one. */
    val createdSessionId: String? = null,
    /** Chips of files already on the computer, waiting for the send. */
    val chips: List<AttachmentChip> = emptyList(),
    /** Files of a draft chat not uploaded yet. */
    val files: List<StoredFile> = emptyList(),
) {
    val isEmpty: Boolean get() = text.isEmpty() && createdSessionId == null && chips.isEmpty() && files.isEmpty()

    fun encode(): String = buildJsonObject {
        put("text", text)
        createdSessionId?.let { put("created", it) }
        put("chips", buildJsonArray { chips.forEach { add(chipJson(it)) } })
        put("files", buildJsonArray { files.forEach { add(fileJson(it)) } })
    }.toString()

    companion object {
        fun decode(text: String?): DraftRecord {
            val obj = text?.let { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() } ?: return DraftRecord()
            return DraftRecord(
                text = obj.text("text").orEmpty(),
                createdSessionId = obj.text("created"),
                chips = obj.objects("chips").mapNotNull(AttachmentChip::of),
                files = obj.objects("files").mapNotNull(::fileOf),
            )
        }

        private fun chipJson(chip: AttachmentChip): JsonObject = buildJsonObject {
            put("id", chip.id)
            put("label", chip.label)
            chip.kind?.let { put("kind", it) }
            chip.mediaClass?.let { put("mediaClass", it) }
            chip.bytes?.let { put("bytes", it) }
            if (chip.limited) put("status", "limited")
            chip.limitation?.let { put("limitation", buildJsonObject { put("message", it) }) }
        }

        private fun fileJson(file: StoredFile): JsonObject = buildJsonObject {
            put("id", file.id)
            put("filename", file.filename)
            put("path", file.path)
            put("bytes", file.bytes)
            file.uploadedId?.let { put("uploadedId", it) }
        }

        private fun fileOf(row: JsonObject): StoredFile? {
            val id = row.text("id") ?: return null
            val name = row.text("filename") ?: return null
            val path = row.text("path") ?: return null
            return StoredFile(id, name, path, row.long("bytes") ?: 0L, row.text("uploadedId"))
        }
    }
}

/** The saved composers, one per chat or draft of a computer. */
internal interface DraftStore {
    suspend fun load(hostId: String, chatKey: String): DraftRecord

    /** An empty record removes the entry. */
    suspend fun save(hostId: String, chatKey: String, record: DraftRecord)

    /** Removes every entry of [hostId] and returns the files they held. */
    suspend fun purge(hostId: String): List<StoredFile>
}

/** The bytes of a draft's files, kept beside the record so a restart does not lose them. */
internal interface DraftFiles {
    suspend fun keep(chatKey: String, filename: String, bytes: ByteArray): StoredFile

    suspend fun read(file: StoredFile): ByteArray?

    suspend fun delete(file: StoredFile)
}

internal class MemoryDraftStore : DraftStore {
    private val saved = ConcurrentHashMap<String, DraftRecord>()

    override suspend fun load(hostId: String, chatKey: String): DraftRecord = saved["$hostId/$chatKey"] ?: DraftRecord()

    override suspend fun save(hostId: String, chatKey: String, record: DraftRecord) {
        if (record.isEmpty) saved.remove("$hostId/$chatKey") else saved["$hostId/$chatKey"] = record
    }

    override suspend fun purge(hostId: String): List<StoredFile> =
        saved.keys.filter { it.startsWith("$hostId/") }.flatMap { saved.remove(it)?.files.orEmpty() }

    val keys: Set<String> get() = saved.keys
}

internal class MemoryDraftFiles : DraftFiles {
    private val held = ConcurrentHashMap<String, ByteArray>()

    override suspend fun keep(chatKey: String, filename: String, bytes: ByteArray): StoredFile {
        val id = "file-${held.size + 1}-$filename"
        held[id] = bytes
        return StoredFile(id, filename, id, bytes.size.toLong())
    }

    override suspend fun read(file: StoredFile): ByteArray? = held[file.path]

    override suspend fun delete(file: StoredFile) {
        held.remove(file.path)
    }
}

internal class DataStoreDrafts(private val store: DataStore<Preferences>) : DraftStore {
    override suspend fun load(hostId: String, chatKey: String): DraftRecord =
        DraftRecord.decode(store.data.first()[key(hostId, chatKey)])

    override suspend fun save(hostId: String, chatKey: String, record: DraftRecord) {
        store.edit { prefs -> if (record.isEmpty) prefs.remove(key(hostId, chatKey)) else prefs[key(hostId, chatKey)] = record.encode() }
    }

    override suspend fun purge(hostId: String): List<StoredFile> {
        val prefix = key(hostId, "").name
        val held = ArrayList<StoredFile>()
        store.edit { prefs ->
            held.clear()
            for (key in prefs.asMap().keys.filter { it.name.startsWith(prefix) }) {
                held += DraftRecord.decode(prefs[stringPreferencesKey(key.name)]).files
                prefs.remove(key)
            }
        }
        return held
    }

    private fun key(hostId: String, chatKey: String) = stringPreferencesKey("draft:$hostId:$chatKey")
}

internal class DirectoryDraftFiles(private val root: File) : DraftFiles {
    override suspend fun keep(chatKey: String, filename: String, bytes: ByteArray): StoredFile {
        val dir = File(root, chatKey.filter { it.isLetterOrDigit() || it == '-' }.ifEmpty { "chat" }).also { it.mkdirs() }
        val id = java.util.UUID.randomUUID().toString()
        val file = File(dir, id).also { it.writeBytes(bytes) }
        return StoredFile(id, filename, file.absolutePath, bytes.size.toLong())
    }

    override suspend fun read(file: StoredFile): ByteArray? = runCatching { File(file.path).readBytes() }.getOrNull()

    override suspend fun delete(file: StoredFile) {
        File(file.path).delete()
    }
}

/** Reads and writes a set of names under one preference key. */
internal class NameSets(private val store: DataStore<Preferences>) {
    suspend fun read(key: String): Set<String> =
        (runCatching { Json.parseToJsonElement(store.data.first()[stringPreferencesKey(key)].orEmpty()) as? JsonArray }.getOrNull())
            .orEmpty().mapNotNull { (it as? JsonPrimitive)?.content }.toSet()

    suspend fun write(key: String, names: Set<String>) {
        store.edit { it[stringPreferencesKey(key)] = JsonArray(names.sorted().map(::JsonPrimitive)).toString() }
    }
}
