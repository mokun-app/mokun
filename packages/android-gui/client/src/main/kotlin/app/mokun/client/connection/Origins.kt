package app.mokun.client.connection

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Turning an origin string into a URL; which origins there are, and in what order, is the kit's (`CompanionEndpoints`). */
public object Origins {
    /** The URL of a saved base address; null when it is not a usable https URL. */
    public fun urlOf(origin: String): HttpUrl? = origin.toHttpUrlOrNull()?.takeIf { it.isHttps }

    /** A bare address typed or scanned becomes an https URL without a trailing slash. */
    public fun normalize(raw: String): String {
        var url = raw.trim()
        if ("://" !in url) url = "https://$url"
        return url.trimEnd('/')
    }

}
