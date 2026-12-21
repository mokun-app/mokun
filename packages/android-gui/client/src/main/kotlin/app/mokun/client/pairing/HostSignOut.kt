package app.mokun.client.pairing

import app.mokun.client.api.CompanionActions
import app.mokun.client.api.MethodLanes
import app.mokun.client.connection.Origins
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.client.store.HostStore
import app.mokun.client.store.SavedHost
import app.mokun.client.store.TokenRead
import okhttp3.HttpUrl

/** What the computer said to this phone's sign-out. Local deletion happens either way. */
public enum class SignOutOutcome {
    /** The computer revoked this phone's token. */
    Revoked,

    /** The computer did not answer or refused (offline, token already gone, an older computer without the method). */
    NotConfirmed,
}

/**
 * Tells the computer this phone is leaving (`revokeOwnDevice`: the identity is the token, never a
 * parameter), so the token stops working there too. A phone that cannot reach the computer still
 * forgets it, and the caller says so: the computer's own device list is where the entry is then removed.
 */
public class HostSignOut(
    private val lanes: MethodLanes,
    private val headers: ClientHeaders = ClientHeaders.system,
    private val config: PinnedHttpConfig = PinnedHttpConfig(),
) {
    /** Signs out over a connection that is up; [actions] belongs to the host being removed. */
    public suspend fun revoke(actions: CompanionActions): SignOutOutcome = outcomeOf(actions)

    /** Signs out of a host that has no connection running, trying its saved origins in order. */
    public suspend fun revoke(host: SavedHost, token: DeviceToken, origins: List<String>): SignOutOutcome {
        val pin = host.fingerprint ?: return SignOutOutcome.NotConfirmed
        for (origin in origins) {
            val base = Origins.urlOf(origin) ?: continue
            val http = PinnedHttp(pin, { token }, headers, config)
            try {
                if (outcomeOf(actions(http, base)) == SignOutOutcome.Revoked) return SignOutOutcome.Revoked
            } finally {
                http.close()
            }
        }
        return SignOutOutcome.NotConfirmed
    }

    /**
     * Signs out and forgets the host on this phone, whatever the computer answered: a phone that
     * cannot reach it still leaves, and the outcome says whether the computer knows.
     */
    public suspend fun leave(store: HostStore, host: SavedHost): SignOutOutcome {
        val outcome = when (val token = store.token(host.id)) {
            is TokenRead.Present -> revoke(host, token.token, listOf(host.baseUrl) + host.alternateUrls)
            TokenRead.Lost -> SignOutOutcome.NotConfirmed
        }
        store.remove(host.id)
        return outcome
    }

    private fun actions(http: PinnedHttp, base: HttpUrl) = CompanionActions(http, { base }, lanes, { null })

    private suspend fun outcomeOf(actions: CompanionActions): SignOutOutcome {
        val reply = actions.call(METHOD)
        return if ((reply as? app.mokun.client.api.ActionReply.Answered)?.isOk == true) SignOutOutcome.Revoked else SignOutOutcome.NotConfirmed
    }

    public companion object {
        public const val METHOD: String = "revokeOwnDevice"
    }
}
