package app.mokun.companion.pairing

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.pairing.PairingClient
import app.mokun.client.pairing.PairingFailure
import app.mokun.client.store.AesGcmSecretBox
import app.mokun.client.store.AddOutcome
import app.mokun.client.store.HostStore
import app.mokun.client.store.KeySource
import app.mokun.client.store.TokenRead
import app.mokun.client.store.TokenVault
import app.mokun.companion.graph.PermissionSource
import app.mokun.testing.FakeGateway
import java.io.File
import java.net.URLEncoder
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout

/** The pairing flow end to end over the client's real pinned transport and the fake computer; only the clock, the permission and the key store are stand-ins. */
@OptIn(ExperimentalCoroutinesApi::class)
class PairingViewModelTest {
    private val dir: File = createTempDirectory("pairing-vm").toFile()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var data: DataStore<Preferences>
    private lateinit var store: HostStore
    private var ids = 0

    private val noPermissionNeeded = object : PermissionSource {
        override val exists = false
        override val granted = true
        override var asked = false
    }

    private val client = PairingClient(headers = object : ClientHeaders {
        override fun uiLocale(): String = "en-US"

        override fun timeZoneId(): String = "Europe/Berlin"
    })

    @BeforeTest
    fun setUp() {
        Dispatchers.setMain(Dispatchers.Unconfined)
        data = PreferenceDataStoreFactory.create(scope = scope) { File(dir, "hosts.preferences_pb") }
        val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        val source = object : KeySource {
            override fun keyForSealing(): SecretKey = key

            override fun existingKey(): SecretKey = key
        }
        store = HostStore(data, TokenVault(data, AesGcmSecretBox(source))) { "host-${++ids}" }
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
        scope.cancel()
        dir.deleteRecursively()
    }

    private fun link(gateway: FakeGateway, code: String = FakeGateway.DEFAULT_CODE, fp: String = gateway.fingerprint, exp: Long = System.currentTimeMillis() + 60_000): String {
        val origin = URLEncoder.encode(gateway.baseUrl.toString().trimEnd('/'), "UTF-8")
        return "mokun-companion://pair?url=$origin&code=$code&fp=$fp&exp=$exp"
    }

    private fun model(link: String, replacing: String? = null) =
        PairingViewModel(client, store, noPermissionNeeded, "Pixel test", replacing, initialLink = link)

    private fun PairingViewModel.settle(): PairingStep = runBlocking(Dispatchers.IO) {
        withTimeout(30.seconds) { step.first { it != PairingStep.Working && it != PairingStep.Entry } }
    }

    @Test
    fun `a good link pairs, saves the computer under the typed name and selects it`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val vm = model(link(gateway))
            vm.setName("  Studio Mac ")
            vm.confirm("Mac")
            assertEquals(PairingStep.Done, vm.settle())
            val saved = store.hosts.first().single()
            assertEquals("Studio Mac", saved.name)
            assertEquals(gateway.fingerprint, saved.fingerprint)
            assertEquals(saved.id, store.selectedId.first())
            assertEquals(FakeGateway.DEFAULT_TOKEN, (store.token(saved.id) as TokenRead.Present).token.reveal())
        }
    }

    @Test
    fun `a name left alone becomes the default the screen offers`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val vm = model(link(gateway))
            vm.confirm("Mac")
            assertEquals(PairingStep.Done, vm.settle())
            assertEquals("Mac", store.hosts.first().single().name)
        }
    }

    @Test
    fun `a wrong code fails without saving anything`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val vm = model(link(gateway, code = "000000"))
            vm.confirm("Mac")
            assertEquals(PairingFailure.CodeRejected, assertIs<PairingStep.Failed>(vm.settle()).failure)
            assertTrue(store.hosts.first().isEmpty())
        }
    }

    @Test
    fun `an expired link is refused on the form and sends nothing`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val vm = model(link(gateway, exp = System.currentTimeMillis() - 1))
            vm.confirm("Mac")
            assertEquals(LinkProblem.Expired, vm.form.value.problem)
            assertEquals(PairingStep.Entry, vm.step.value)
            assertTrue(gateway.requests.isEmpty())
        }
    }

    @Test
    fun `text that is no link is refused on the form`() {
        val vm = model("not a link at all")
        vm.confirm("Mac")
        assertEquals(LinkProblem.NotALink, vm.form.value.problem)
        vm.setLink("mokun-companion://pair?code=1")
        assertEquals(null, vm.form.value.problem)
    }

    @Test
    fun `a computer that does not answer is not reachable`() = runBlocking {
        val gateway = FakeGateway().start()
        val text = link(gateway)
        gateway.close()
        val vm = model(text)
        vm.confirm("Mac")
        assertEquals(PairingFailure.Unreachable, assertIs<PairingStep.Failed>(vm.settle()).failure)
        assertTrue(store.hosts.first().isEmpty())
    }

    @Test
    fun `another certificate than the link names is a mismatch and receives no code`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val vm = model(link(gateway, fp = "0".repeat(64)))
            vm.confirm("Mac")
            assertEquals(PairingFailure.CertificateMismatch, assertIs<PairingStep.Failed>(vm.settle()).failure)
            assertTrue(gateway.requests.none { it.method == "POST" })
        }
    }

    @Test
    fun `pairing again replaces the entry, keeps its id and its name`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val first = assertIs<AddOutcome.Saved>(store.add("Studio Mac", "https://10.0.0.2:8790", "ab".repeat(32), DeviceToken("old")))
            val vm = model(link(gateway), replacing = first.host.id)
            vm.setName("Something else")
            vm.confirm("Mac")
            assertEquals(PairingStep.Done, vm.settle())
            val all = store.hosts.first()
            assertEquals(1, all.size)
            assertEquals(first.host.id, all.single().id)
            assertEquals("Studio Mac", all.single().name)
            assertEquals(gateway.fingerprint, all.single().fingerprint)
            assertEquals(FakeGateway.DEFAULT_TOKEN, (store.token(first.host.id) as TokenRead.Present).token.reveal())
        }
    }

    @Test
    fun `a saved pairing names its computer, and the flow opens empty the next time`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val first = assertIs<AddOutcome.Saved>(store.add("Studio Mac", "https://10.0.0.2:8790", "ab".repeat(32), DeviceToken("old")))
            val paired = ArrayList<String>()
            val vm = PairingViewModel(client, store, noPermissionNeeded, "Pixel test", first.host.id, initialLink = link(gateway), onPaired = { paired += it })
            vm.confirm("Mac")
            assertEquals(PairingStep.Done, vm.settle())
            assertEquals(listOf(first.host.id), paired)
            vm.reset()
            assertEquals(PairingStep.Entry, vm.step.value)
            assertEquals(PairingForm(), vm.form.value)
        }
    }

    @Test
    fun `a used link is reported once, and back keeps what was typed`() = runBlocking {
        FakeGateway().start().use { gateway ->
            val used = ArrayList<String>()
            val text = link(gateway)
            val vm = PairingViewModel(client, store, noPermissionNeeded, "Pixel test", null, initialLink = text, onLinkUsed = { used += it })
            vm.setName("Studio")
            vm.confirm("Mac")
            vm.settle()
            assertEquals(listOf(text), used)
            vm.back()
            assertEquals("Studio", vm.form.value.name)
            assertEquals(text, vm.form.value.link)
        }
    }
}
