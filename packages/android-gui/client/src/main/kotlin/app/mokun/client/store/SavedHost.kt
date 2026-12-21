package app.mokun.client.store

import app.mokun.client.wire.HostKind
import kotlinx.serialization.Serializable

/**
 * One paired computer. The token is not here: it lives encrypted beside the host (see [HostStore]),
 * and nothing that prints a host can print it.
 */
@Serializable
public data class SavedHost(
    val id: String,
    val name: String,
    /** `https://192.168.1.20:8790`: the address it was paired on, no trailing slash. */
    val baseUrl: String,
    /** SHA-256 of the computer's certificate, lowercase hex, pinned for every connection. Null on an entry saved before pinning. */
    val fingerprint: String? = null,
    val kind: HostKind = HostKind.Mac,
    /** Other origins the same computer answers on (tailnet, name); [baseUrl] is the one it was paired on. */
    val alternateUrls: List<String> = emptyList(),
) {
    /** An entry without a pin, or on plain http, cannot connect: it has to be paired again. */
    public val needsPairing: Boolean get() = fingerprint.isNullOrEmpty() || !baseUrl.trim().lowercase().startsWith("https://")
}
