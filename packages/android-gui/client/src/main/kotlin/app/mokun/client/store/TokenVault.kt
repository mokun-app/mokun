package app.mokun.client.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import app.mokun.client.net.DeviceToken
import java.util.Base64
import kotlinx.coroutines.flow.first

/** What reading a host's token gave. */
public sealed interface TokenRead {
    public data class Present(val token: DeviceToken) : TokenRead

    /** Nothing stored for this host, or what is stored cannot be read any more: the host must be paired again. */
    public data object Lost : TokenRead
}

/**
 * Device tokens, one per host: AES-GCM sealed by a [SecretBox] whose key never leaves the Keystore,
 * the ciphertext in the app's data store. The host id is the authenticated context, so a ciphertext
 * copied to another host's slot does not open.
 */
public class TokenVault(
    private val store: DataStore<Preferences>,
    private val box: SecretBox,
) {
    public suspend fun put(hostId: String, token: DeviceToken) {
        val entry = seal(hostId, token)
        store.edit { it[entry.first] = entry.second }
    }

    /** The slot and sealed text of [token], for a caller that writes it in the same transaction as the host. */
    internal fun seal(hostId: String, token: DeviceToken): Pair<Preferences.Key<String>, String> {
        val sealed = box.seal(token.reveal().toByteArray(Charsets.UTF_8), context(hostId))
        return Pair(key(hostId), Base64.getEncoder().encodeToString(sealed))
    }

    internal fun slot(hostId: String): Preferences.Key<String> = key(hostId)

    public suspend fun read(hostId: String): TokenRead {
        val encoded = store.data.first()[key(hostId)] ?: return TokenRead.Lost
        val sealed = runCatching { Base64.getDecoder().decode(encoded) }.getOrNull() ?: return TokenRead.Lost
        val plain = box.open(sealed, context(hostId)) ?: return TokenRead.Lost
        return TokenRead.Present(DeviceToken(plain.toString(Charsets.UTF_8)))
    }

    public suspend fun delete(hostId: String) {
        store.edit { it.remove(key(hostId)) }
    }

    private fun key(hostId: String) = stringPreferencesKey("token.$hostId")

    private fun context(hostId: String): ByteArray = hostId.toByteArray(Charsets.UTF_8)
}
