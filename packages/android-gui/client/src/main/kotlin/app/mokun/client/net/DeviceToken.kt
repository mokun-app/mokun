package app.mokun.client.net

/**
 * This phone's token for one computer. It is only ever read through [reveal], at the one place a
 * header is built; every other way of turning it into text prints a placeholder, so a log line, an
 * exception message or a debugger view of a request never carries it.
 */
public class DeviceToken(private val value: String) {
    public fun reveal(): String = value

    public val isBlank: Boolean get() = value.isBlank()

    override fun toString(): String = "DeviceToken(redacted)"

    override fun equals(other: Any?): Boolean = other is DeviceToken && other.value == value

    override fun hashCode(): Int = value.hashCode()
}
