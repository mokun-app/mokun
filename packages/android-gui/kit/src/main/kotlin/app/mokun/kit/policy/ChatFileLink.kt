package app.mokun.kit.policy

import app.mokun.kit.link.parseUrl
import app.mokun.kit.link.percentDecode
import app.mokun.kit.markdown.trimSpacesAndBreaks
import java.text.Normalizer

/**
 * Where a file a chat names opens: the ref the runtime's artifact route serves for it. A relative path
 * resolves against a base ref (the chat's own folder `""`, a code chat's working folder `@fs/<root>`, or the
 * folder of the markdown file that links it). The runtime's preview gate decides what may load.
 */
public object ChatFileLink {
    private const val FS_AREA: String = "@fs"

    /** `@fs` plus the standardized absolute [path]. */
    public fun fileRef(path: String): String {
        val out = ArrayList<String>()
        for (segment in path.split('/')) {
            when (segment) {
                "", "." -> Unit
                ".." -> if (out.isNotEmpty()) out.removeAt(out.lastIndex)
                else -> out.add(segment)
            }
        }
        return "$FS_AREA/" + out.joinToString("/")
    }

    /** The ref of a `file:` link or of a link without a scheme; null for every other link and a bare anchor. */
    public fun refForLink(forLink: String, base: String): String? {
        val parts = parseUrl(forLink)
        if (parts != null) {
            if (parts.scheme.lowercase() == "file") return percentDecode(parts.path).takeIf { it.isNotEmpty() }?.let(::fileRef)
            return null
        }
        return refForPath(percentDecode(referencePath(forLink)), base)
    }

    /** The ref of a path a tool or a link names: absolute is `@fs/<path>`, relative sits under [base]. */
    public fun refForPath(forPath: String, base: String): String? {
        val path = forPath.trimSpacesAndBreaks()
        if (path.isEmpty()) return null
        if (path.startsWith("/")) return fileRef(path)
        val segments = base.split('/').filter { it.isNotEmpty() }.toMutableList()
        val floor = if (segments.firstOrNull() == FS_AREA) 1 else 0
        for (part in path.split('/').filter { it.isNotEmpty() && it != "." }) {
            if (part == "..") {
                if (segments.size <= floor) return null
                segments.removeAt(segments.lastIndex)
            } else {
                segments.add(part)
            }
        }
        return if (segments.size > floor) segments.joinToString("/") else null
    }

    /** An image or link address as markdown writes it: a `file:` URL, or a path (percent-encoded or not). */
    public fun refForAddress(forAddress: String, base: String): String? {
        if (forAddress.lowercase().startsWith("file:")) return refForLink(forAddress, base)
        if (parseUrl(forAddress) != null) return null
        return refForPath(removingPercentEncoding(forAddress) ?: forAddress, base)
    }

    /** A ref that names an absolute computer path (`@fs/<path>`) rather than one relative to the chat's folders. */
    public fun namesComputerPath(ref: String): Boolean = ref.split('/', limit = 2).first() == FS_AREA

    /** The folder of a ref: the base its own relative links resolve against. */
    public fun folder(ref: String): String {
        val trimmed = ref.trimEnd('/')
        if (trimmed.isEmpty()) return if (ref.isEmpty()) "" else "/"
        val slash = trimmed.lastIndexOf('/')
        if (slash < 0) return ""
        if (slash == 0) return "/"
        return trimmed.substring(0, slash).trimEnd('/').ifEmpty { "/" }
    }

    /** The base a chat's own paths resolve against: a code chat's working folder, else the chat's folder. */
    public fun chatBase(isCode: Boolean, workspaceRoot: String?): String {
        val root = workspaceRoot?.trimSpacesAndBreaks()
        return if (isCode && !root.isNullOrEmpty()) fileRef(root) else ""
    }

    /** A path a tool reported, as a link the chat's link route opens (`file:` when absolute, relative otherwise). */
    public fun link(forPath: String): String? {
        if (forPath.isEmpty()) return null
        if (forPath.startsWith("/")) return "file://" + encode(Normalizer.normalize(forPath, Normalizer.Form.NFD), absolute = true)
        return encode(forPath, absolute = false)
    }

    private const val PATH_SAFE = "!$&'()*+,-./;=@_~"

    private fun encode(text: String, absolute: Boolean): String {
        val out = StringBuilder()
        for (byte in text.toByteArray(Charsets.UTF_8)) {
            val c = (byte.toInt() and 0xff).toChar()
            val plain = c.code < 128 && (c.isLetterOrDigit() || c in PATH_SAFE || (absolute && c == ':'))
            if (plain) out.append(c) else out.append('%').append("%02X".format(byte.toInt() and 0xff))
        }
        return out.toString()
    }

    /** The path of a link without a scheme: no query, no fragment, no authority of a `//host` form. */
    private fun referencePath(raw: String): String {
        val noFragment = raw.substringBefore('#').substringBefore('?')
        if (!noFragment.startsWith("//")) return noFragment
        val rest = noFragment.substring(2)
        val slash = rest.indexOf('/')
        return if (slash < 0) "" else rest.substring(slash)
    }

    /** Percent-decoding that gives up (null) on a broken sequence or invalid UTF-8, like `removingPercentEncoding`. */
    private fun removingPercentEncoding(text: String): String? {
        if ('%' !in text) return text
        val bytes = java.io.ByteArrayOutputStream()
        var i = 0
        while (i < text.length) {
            val c = text[i]
            if (c == '%') {
                val hex = text.substring(i + 1, minOf(i + 3, text.length))
                if (hex.length < 2 || hex.any { Character.digit(it, 16) < 0 }) return null
                bytes.write(hex.toInt(16))
                i += 3
            } else {
                bytes.write(c.toString().toByteArray(Charsets.UTF_8))
                i += 1
            }
        }
        val decoder = Charsets.UTF_8.newDecoder()
        return runCatching { decoder.decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString() }.getOrNull()
    }
}
