package app.mokun.companion.chat.transcript

import app.mokun.kit.policy.ChatFileLink

/** Where a tapped link in the transcript goes. */
internal sealed interface LinkRoute {
    /** A file of the chat: the file viewer. */
    data class ChatFile(val ref: String) : LinkRoute

    /** A page of the project's own dev server: the browser pane. */
    data class DevPage(val url: String) : LinkRoute

    /** Anything else: the system's browser or the app that handles the scheme. */
    data class External(val url: String) : LinkRoute

    companion object {
        private val devHosts = setOf("localhost", "127.0.0.1", "[::1]", "::1")

        /** Decided from the address's structure alone. [fileBase] is the chat's file base. */
        fun of(url: String, fileBase: String?): LinkRoute {
            val trimmed = url.trim()
            val scheme = trimmed.substringBefore(':', "").lowercase()
            val isWeb = scheme == "http" || scheme == "https"
            if (isWeb) return if (isDev(trimmed)) DevPage(trimmed) else External(trimmed)
            if (scheme.isNotEmpty() && scheme != "file" && trimmed.contains(':')) return External(trimmed)
            val ref = fileBase?.let { ChatFileLink.refForLink(trimmed, it) }
            return if (ref != null) ChatFile(ref) else External(trimmed)
        }

        private fun isDev(url: String): Boolean {
            val host = url.substringAfter("://").substringBefore('/').substringBefore('?').substringBeforeLast(':', url.substringAfter("://").substringBefore('/')).lowercase()
            val bare = host.removePrefix("[").removeSuffix("]")
            return host in devHosts || bare in devHosts || host.endsWith(".localhost")
        }
    }
}
