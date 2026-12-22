package app.mokun.companion.offline

import androidx.work.NetworkType
import app.mokun.kit.offline.OfflinePrefetch
import java.util.concurrent.TimeUnit
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class OfflineRefreshWorkTest {
    @Test
    fun `the refresh runs about every half hour on an unmetered network with a battery that is not low`() {
        val spec = OfflineRefreshWork.request().workSpec
        assertEquals(TimeUnit.MINUTES.toMillis(OfflinePrefetch.REFRESH_MINUTES), spec.intervalDuration)
        assertEquals(NetworkType.UNMETERED, spec.constraints.requiredNetworkType)
        assertTrue(spec.constraints.requiresBatteryNotLow())
        assertTrue(!spec.constraints.requiresCharging())
    }
}
