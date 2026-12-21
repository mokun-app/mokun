package app.mokun.client.wire

import app.mokun.kit.link.CompanionEndpoints
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/** What the paired computer is. The wording ("Mac", "PC") is the screens' to format; it is not baked in here. */
public enum class HostKind(public val wire: String) {
    Mac("mac"),
    Pc("pc");

    public companion object {
        /** A runtime that predates the field is a Mac. */
        public fun of(wire: String?): HostKind = entries.firstOrNull { it.wire == wire } ?: Mac
    }
}

/** The answer of `GET /health`. */
public class Health internal constructor(
    public val kind: HostKind,
    /** The origins the host answers on, listed only to a paired device; null from an older host. */
    public val endpoints: List<String>?,
    /** As sent: judged by the protocol rule, which reads anything but a positive whole number as absent. */
    public val protocolVersion: JsonElement?,
) {
    public companion object {
        public fun parse(body: String): Health? {
            val obj = Wire.objectOf(body) ?: return null
            val endpoints = CompanionEndpoints.decodeHealth(body)
            return Health(HostKind.of(obj.string("host")), endpoints, obj["protocolVersion"])
        }
    }
}

/** The member of a reply the client reads as its own result object. */
public fun JsonObject.resultObject(): JsonObject? = this["result"] as? JsonObject
