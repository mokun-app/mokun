package app.mokun.client.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import app.mokun.client.net.DeviceToken
import app.mokun.client.wire.HostKind
import app.mokun.client.wire.Wire
import java.security.GeneralSecurityException
import java.util.UUID
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray

/** What saving a pairing came to. */
public sealed interface AddOutcome {
    /** [replaced]: an entry of the same computer was updated in place, so its offline data stays with it. */
    public data class Saved(val host: SavedHost, val replaced: Boolean) : AddOutcome

    /** The token could not be sealed (the keystore refused); nothing was stored. */
    public data object KeystoreRefused : AddOutcome
}

/**
 * The paired computers. Names and addresses are in the app's data store, tokens beside them sealed by
 * [TokenVault]. One unreadable entry costs that entry, never the list.
 */
public class HostStore(
    private val store: DataStore<Preferences>,
    public val vault: TokenVault,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    public val hosts: Flow<List<SavedHost>> = store.data.map { read(it[HOSTS]) }

    public val selectedId: Flow<String?> = store.data.map { it[SELECTED] }

    /** The computer the screens show: the chosen one, else the only one saved; null sends the app to the list. */
    public suspend fun selected(): SavedHost? {
        val prefs = store.data.first()
        val all = read(prefs[HOSTS])
        return all.firstOrNull { it.id == prefs[SELECTED] } ?: all.singleOrNull()
    }

    /**
     * Saves a pairing. The same computer paired again (same certificate fingerprint, or the entry named
     * by [replacing] when its certificate changed) updates that entry in place and keeps its id; anything
     * else is a new entry. The new entry is selected.
     */
    public suspend fun add(
        name: String,
        baseUrl: String,
        fingerprint: String,
        token: DeviceToken,
        kind: HostKind = HostKind.Mac,
        alternateUrls: List<String> = emptyList(),
        replacing: String? = null,
    ): AddOutcome {
        var outcome: AddOutcome = AddOutcome.KeystoreRefused
        try {
            store.edit { prefs ->
                val all = read(prefs[HOSTS])
                val existing = all.firstOrNull { it.id == replacing }
                    ?: all.firstOrNull { it.fingerprint.equals(fingerprint, ignoreCase = true) }
                val host = SavedHost(
                    id = existing?.id ?: newId(),
                    name = existing?.name ?: name,
                    baseUrl = baseUrl,
                    fingerprint = fingerprint.lowercase(),
                    kind = kind,
                    alternateUrls = alternateUrls,
                )
                val (slot, sealed) = vault.seal(host.id, token)
                prefs[slot] = sealed
                prefs[HOSTS] = write(if (existing != null) all.map { if (it.id == host.id) host else it } else all + host)
                prefs[SELECTED] = host.id
                outcome = AddOutcome.Saved(host, replaced = existing != null)
            }
        } catch (_: GeneralSecurityException) {
            return AddOutcome.KeystoreRefused
        }
        return outcome
    }

    public suspend fun token(hostId: String): TokenRead = vault.read(hostId)

    public suspend fun select(hostId: String) {
        store.edit { it[SELECTED] = hostId }
    }

    public suspend fun rename(hostId: String, name: String): Unit = update(hostId) { it.copy(name = name) }

    public suspend fun setKind(hostId: String, kind: HostKind): Unit = update(hostId) { it.copy(kind = kind) }

    public suspend fun setAlternateUrls(hostId: String, urls: List<String>): Unit = update(hostId) { it.copy(alternateUrls = urls) }

    /** Forgets the computer on this phone: entry and token. Its offline data and the host-side sign-out are the caller's. */
    public suspend fun remove(hostId: String) {
        store.edit { prefs ->
            prefs[HOSTS] = write(read(prefs[HOSTS]).filter { it.id != hostId })
            prefs.remove(vault.slot(hostId))
            if (prefs[SELECTED] == hostId) prefs.remove(SELECTED)
        }
    }

    private suspend fun update(hostId: String, change: (SavedHost) -> SavedHost) {
        store.edit { prefs ->
            val all = read(prefs[HOSTS])
            prefs[HOSTS] = write(all.map { if (it.id == hostId) change(it) else it })
        }
    }

    private fun read(text: String?): List<SavedHost> {
        val array = text?.let { runCatching { Wire.json.parseToJsonElement(it) as? JsonArray }.getOrNull() }
        return Wire.rows(SavedHost.serializer(), array)
    }

    private fun write(list: List<SavedHost>): String = Wire.json.encodeToString(ListSerializer(SavedHost.serializer()), list)

    private companion object {
        val HOSTS = stringPreferencesKey("hosts")
        val SELECTED = stringPreferencesKey("selectedHost")
    }
}
