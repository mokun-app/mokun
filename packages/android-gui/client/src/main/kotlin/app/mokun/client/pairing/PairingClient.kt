package app.mokun.client.pairing

import app.mokun.client.connection.EndpointRace
import app.mokun.client.connection.LocalNetworkAccess
import app.mokun.client.connection.LocalNetworkStatus
import app.mokun.client.connection.Origins
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.client.net.execute
import app.mokun.client.wire.Wire
import app.mokun.client.wire.string
import app.mokun.kit.link.CompanionEndpoints
import app.mokun.kit.link.LocalNetworkHost
import app.mokun.kit.link.PairingPayload
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** What the computer handed this phone for a pairing code. The token is redacted in every printed form. */
public class RedeemedPairing(
    public val deviceId: String,
    public val token: DeviceToken,
    /** The origin the code was redeemed on; the saved host's address. */
    public val origin: String,
    public val alternateUrls: List<String>,
    public val fingerprint: String,
) {
    override fun toString(): String = "RedeemedPairing(deviceId=$deviceId, origin=$origin)"
}

/** Why a pairing did not go through; each has its own words and next step. */
public sealed interface PairingFailure {
    /** The link's own expiry has passed: create a new code on the computer. */
    public data object Expired : PairingFailure

    /** 401: the code is wrong, used already or expired (the computer does not say which). */
    public data object CodeRejected : PairingFailure

    /** 429: too many wrong codes from this address; wait a few minutes. */
    public data object Locked : PairingFailure

    /** No address in the link answered. */
    public data object Unreachable : PairingFailure

    /** An address answered with another certificate than the one in the link. */
    public data object CertificateMismatch : PairingFailure

    /** The system's local network permission is off and every address is a local one. */
    public data object LocalNetworkDenied : PairingFailure

    /** The computer answered, but not in a way this app reads. */
    public data class Unreadable(val status: Int) : PairingFailure
}

public sealed interface PairingResult {
    public data class Paired(val pairing: RedeemedPairing) : PairingResult

    public data class Failed(val failure: PairingFailure) : PairingResult
}

/**
 * The one-time exchange of a pairing code for this phone's own token. It runs on the pinned client
 * of the link's fingerprint: a look-alike or an interceptor never receives the code.
 *
 * The addresses of the link are probed with `OPTIONS /pair`, which needs no code, so an address that
 * loses the race spends none of the computer's failed-attempt budget.
 */
public class PairingClient(
    private val localNetwork: LocalNetworkAccess = LocalNetworkAccess.NotRequired,
    private val headers: ClientHeaders = ClientHeaders.system,
    private val config: PinnedHttpConfig = PinnedHttpConfig(),
    private val nowMillis: () -> Double = { System.currentTimeMillis().toDouble() },
) {
    public suspend fun redeem(payload: PairingPayload, deviceName: String): PairingResult {
        if (payload.isExpired(nowMillis())) return failed(PairingFailure.Expired)
        val candidates = CompanionEndpoints.candidates(payload.url, payload.alternateUrls, null)
        if (localNetwork.status() == LocalNetworkStatus.Denied && candidates.all { Origins.urlOf(it)?.host?.let(LocalNetworkHost::isLocal) ?: false }) {
            return failed(PairingFailure.LocalNetworkDenied)
        }
        val http = PinnedHttp(payload.fingerprint, { null }, headers, config)
        try {
            val pinRejected = AtomicBoolean(false)
            val origin = settle(http, candidates, pinRejected)
                ?: return failed(if (pinRejected.get()) PairingFailure.CertificateMismatch else PairingFailure.Unreachable)
            return post(http, origin, payload, deviceName)
        } finally {
            http.close()
        }
    }

    private suspend fun settle(http: PinnedHttp, candidates: List<String>, pinRejected: AtomicBoolean): String? {
        if (candidates.size == 1) return candidates.first()
        return EndpointRace.firstAnswering(candidates) { origin ->
            val url = Origins.urlOf(origin) ?: return@firstAnswering false
            val probe = Request.Builder().url(pairUrl(url)).method("OPTIONS", null).build()
            val call = http.api.newBuilder().callTimeout(EndpointRace.probeTimeout.inWholeMilliseconds, java.util.concurrent.TimeUnit.MILLISECONDS)
                .build().newCall(probe)
            when (val outcome = execute(call)) {
                is HttpOutcome.Answered -> true
                is HttpOutcome.NoAnswer -> {
                    if (outcome.cause == NoAnswerCause.PinRejected) pinRejected.set(true)
                    false
                }
            }
        }
    }

    private suspend fun post(http: PinnedHttp, origin: String, payload: PairingPayload, deviceName: String): PairingResult {
        val url = Origins.urlOf(origin) ?: return failed(PairingFailure.Unreachable)
        val body = buildJsonObject {
            put("code", payload.code)
            put("name", deviceName)
            put("platform", PLATFORM)
        }
        val request = Request.Builder().url(pairUrl(url)).post(body.toString().toRequestBody(JSON)).build()
        return when (val outcome = execute(http.api.newCall(request))) {
            is HttpOutcome.NoAnswer -> failed(
                if (outcome.cause == NoAnswerCause.PinRejected) PairingFailure.CertificateMismatch else PairingFailure.Unreachable,
            )
            is HttpOutcome.Answered -> when (outcome.status) {
                HTTP_OK -> redeemed(outcome.body, origin, payload) ?: failed(PairingFailure.Unreadable(outcome.status))
                HTTP_UNAUTHORIZED -> failed(PairingFailure.CodeRejected)
                HTTP_TOO_MANY -> failed(PairingFailure.Locked)
                else -> failed(PairingFailure.Unreadable(outcome.status))
            }
        }
    }

    private fun redeemed(body: String, origin: String, payload: PairingPayload): PairingResult? {
        val reply: JsonObject = Wire.objectOf(body) ?: return null
        val deviceId = reply.string("deviceId") ?: return null
        val token = reply.string("token")?.takeIf { it.isNotBlank() } ?: return null
        val others = CompanionEndpoints.alternates(payload.alternateUrls + payload.url, origin)
        return PairingResult.Paired(RedeemedPairing(deviceId, DeviceToken(token), origin, others, payload.fingerprint))
    }

    private fun pairUrl(origin: HttpUrl): HttpUrl = origin.newBuilder().addPathSegment("pair").build()

    private fun failed(failure: PairingFailure): PairingResult = PairingResult.Failed(failure)

    public companion object {
        /** What the computer's device list shows for this phone. */
        public const val PLATFORM: String = "android"
        private val JSON = "application/json".toMediaType()
        private const val HTTP_OK = 200
        private const val HTTP_UNAUTHORIZED = 401
        private const val HTTP_TOO_MANY = 429
    }
}
