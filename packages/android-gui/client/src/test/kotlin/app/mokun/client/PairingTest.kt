package app.mokun.client

import app.mokun.client.pairing.HostSignOut
import app.mokun.client.pairing.PairingClient
import app.mokun.client.pairing.PairingFailure
import app.mokun.client.pairing.PairingResult
import app.mokun.client.pairing.SignOutOutcome
import app.mokun.client.store.AddOutcome
import app.mokun.client.store.AesGcmSecretBox
import app.mokun.client.store.HostStore
import app.mokun.client.store.KeySource
import app.mokun.client.store.TokenRead
import app.mokun.client.store.TokenVault
import app.mokun.client.net.DeviceToken
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import app.mokun.kit.link.PairingPayload
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import java.net.URLEncoder
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.first

class PairingTest {
    private fun link(gateway: FakeGateway, code: String = FakeGateway.DEFAULT_CODE, fp: String = gateway.fingerprint, exp: Long = System.currentTimeMillis() + 60_000, alternates: List<String> = emptyList()): PairingPayload {
        val origin = gateway.baseUrl.toString().trimEnd('/')
        val alts = alternates.joinToString("") { "&alt=" + URLEncoder.encode(it, "UTF-8") }
        return assertNotNull(PairingPayload.parse("mokun-companion://pair?url=${URLEncoder.encode(origin, "UTF-8")}&code=$code&fp=$fp&exp=$exp$alts"))
    }

    private fun redeem(payload: PairingPayload): PairingResult = blocking { PairingClient(headers = testHeaders).redeem(payload, "Pixel test") }

    private fun failure(result: PairingResult): PairingFailure = assertIs<PairingResult.Failed>(result).failure

    @Test
    fun `a good code is exchanged for a token and the phone says it is an android one`() {
        FakeGateway().start().use { gateway ->
            val paired = assertIs<PairingResult.Paired>(redeem(link(gateway))).pairing
            assertEquals("device-1", paired.deviceId)
            assertEquals(FakeGateway.DEFAULT_TOKEN, paired.token.reveal())
            val body = gateway.requests.last { it.method == "POST" }.body!!.utf8()
            assertTrue("\"platform\":\"android\"" in body, body)
            assertTrue("\"name\":\"Pixel test\"" in body)
        }
    }

    @Test
    fun `a wrong code is rejected`() {
        FakeGateway().start().use { gateway ->
            assertEquals(PairingFailure.CodeRejected, failure(redeem(link(gateway, code = "000000"))))
        }
    }

    @Test
    fun `a lockout is told apart from a wrong code`() {
        FakeGateway().start().use { gateway ->
            gateway.onRoute("POST /pair") { GatewayReply.Raw(429) }
            assertEquals(PairingFailure.Locked, failure(redeem(link(gateway))))
        }
    }

    @Test
    fun `an expired link sends nothing`() {
        FakeGateway().start().use { gateway ->
            assertEquals(PairingFailure.Expired, failure(redeem(link(gateway, exp = System.currentTimeMillis() - 1))))
            assertTrue(gateway.requests.isEmpty())
        }
    }

    @Test
    fun `nobody listening is unreachable`() {
        val gateway = FakeGateway().start()
        val payload = link(gateway)
        gateway.close()
        assertEquals(PairingFailure.Unreachable, failure(redeem(payload)))
    }

    @Test
    fun `another certificate than the link's receives no code`() {
        FakeGateway().start().use { gateway ->
            val other = "0".repeat(64)
            assertEquals(PairingFailure.CertificateMismatch, failure(redeem(link(gateway, fp = other))))
            assertTrue(gateway.requests.none { it.method == "POST" }, "the code never leaves for a host that is not the pinned one")
        }
    }

    @Test
    fun `with several addresses the one that answers is used and no code is spent on the others`() {
        FakeGateway().start().use { gateway ->
            val dead = "https://127.0.0.1:9"
            val paired = assertIs<PairingResult.Paired>(redeem(link(gateway, alternates = listOf(dead)))).pairing
            assertEquals(gateway.baseUrl.toString().trimEnd('/'), paired.origin)
            assertEquals(1, gateway.requests.count { it.method == "POST" })
            assertTrue(gateway.requests.any { it.method == "OPTIONS" })
        }
    }

    private fun vault(scope: Scope, key: SecretKey? = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()): Pair<HostStore, TokenVault> {
        val data = memoryStore(scope.scope)
        val source = object : KeySource {
            override fun keyForSealing(): SecretKey = key!!

            override fun existingKey(): SecretKey? = key
        }
        val vault = TokenVault(data, AesGcmSecretBox(source))
        var n = 0
        return HostStore(data, vault) { "host-${++n}" } to vault
    }

    @Test
    fun `pairing the same computer again replaces its entry and keeps the id`() {
        Scope().use { scope ->
            val (store, _) = vault(scope)
            blocking {
                val first = assertIs<AddOutcome.Saved>(store.add("Mac", "https://10.0.0.2:8790", "ab".repeat(32), DeviceToken("t1")))
                val again = assertIs<AddOutcome.Saved>(store.add("Mac renamed", "https://10.0.0.9:8790", "AB".repeat(32), DeviceToken("t2"), alternateUrls = listOf("https://mac.local:8790")))
                assertTrue(again.replaced)
                assertEquals(first.host.id, again.host.id)
                assertEquals(1, store.hosts.first().size)
                assertEquals("https://10.0.0.9:8790", store.hosts.first().single().baseUrl)
                assertEquals("t2", (store.token(first.host.id) as TokenRead.Present).token.reveal())
            }
        }
    }

    @Test
    fun `another computer is another entry`() {
        Scope().use { scope ->
            val (store, _) = vault(scope)
            blocking {
                store.add("Mac", "https://10.0.0.2:8790", "ab".repeat(32), DeviceToken("t1"))
                store.add("PC", "https://10.0.0.3:8790", "cd".repeat(32), DeviceToken("t2"))
                assertEquals(2, store.hosts.first().size)
            }
        }
    }

    @Test
    fun `the token is stored sealed and a lost key reads as pair again`() {
        Scope().use { scope ->
            val data = memoryStore(scope.scope)
            var key: SecretKey? = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
            val source = object : KeySource {
                override fun keyForSealing(): SecretKey = key!!

                override fun existingKey(): SecretKey? = key
            }
            val store = HostStore(data, TokenVault(data, AesGcmSecretBox(source))) { "h" }
            blocking {
                store.add("Mac", "https://10.0.0.2:8790", "ab".repeat(32), DeviceToken("secret-token-value"))
                val stored = data.data.first().asMap().values.joinToString { it.toString() }
                assertFalse("secret-token-value" in stored, "the data store never holds the token in the clear")
                assertIs<TokenRead.Present>(store.token("h"))
                key = null
                assertEquals(TokenRead.Lost, store.token("h"))
                key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
                assertEquals(TokenRead.Lost, store.token("h"), "a new key does not open the old ciphertext")
            }
        }
    }

    @Test
    fun `a token sealed for one host does not open in another host's slot`() {
        Scope().use { scope ->
            val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
            val data = memoryStore(scope.scope)
            val vault = TokenVault(data, AesGcmSecretBox(object : KeySource {
                override fun keyForSealing(): SecretKey = key

                override fun existingKey(): SecretKey = key
            }))
            blocking {
                vault.put("a", DeviceToken("token-of-a"))
                val sealed = data.data.first()[stringPreferencesKey("token.a")]!!
                data.edit { it[stringPreferencesKey("token.b")] = sealed }
                assertIs<TokenRead.Present>(vault.read("a"))
                assertEquals(TokenRead.Lost, vault.read("b"))
            }
        }
    }

    @Test
    fun `an unreadable host entry costs that entry and not the list`() {
        Scope().use { scope ->
            val data = memoryStore(scope.scope)
            val store = HostStore(data, TokenVault(data, AesGcmSecretBox(object : KeySource {
                override fun keyForSealing(): SecretKey = error("unused")

                override fun existingKey(): SecretKey? = null
            })))
            blocking {
                data.edit {
                    it[stringPreferencesKey("hosts")] = """[{"id":"a","name":"Kept","baseUrl":"https://10.0.0.2:8790","fingerprint":"ab"},5,{"name":"no id"},{"id":"c","kind":"from-the-future","name":"Odd","baseUrl":"https://10.0.0.3:8790"}]"""
                }
                assertEquals(listOf("a", "c"), store.hosts.first().map { it.id })
            }
        }
    }

    @Test
    fun `signing out tells the computer and forgets the host`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val (store, _) = vault(scope)
            blocking {
                val saved = assertIs<AddOutcome.Saved>(store.add("Mac", gateway.baseUrl.toString().trimEnd('/'), gateway.fingerprint, DeviceToken(FakeGateway.DEFAULT_TOKEN))).host
                val outcome = HostSignOut(Contracts.lanes, testHeaders).leave(store, saved)
                assertEquals(SignOutOutcome.Revoked, outcome)
                assertEquals(1, gateway.actionsNamed("revokeOwnDevice").size)
                assertTrue(store.hosts.first().isEmpty())
                assertEquals(TokenRead.Lost, store.token(saved.id))
            }
        } }
    }

    @Test
    fun `signing out forgets the host even when the computer does not answer`() {
        val gateway = FakeGateway().start()
        Scope().use { scope ->
            val (store, _) = vault(scope)
            blocking {
                val saved = assertIs<AddOutcome.Saved>(store.add("Mac", gateway.baseUrl.toString().trimEnd('/'), gateway.fingerprint, DeviceToken(FakeGateway.DEFAULT_TOKEN))).host
                gateway.close()
                val outcome = HostSignOut(Contracts.lanes, testHeaders).leave(store, saved)
                assertEquals(SignOutOutcome.NotConfirmed, outcome)
                assertTrue(store.hosts.first().isEmpty())
            }
        }
    }
}
