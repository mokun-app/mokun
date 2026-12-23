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
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Why a typed or scanned text is not a pairing link. */
enum class LinkProblem { NotALink, Expired }

/** What the form holds: the link as typed, scanned or opened, the name once the person changed it, and what is wrong with the link. */
data class PairingForm(val link: String = "", val name: String? = null, val problem: LinkProblem? = null) {
    /** The address and fingerprint of a readable link, shown before anything is sent. */
    val facts: PairingFacts? get() = PairingFacts.of(link)
}

/** Where the pairing flow is. */
sealed interface PairingStep {
    /** The form: name, link and the way to scan one. */
    data object Entry : PairingStep

    /** The local network permission stands between the phone and this computer. */
    data class LocalNetwork(val denied: Boolean) : PairingStep

    data object Working : PairingStep

    data class Failed(val failure: PairingFailure) : PairingStep

    /** The key store refused to keep the token. */
    data object KeystoreRefused : PairingStep

    data object Done : PairingStep
}

/** The pairing of this phone with a computer: link and name in, redeem, saved. */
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
    /** Told which computer was just saved, so a session built from its old entry ends. */
    private val onPaired: (hostId: String) -> Unit = {},
) : ViewModel() {
    private val _step = MutableStateFlow<PairingStep>(PairingStep.Entry)
    val step: StateFlow<PairingStep> = _step.asStateFlow()
    private val _form = MutableStateFlow(PairingForm(link = initialLink.orEmpty()))
    val form: StateFlow<PairingForm> = _form.asStateFlow()
    private var payload: PairingPayload? = null
    private var chosenName: String = ""

    /** A typed, pasted, scanned or opened link. */
    fun setLink(text: String) {
        _form.update { it.copy(link = text.trim(), problem = null) }
    }

    fun useDifferentLink() = setLink("")

    /** The name the person typed; null until they change it, so the default follows the computer's kind. */
    fun setName(text: String) {
        _form.update { it.copy(name = text) }
    }

    /** The person pressed Pair. [defaultName] is what the computer is called when the name field was left alone. */
    fun confirm(defaultName: String) {
        val text = _form.value.link
        val parsed = PairingPayload.parse(text)
        val problem = when {
            parsed == null || PairingFacts.of(text) == null -> LinkProblem.NotALink
            parsed.isExpired(nowMillis()) -> LinkProblem.Expired
            else -> null
        }
        if (problem != null || parsed == null) {
            _form.update { it.copy(problem = problem) }
            return
        }
        payload = parsed
        chosenName = _form.value.name?.trim().orEmpty().ifEmpty { defaultName }
        if (needsLocalNetwork(parsed) && permission.exists && !permission.granted) {
            _step.value = PairingStep.LocalNetwork(denied = permission.asked)
            return
        }
        redeem(parsed)
    }

    /** The system prompt was answered (or was not shown); the permission is read again. */
    fun permissionAnswered() {
        permission.asked = true
        if (permission.granted) payload?.let(::redeem) else _step.value = PairingStep.LocalNetwork(denied = true)
    }

    /** Back to the form, which keeps what was typed. */
    fun back() {
        payload = null
        _step.value = PairingStep.Entry
    }

    /** A finished pairing leaves nothing behind for the next time the flow opens. */
    fun reset() {
        payload = null
        _form.value = PairingForm()
        _step.value = PairingStep.Entry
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
        val outcome = store.add(chosenName, got.origin, got.fingerprint, got.token, alternateUrls = got.alternateUrls, replacing = replacing)
        if (outcome !is AddOutcome.Saved) return PairingStep.KeystoreRefused
        initialLink?.let(onLinkUsed)
        onPaired(outcome.host.id)
        return PairingStep.Done
    }

    private fun needsLocalNetwork(link: PairingPayload): Boolean =
        (listOf(link.url) + link.alternateUrls).all { origin -> runCatching { URI(origin).host }.getOrNull()?.let(LocalNetworkHost::isLocal) ?: false }
}
