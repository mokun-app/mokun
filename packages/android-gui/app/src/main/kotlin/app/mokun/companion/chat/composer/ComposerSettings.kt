package app.mokun.companion.chat.composer

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * What the composer keeps per computer and per project: which connectors ride along with a message, and
 * whether the full-auto warning was seen. The consent belongs to the computer, not the phone.
 */
internal interface ComposerSettings {
    suspend fun enabledServers(hostId: String, projectId: String): Set<String>

    suspend fun setServer(hostId: String, projectId: String, server: String, on: Boolean)

    suspend fun fullAutoAcknowledged(hostId: String): Boolean

    suspend fun acknowledgeFullAuto(hostId: String)
}

internal class MemoryComposerSettings : ComposerSettings {
    private val servers = ConcurrentHashMap<String, Set<String>>()
    private val acknowledged = ConcurrentHashMap.newKeySet<String>()

    override suspend fun enabledServers(hostId: String, projectId: String): Set<String> = servers["$hostId/$projectId"].orEmpty()

    override suspend fun setServer(hostId: String, projectId: String, server: String, on: Boolean) {
        servers.compute("$hostId/$projectId") { _, old -> if (on) old.orEmpty() + server else old.orEmpty() - server }
    }

    override suspend fun fullAutoAcknowledged(hostId: String): Boolean = hostId in acknowledged

    override suspend fun acknowledgeFullAuto(hostId: String) {
        acknowledged += hostId
    }
}

internal class StoredComposerSettings(store: DataStore<Preferences>) : ComposerSettings {
    private val sets = NameSets(store)

    override suspend fun enabledServers(hostId: String, projectId: String): Set<String> = sets.read(serversKey(hostId, projectId))

    override suspend fun setServer(hostId: String, projectId: String, server: String, on: Boolean) {
        val key = serversKey(hostId, projectId)
        val now = sets.read(key)
        sets.write(key, if (on) now + server else now - server)
    }

    override suspend fun fullAutoAcknowledged(hostId: String): Boolean = sets.read(FULL_AUTO_KEY).contains(hostId)

    override suspend fun acknowledgeFullAuto(hostId: String) {
        sets.write(FULL_AUTO_KEY, sets.read(FULL_AUTO_KEY) + hostId)
    }

    private fun serversKey(hostId: String, projectId: String) = "mcp:$hostId:$projectId"

    private companion object {
        const val FULL_AUTO_KEY = "fullAutoAcknowledged"
    }
}

/** The composer's stores of this process: one data store per file, as the library requires. */
internal class ComposerStores private constructor(context: Context) {
    private val store: DataStore<Preferences> = PreferenceDataStoreFactory.create(scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)) {
        File(context.filesDir, "datastore/composer.preferences_pb")
    }

    val drafts: DraftStore = DataStoreDrafts(store)
    val unsaved: DraftStore = MemoryDraftStore()
    val files: DraftFiles = DirectoryDraftFiles(File(context.filesDir, "composer-drafts"))
    val settings: ComposerSettings = StoredComposerSettings(store)

    /** A computer was removed: the drafts typed for it leave the phone, their files included. */
    suspend fun purge(hostId: String) {
        (drafts.purge(hostId) + unsaved.purge(hostId)).forEach { files.delete(it) }
    }

    companion object {
        @Volatile private var shared: ComposerStores? = null

        fun of(context: Context): ComposerStores = shared ?: synchronized(this) {
            shared ?: ComposerStores(context.applicationContext).also { shared = it }
        }
    }
}
