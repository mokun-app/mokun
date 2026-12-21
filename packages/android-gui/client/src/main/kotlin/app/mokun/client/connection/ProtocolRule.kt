package app.mokun.client.connection

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * What the protocol numbers of the app and of the computer mean for the user. Store releases run at
 * their own pace, so a gap is normal and reads as an instruction, not as a failure. The number is
 * advice; the token is the gate: anything but a positive whole number never blocks.
 */
public enum class ProtocolOutcome {
    Connect,

    /** The computer is newer: the app is the old side. */
    UpdateApp,

    /** The computer is older: update Mokun on the computer. */
    UpdateHost,
}

public object ProtocolRule {
    public fun judge(appVersion: Int, host: JsonElement?): ProtocolOutcome {
        val hostVersion = wholeNumber(host) ?: return ProtocolOutcome.Connect
        return when {
            hostVersion == appVersion.toLong() -> ProtocolOutcome.Connect
            hostVersion > appVersion -> ProtocolOutcome.UpdateApp
            else -> ProtocolOutcome.UpdateHost
        }
    }

    private fun wholeNumber(element: JsonElement?): Long? {
        val primitive = element as? JsonPrimitive ?: return null
        if (element is JsonNull || primitive.isString) return null
        return primitive.longOrNull?.takeIf { it > 0 }
    }
}
