package app.mokun.companion.pairing

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.pairing.PairingClient
import app.mokun.client.pairing.PairingFailure
import app.mokun.client.pairing.PairingResult
import app.mokun.client.store.AddOutcome
import app.mokun.client.store.HostStore
import app.mokun.companion.graph.PermissionSource
import app.mokun.kit.link.LocalNetworkHost
import app.mokun.kit.link.PairingFacts
import app.mokun.kit.link.PairingPayload
import java.net.URI
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Why a typed or scanned text is not a pairing link. */
enum class LinkProblem { NotALink, Expired }

/** Where the pairing flow is. */
sealed interface PairingStep {
    /** Waiting for a link: the scanner, or the field for typing one. */
    data class Entry(val problem: LinkProblem? = null) : PairingStep

    /** A readable link: the address and certificate fingerprint to check against the computer's screen. */
    data class Confirm(val facts: PairingFacts) : PairingStep

    /** The local network permission stands between the phone and this computer. */
    data class LocalNetwork(val denied: Boolean) : PairingStep

    data object Working : PairingStep

    data class Failed(val failure: PairingFailure) : PairingStep

    /** The key store refused to keep the token. */
    data object KeystoreRefused : PairingStep

    data object Done : PairingStep
}

/** The pairing of this phone with a computer: link in, confirmation, redeem, saved. */
class PairingViewModel(
    private val pairing: PairingClient,
    private val store: HostStore,
    private val permission: PermissionSource,
    private val deviceName: String,
    private val replacing: String?,
    private val nowMillis: () -> Double = { System.currentTimeMillis().toDouble() },
    private val initialLink: String? = null,
    /** Told which opened link has done its work, so it is not taken for a new request later. */
    private val onLinkUsed: (String) -> Unit = {},
) : ViewModel() {
    private val _step = MutableStateFlow<PairingStep>(PairingStep.Entry())
    val step: StateFlow<PairingStep> = _step.asStateFlow()
    private var payload: PairingPayload? = null

    init {
        if (initialLink != null) submit(initialLink)
    }

    /** A scanned, pasted or opened link. */
    fun submit(text: String) {
        val parsed = PairingPayload.parse(text)
        val facts = PairingFacts.of(text)
        _step.value = when {
            parsed == null || facts == null -> PairingStep.Entry(LinkProblem.NotALink)
            parsed.isExpired(nowMillis()) -> PairingStep.Entry(LinkProblem.Expired)
            else -> {
                payload = parsed
                PairingStep.Confirm(facts)
            }
        }
    }

    /** The person confirmed the address and fingerprint. */
    fun confirm() {
        val link = payload ?: return
        if (needsLocalNetwork(link) && permission.exists && !permission.granted) {
            _step.value = PairingStep.LocalNetwork(denied = permission.asked)
            return
        }
        redeem(link)
    }

    /** The system prompt was answered (or was not shown); the permission is read again. */
    fun permissionAnswered() {
        permission.asked = true
        if (permission.granted) payload?.let(::redeem) else _step.value = PairingStep.LocalNetwork(denied = true)
    }

    fun back() {
        payload = null
        _step.value = PairingStep.Entry()
    }

    private fun redeem(link: PairingPayload) {
        _step.value = PairingStep.Working
        viewModelScope.launch {
            _step.value = when (val result = pairing.redeem(link, deviceName)) {
                is PairingResult.Failed -> PairingStep.Failed(result.failure)
                is PairingResult.Paired -> save(result)
            }
        }
    }

    private suspend fun save(result: PairingResult.Paired): PairingStep {
        val got = result.pairing
        val name = payload?.let { runCatching { URI(it.url).host }.getOrNull() } ?: got.origin
        val outcome = store.add(name, got.origin, got.fingerprint, got.token, alternateUrls = got.alternateUrls, replacing = replacing)
        if (outcome !is AddOutcome.Saved) return PairingStep.KeystoreRefused
        initialLink?.let(onLinkUsed)
        return PairingStep.Done
    }

    private fun needsLocalNetwork(link: PairingPayload): Boolean =
        (listOf(link.url) + link.alternateUrls).all { origin -> runCatching { URI(origin).host }.getOrNull()?.let(LocalNetworkHost::isLocal) ?: false }
}
