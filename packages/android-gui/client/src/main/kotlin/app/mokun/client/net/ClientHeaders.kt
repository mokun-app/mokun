package app.mokun.client.net

import app.mokun.kit.contracts.UiLocale
import java.util.Locale
import java.util.TimeZone

/** The values of the headers every request and every socket upgrade carries besides the token. */
public interface ClientHeaders {
    /** Catalog language of the runtime's display text (`en`, `de`, `zh-Hans` ...). */
    public fun uiLocale(): String

    /** IANA zone of the phone; the host reads it for times it writes into text. */
    public fun timeZoneId(): String

    public companion object {
        public const val TOKEN: String = "X-Mokun-Token"
        public const val TIME_ZONE: String = "X-Mokun-Time-Zone"
        public const val UI_LOCALE: String = UiLocale.HEADER

        /** The phone's current language and zone, resolved on every request so a change applies at once. */
        public val system: ClientHeaders = object : ClientHeaders {
            override fun uiLocale(): String = UiLocale.resolve(Locale.getDefault().toLanguageTag())

            override fun timeZoneId(): String = TimeZone.getDefault().id
        }
    }
}
