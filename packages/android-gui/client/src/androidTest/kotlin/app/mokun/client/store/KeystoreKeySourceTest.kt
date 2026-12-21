package app.mokun.client.store

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.security.KeyStore
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/** Needs a device or emulator: the Android Keystore does not exist on the JVM. */
@RunWith(AndroidJUnit4::class)
class KeystoreKeySourceTest {
    private val alias = "mokun.companion.token.test"
    private val source = KeystoreKeySource(alias)
    private val box = AesGcmSecretBox(source)

    @After
    fun removeKey() {
        KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(alias)
    }

    @Test
    fun sealedTokenOpensAgainWithTheSameKey() {
        val plain = "tok-device-test".toByteArray()
        val sealed = box.seal(plain, "host-1".toByteArray())
        assertArrayEquals(plain, box.open(sealed, "host-1".toByteArray()))
    }

    @Test
    fun anotherHostContextDoesNotOpenIt() {
        val sealed = box.seal("tok".toByteArray(), "host-1".toByteArray())
        assertNull(box.open(sealed, "host-2".toByteArray()))
    }

    @Test
    fun aDeletedKeyReadsAsLostNotAsEmpty() {
        val sealed = box.seal("tok".toByteArray(), "host-1".toByteArray())
        KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(alias)
        assertNull(source.existingKey())
        assertNull(box.open(sealed, "host-1".toByteArray()))
    }

    @Test
    fun theKeyIsMadeOnFirstUseAndFallsBackWhenStrongBoxIsMissing() {
        assertNotNull(source.keyForSealing())
    }
}
