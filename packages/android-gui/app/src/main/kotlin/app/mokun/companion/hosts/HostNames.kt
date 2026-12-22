package app.mokun.companion.hosts

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import java.net.URI

/** What a computer is called on screen: its own name, or "My Mac" / "My PC" while the name is only its address. */
internal object HostNames {
    private val addressLiteral = Regex("""^\d{1,3}(\.\d{1,3}){3}(:\d+)?$""")

    fun defaultName(context: Context, kind: HostKind): String =
        context.getString(R.string.hosts_default_name, context.getString(if (kind == HostKind.Pc) R.string.asks_host_pc else R.string.asks_host_mac))

    fun label(context: Context, host: SavedHost): String = label(host, { defaultName(context, it) })

    /**
     * A blank name, one that is the computer's address, or one of the two defaults (the kind is only known
     * after the first connection) reads as the default of the computer's real kind.
     */
    fun label(host: SavedHost, defaults: (HostKind) -> String): String {
        val name = host.name.trim()
        val isDefault = HostKind.entries.any { name == defaults(it) }
        return if (name.isEmpty() || isDefault || isAddress(name, host)) defaults(host.kind) else name
    }

    private fun isAddress(name: String, host: SavedHost): Boolean {
        if (addressLiteral.matches(name)) return true
        val origins = listOf(host.baseUrl) + host.alternateUrls
        return origins.any { origin ->
            val uri = runCatching { URI(origin) }.getOrNull()
            val bare = origin.substringAfter("://").trimEnd('/')
            val hostPart = uri?.host.orEmpty()
            name == origin || name == bare || (hostPart.isNotEmpty() && (name == hostPart || name == "[$hostPart]"))
        }
    }
}

/** [HostNames.label] for the host on screen. */
@Composable
internal fun SavedHost.friendlyName(): String {
    val context = LocalContext.current
    return HostNames.label(context, this)
}
