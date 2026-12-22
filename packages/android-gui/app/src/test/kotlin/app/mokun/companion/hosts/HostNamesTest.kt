package app.mokun.companion.hosts

import app.mokun.client.store.SavedHost
import app.mokun.client.wire.HostKind
import kotlin.test.assertEquals
import org.junit.Test

class HostNamesTest {
    private val defaults = { kind: HostKind -> if (kind == HostKind.Pc) "My PC" else "My Mac" }

    private fun host(name: String, kind: HostKind = HostKind.Mac, url: String = "https://192.168.1.20:8790", alternates: List<String> = emptyList()) =
        SavedHost(id = "h", name = name, baseUrl = url, kind = kind, alternateUrls = alternates)

    @Test
    fun `a name that is only the address reads as the friendly default`() {
        assertEquals("My Mac", HostNames.label(host("192.168.1.20"), defaults))
        assertEquals("My Mac", HostNames.label(host("192.168.1.20:8790"), defaults))
        assertEquals("My PC", HostNames.label(host("studio.lan", HostKind.Pc, "https://studio.lan:8443"), defaults))
        assertEquals("My Mac", HostNames.label(host("100.64.0.9", alternates = listOf("https://100.64.0.9:8790")), defaults))
        assertEquals("My Mac", HostNames.label(host("  "), defaults))
    }

    @Test
    fun `a name the person chose stays`() {
        assertEquals("Studio", HostNames.label(host("Studio"), defaults))
    }

    @Test
    fun `a default name follows the kind the computer turned out to be`() {
        assertEquals("My PC", HostNames.label(host("My Mac", HostKind.Pc), defaults))
    }
}
