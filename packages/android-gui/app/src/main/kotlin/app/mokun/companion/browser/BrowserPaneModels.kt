package app.mokun.companion.browser

import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.num
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import app.mokun.kit.browser.Rc
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/** One open tab of the computer's browser. */
data class BrowserTab(val id: String, val title: String, val url: String, val active: Boolean, val crashed: Boolean, val favicon: String?)

/** The dev-server task behind a failed address: its command, whether it runs, and the last output lines. Read only. */
data class BrowserDevTask(val taskId: String, val command: String, val running: Boolean, val exitCode: Int?, val signal: String?, val log: List<String>)

data class BrowserLoadError(val url: String, val message: String, val task: BrowserDevTask?)

data class BrowserLastAction(val actor: String, val label: String)

/** The active tab stopped at a certificate the computer does not trust; [canProceed] is false for one nobody may accept. */
data class BrowserCertificate(val host: String, val kind: Kind, val code: String, val canProceed: Boolean) {
    enum class Kind { Untrusted, Hostname, Expired, Other }
}

/** What the agent is about to do and where: areas in the page's CSS px, published before the action runs. */
data class AgentIntent(
    val seq: Long,
    val verb: Verb,
    val rect: Rc,
    val to: Rc?,
    val stepIndex: Int?,
    val stepTotal: Int?,
    val ageMs: Double,
    val tabId: String?,
) {
    enum class Verb { Click, Type, Hover, Drag, Scroll, Select }
}

/** A page's request of the browser's own interface (`browser-pane-prompts.ts`). */
data class BrowserPrompt(val id: String, val site: String, val kind: Kind) {
    sealed interface Kind {
        /** `alert`, `confirm` or `prompt`. */
        data class Dialog(val type: String, val message: String, val defaultValue: String) : Kind

        data class Select(val options: List<Option>, val selected: Int) : Kind

        data class Auth(val realm: String) : Kind

        /** A passkey or a file chooser: only the computer can answer. */
        data class ComputerOnly(val file: Boolean) : Kind
    }

    data class Option(val label: String, val disabled: Boolean)
}

/**
 * What a page shows and allows, as the computer reports it with every picture. Every part decodes leniently:
 * a reshaped field reads as absent and never costs the frame.
 */
data class BrowserPaneState(
    val url: String = "",
    val title: String = "",
    val loading: Boolean = false,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
    val viewportWidth: Double? = null,
    val viewportHeight: Double? = null,
    val tabs: List<BrowserTab> = emptyList(),
    val prompt: BrowserPrompt? = null,
    val lastAction: BrowserLastAction? = null,
    val agentActing: Boolean = false,
    val loadError: BrowserLoadError? = null,
    val certificate: BrowserCertificate? = null,
    /** Rises when the active tab's console or network log changes; null while it is empty. */
    val logRevision: Int? = null,
    val agentIntent: AgentIntent? = null,
    val userDriving: Boolean = false,
) {
    /** A new tab without a page: the pane shows its start page. */
    val isBlank: Boolean get() = (url.isBlank() || url.trim() == "about:blank") && !loading && loadError == null

    val activeTab: BrowserTab? get() = tabs.firstOrNull { it.active }
    val activeTabCrashed: Boolean get() = activeTab?.crashed == true
    val activeTabId: String? get() = activeTab?.id

    companion object {
        fun of(o: JsonObject?): BrowserPaneState? {
            o ?: return null
            val viewport = o.sub("viewport")
            return BrowserPaneState(
                url = o.str("url").orEmpty(),
                title = o.str("title").orEmpty(),
                loading = o.bool("loading") == true,
                canGoBack = o.bool("canGoBack") == true,
                canGoForward = o.bool("canGoForward") == true,
                viewportWidth = viewport?.num("width"),
                viewportHeight = viewport?.num("height"),
                tabs = o.items("tabs").mapNotNull(::tab),
                prompt = o.sub("prompt")?.let(::prompt),
                lastAction = o.sub("lastAction")?.let { a -> a.str("label")?.let { BrowserLastAction(a.str("actor").orEmpty(), it) } },
                agentActing = o.bool("agentActing") == true,
                loadError = o.sub("loadError")?.let(::loadError),
                certificate = o.sub("certificate")?.let(::certificate),
                logRevision = (o["logRevision"] as? JsonPrimitive)?.intOrNull,
                agentIntent = o.sub("agentIntent")?.let(::intent),
                userDriving = o.bool("userDriving") == true,
            )
        }

        private fun tab(o: JsonObject): BrowserTab? =
            o.str("id")?.let { BrowserTab(it, o.str("title").orEmpty(), o.str("url").orEmpty(), o.bool("active") == true, o.bool("crashed") == true, o.str("favicon")) }

        private fun loadError(o: JsonObject): BrowserLoadError? =
            o.str("message")?.let { BrowserLoadError(o.str("url").orEmpty(), it, o.sub("task")?.let(::task)) }

        private fun task(o: JsonObject): BrowserDevTask? {
            val command = o.str("command") ?: return null
            val log = (o["log"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content }
            return BrowserDevTask(o.str("taskId").orEmpty(), command, o.str("status") == "running", o.long("exitCode")?.toInt(), o.str("signal"), log)
        }

        private fun certificate(o: JsonObject): BrowserCertificate? {
            val host = o.str("host") ?: return null
            val kind = when (o.str("kind")) {
                "untrusted" -> BrowserCertificate.Kind.Untrusted
                "hostname" -> BrowserCertificate.Kind.Hostname
                "expired" -> BrowserCertificate.Kind.Expired
                else -> BrowserCertificate.Kind.Other
            }
            return BrowserCertificate(host, kind, o.str("code").orEmpty(), o.bool("canProceed") == true)
        }

        private fun region(o: JsonObject?): Rc? {
            o ?: return null
            return Rc(o.num("x") ?: return null, o.num("y") ?: return null, o.num("width") ?: return null, o.num("height") ?: return null)
        }

        private fun intent(o: JsonObject): AgentIntent? {
            val step = o.sub("step")
            val verb = when (o.str("verb")) {
                "click" -> AgentIntent.Verb.Click
                "type" -> AgentIntent.Verb.Type
                "drag" -> AgentIntent.Verb.Drag
                "scroll" -> AgentIntent.Verb.Scroll
                "select" -> AgentIntent.Verb.Select
                else -> AgentIntent.Verb.Hover
            }
            return AgentIntent(
                seq = o.long("seq") ?: return null, verb = verb, rect = region(o.sub("rect")) ?: return null, to = region(o.sub("to")),
                stepIndex = step?.long("index")?.toInt(), stepTotal = step?.long("total")?.toInt(), ageMs = o.num("ageMs") ?: 0.0, tabId = o.str("tabId"),
            )
        }

        private fun prompt(o: JsonObject): BrowserPrompt? {
            val id = o.str("id") ?: return null
            val kind: BrowserPrompt.Kind = when (val k = o.str("kind") ?: return null) {
                "dialog" -> BrowserPrompt.Kind.Dialog(o.str("dialog") ?: "alert", o.str("message").orEmpty(), o.str("defaultValue").orEmpty())
                "select" -> BrowserPrompt.Kind.Select(
                    o.items("options").map { BrowserPrompt.Option(it.str("label").orEmpty(), it.bool("disabled") == true) },
                    o.long("selected")?.toInt() ?: 0,
                )
                "auth" -> BrowserPrompt.Kind.Auth(o.str("realm").orEmpty())
                else -> BrowserPrompt.Kind.ComputerOnly(file = k == "file")
            }
            return BrowserPrompt(id, o.str("site").orEmpty(), kind)
        }
    }
}
