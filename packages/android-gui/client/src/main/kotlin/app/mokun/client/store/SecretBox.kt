package app.mokun.client.store

import java.security.GeneralSecurityException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Seals small secrets (a device token) so only this install can read them back. [open] answers null
 * when the key is gone or the bytes do not authenticate: the caller reads that as "pair again", never
 * as an empty token.
 */
public interface SecretBox {
    /** `iv || ciphertext`; [context] is authenticated, not stored, so a sealed token cannot be moved to another host. */
    public fun seal(plain: ByteArray, context: ByteArray): ByteArray

    public fun open(sealed: ByteArray, context: ByteArray): ByteArray?
}

/** Where an AES key comes from: the Android Keystore on a phone, a fixed key in a JVM test. */
public interface KeySource {
    /** The key, made if there is none yet. */
    public fun keyForSealing(): SecretKey

    /** The key that sealed earlier data; null when it is gone (cleared keystore, restored backup, new device). */
    public fun existingKey(): SecretKey?
}

/** AES-256-GCM over a [KeySource]. */
public class AesGcmSecretBox(private val keys: KeySource) : SecretBox {
    override fun seal(plain: ByteArray, context: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, keys.keyForSealing())
        cipher.updateAAD(context)
        return cipher.iv + cipher.doFinal(plain)
    }

    override fun open(sealed: ByteArray, context: ByteArray): ByteArray? {
        if (sealed.size <= IV_BYTES) return null
        val key = keys.existingKey() ?: return null
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
            cipher.updateAAD(context)
            cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
        } catch (_: GeneralSecurityException) {
            // A key that no longer authenticates the bytes is as good as a key that is gone.
            null
        }
    }

    private companion object {
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}
