package app.mokun.kit.policy

import app.mokun.kit.link.LocalNetworkHost
import app.mokun.kit.link.parseUrl
import app.mokun.kit.link.percentDecode
import app.mokun.kit.link.policyHost
import app.mokun.kit.link.schemePattern

/** Where a markdown image address came from. */
public enum class ImageOrigin {
    /** Assistant or tool text: the address can carry data that a fetch on render would send out without a click. */
    ModelText,

    /** Content the person wrote or chose. */
    Person,
}

public object RemoteImagePolicy {
    /** Whether an image address may be fetched without the person asking. */
    public fun autoLoad(raw: String, origin: ImageOrigin): Boolean = !isRemote(raw) || origin == ImageOrigin.Person

    public fun isRemote(raw: String): Boolean {
        val scheme = parseUrl(raw)?.scheme?.lowercase() ?: return false
        return scheme == "http" || scheme == "https"
    }

    /** The host shown on the placeholder, without credentials, path or query. */
    public fun hostLabel(raw: String): String {
        val parts = parseUrl(if (raw.startsWith("//")) "x:$raw" else raw) ?: return ""
        return parts.host?.let(::percentDecode).orEmpty()
    }
}

/** How the app-wide open-link handler treats an address a view did not route itself. */
public enum class AppOpenRoute {
    RevealFile, AgentLink, System, Refuse;

    public companion object {
        /** Schemes a phone hands to the system. */
        private val phoneSchemes = setOf("http", "https", "mailto", "tel")

        /**
         * Whether a phone can open a link in rendered text; a link it cannot open reads as plain text. A
         * `file:` address or a relative path opens in the app's file preview. A source number (`[n]`) names a
         * web source: behind it, a file is a computer's reference, not a document.
         */
        public fun opensOnPhone(url: String, isSourceNumber: Boolean): Boolean {
            if (schemePattern.find(url) == null) return !isSourceNumber && url.substringBefore('#').substringBefore('?').isNotEmpty()
            return when (decide(url, phoneSchemes)) {
                System -> true
                RevealFile -> !isSourceNumber
                AgentLink, Refuse -> false
            }
        }

        public fun decide(url: String, externalSchemes: Set<String>): AppOpenRoute {
            val scheme = parseUrl(url)?.scheme?.lowercase() ?: return Refuse
            return when {
                scheme == "file" -> RevealFile
                scheme == "mokun" -> AgentLink
                scheme in externalSchemes -> System
                else -> Refuse
            }
        }
    }
}

/** How a view's `ui/open-link` request is handled. */
public sealed interface McpAppOpenLink {
    public data object Refuse : McpAppOpenLink
    public data class Open(val url: String) : McpAppOpenLink
    public data class Confirm(val url: String) : McpAppOpenLink

    public companion object {
        public fun decide(raw: String, activated: Boolean): McpAppOpenLink {
            val parts = parseUrl(raw) ?: return Refuse
            val scheme = parts.scheme.lowercase()
            if (scheme != "http" && scheme != "https") return Refuse
            val host = parts.policyHost() ?: return Refuse
            if (host.isEmpty() || LocalNetworkHost.isLocal(host)) return Refuse
            return when (val open = ArtifactLinkRule.pageRequestedOpen(raw, activated)) {
                is PageOpen.Open -> Open(open.url)
                is PageOpen.Confirm -> Confirm(open.url)
            }
        }
    }
}
