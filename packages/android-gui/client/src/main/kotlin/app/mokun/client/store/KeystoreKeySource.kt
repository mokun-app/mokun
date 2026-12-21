package app.mokun.client.store

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * The token key in the Android Keystore: non-exportable, AES-256, used for GCM only. Hardware-backed
 * in the secure element (StrongBox) where the phone has one, in the trusted environment otherwise.
 */
public class KeystoreKeySource(private val alias: String = DEFAULT_ALIAS) : KeySource {
    /** Which store holds the key made last: set so a settings or support screen can tell the user. */
    @Volatile public var strongBoxBacked: Boolean = false
        private set

    override fun existingKey(): SecretKey? = try {
        keyStore().getKey(alias, null) as? SecretKey
    } catch (_: GeneralSecurityException) {
        null
    }

    @Synchronized
    override fun keyForSealing(): SecretKey = existingKey() ?: generate()

    private fun generate(): SecretKey = try {
        generate(strongBox = true).also { strongBoxBacked = true }
    } catch (_: StrongBoxUnavailableException) {
        generate(strongBox = false).also { strongBoxBacked = false }
    }

    private fun generate(strongBox: Boolean): SecretKey {
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(KEY_BITS)
            .setIsStrongBoxBacked(strongBox)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).apply { init(spec) }.generateKey()
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance(PROVIDER).apply { load(null) }

    public companion object {
        public const val DEFAULT_ALIAS: String = "mokun.companion.token"
        private const val PROVIDER = "AndroidKeyStore"
        private const val KEY_BITS = 256
    }
}
