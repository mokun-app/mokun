package app.mokun.companion.pairing

import androidx.test.core.app.ApplicationProvider
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class UsedPairingLinkTest {
    @Test
    fun `only the link the phone paired with counts as used, also after a restart`() {
        val first = UsedPairingLink(ApplicationProvider.getApplicationContext<android.content.Context>())
        assertFalse(first.isUsed("mokun-companion://pair?code=one"))
        first.mark("mokun-companion://pair?code=one")
        val later = UsedPairingLink(ApplicationProvider.getApplicationContext<android.content.Context>())
        assertTrue(later.isUsed("mokun-companion://pair?code=one"))
        assertFalse(later.isUsed("mokun-companion://pair?code=two"))
    }
}
