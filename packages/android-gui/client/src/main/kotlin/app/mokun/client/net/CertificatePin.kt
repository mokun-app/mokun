package app.mokun.client.net

import java.net.Socket
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSession
import javax.net.ssl.X509ExtendedTrustManager

/**
 * The client trusts one certificate: the one whose SHA-256 the computer put in the pairing link. No
 * certificate authority is consulted, so a self-signed computer certificate works and a look-alike (or
 * an interceptor) does not.
 */
public object CertificatePin {
    /** Lowercase hex SHA-256 of a DER certificate: the form the pairing link carries. */
    public fun fingerprint(der: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(der).joinToString("") { "%02x".format(it) }

    /** True when [der] is the pinned certificate; the comparison does not stop at the first difference. */
    public fun matches(der: ByteArray, pinned: String?): Boolean {
        val wanted = pinned?.trim()?.lowercase()?.takeIf { it.isNotEmpty() } ?: return false
        return MessageDigest.isEqual(fingerprint(der).toByteArray(), wanted.toByteArray())
    }

    /** A usable pin: 64 hex digits. */
    public fun isWellFormed(pinned: String?): Boolean =
        pinned != null && pinned.length == FINGERPRINT_LENGTH && pinned.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }

    private const val FINGERPRINT_LENGTH = 64
}

/** Thrown by the trust check when the server's leaf is not the pinned one; found in a failure's cause chain. */
public class PinMismatchException : CertificateException("The certificate is not the pinned one")

/**
 * Accepts exactly the leaf whose fingerprint is pinned. Extending the extended trust manager keeps the
 * platform from wrapping it in its own chain, algorithm and host-name checks: a self-signed leaf without
 * a subject alternative name would fail every one of them.
 */
internal class PinnedTrustManager(private val pinned: String) : X509ExtendedTrustManager() {
    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = verify(chain)

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) = verify(chain)

    override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) = verify(chain)

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = refuseClients()

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, socket: Socket?) = refuseClients()

    override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?, engine: SSLEngine?) = refuseClients()

    override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()

    private fun verify(chain: Array<out X509Certificate>?) {
        val leaf = chain?.firstOrNull()
        if (leaf == null || !CertificatePin.matches(leaf.encoded, pinned)) {
            throw PinMismatchException()
        }
    }

    private fun refuseClients(): Nothing = throw CertificateException("Client certificates are not accepted")
}

/**
 * The host-name check of a pinned connection is the pin itself: the computer's certificate has no
 * subject alternative name, and the address in use (a LAN IP, a tailnet name) is not part of what the
 * user trusted. The leaf the session negotiated must be the pinned one.
 */
internal class PinnedHostnameVerifier(private val pinned: String) : HostnameVerifier {
    override fun verify(hostname: String?, session: SSLSession?): Boolean {
        val leaf = runCatching { session?.peerCertificates?.firstOrNull() }.getOrNull() ?: return false
        return CertificatePin.matches(leaf.encoded, pinned)
    }
}
