import CryptoKit
import Foundation
import Security

/// The Companion trusts one certificate: the one whose SHA-256 the Mac put in
/// the pairing QR. No certificate authority is consulted, so a self-signed
/// Mac certificate works and a look-alike (or an interceptor) does not.
enum CertificatePin {
    /// Lowercase hex SHA-256 of a DER certificate: the form the pairing link carries.
    static func fingerprint(ofDER der: Data) -> String {
        SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined()
    }

    static func matches(certificateDER der: Data, pinned: String?) -> Bool {
        guard let pinned, !pinned.isEmpty else { return false }
        return fingerprint(ofDER: der) == pinned.lowercased()
    }

    static func accepts(trust: SecTrust, pinned: String?) -> Bool {
        guard let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first else {
            return false
        }
        return matches(certificateDER: SecCertificateCopyData(leaf) as Data, pinned: pinned)
    }

    static func disposition(
        for challenge: URLAuthenticationChallenge, pinned: String?
    ) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              accepts(trust: trust, pinned: pinned)
        else { return (.cancelAuthenticationChallenge, nil) }
        return (.useCredential, URLCredential(trust: trust))
    }
}

/// Session delegate for HTTP and WebSocket tasks alike: every TLS handshake is
/// checked against the pinned fingerprint. `didReject` lets the caller tell a
/// pin mismatch (stop, pair again) from a network drop (retry).
final class PinnedSessionDelegate: NSObject, URLSessionDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var pinned: String?
    private var rejected = false

    func pin(_ fingerprint: String?) {
        lock.lock(); defer { lock.unlock() }
        pinned = fingerprint
        rejected = false
    }

    var didReject: Bool {
        lock.lock(); defer { lock.unlock() }
        return rejected
    }

    func urlSession(
        _ session: URLSession,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        lock.lock()
        let expected = pinned
        lock.unlock()
        let (disposition, credential) = CertificatePin.disposition(for: challenge, pinned: expected)
        if disposition == .cancelAuthenticationChallenge {
            lock.lock(); rejected = true; lock.unlock()
        }
        completionHandler(disposition, credential)
    }
}

/// The one-time exchange of a pairing code for this phone's own token.
enum PairingClient {
    struct Redeemed: Decodable {
        let deviceId: String
        let token: String
    }

    enum Failure: LocalizedError {
        case expired
        case rejected
        case unreachable

        var errorDescription: String? {
            switch self {
            case .expired: return String(localized: "This pairing code has expired. Create a new one on your computer.")
            case .rejected: return String(localized: "The computer refused this code. It may be used already; create a new one.")
            case .unreachable: return String(localized: "Could not reach your computer, or its certificate is not the one in the code.")
            }
        }
    }

    static func redeem(_ payload: PairingPayload, deviceName: String) async throws -> Redeemed {
        if payload.isExpired() { throw Failure.expired }
        let delegate = PinnedSessionDelegate()
        delegate.pin(payload.fingerprint)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 15
        let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        guard let url = await pairURL(of: payload, session: session) else { throw Failure.unreachable }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(
            withJSONObject: ["code": payload.code, "name": deviceName]
        )
        guard let (data, response) = try? await session.data(for: request),
              let status = (response as? HTTPURLResponse)?.statusCode
        else { throw Failure.unreachable }
        guard status == 200, let redeemed = try? JSONDecoder().decode(Redeemed.self, from: data)
        else { throw status == 200 ? Failure.unreachable : Failure.rejected }
        return redeemed
    }

    /// The pair route of whichever origin in the link answers: the phone may be on another network than the
    /// Mac's LAN (cellular + Tailscale). The probe is an OPTIONS request, which needs no code, so an origin
    /// that loses the race spends none of the Mac's failed-attempt budget.
    private static func pairURL(of payload: PairingPayload, session: URLSession) async -> URL? {
        let origins = CompanionEndpoints.candidates(
            baseURL: payload.url, alternates: payload.alternateURLs, lastWorking: nil)
        let winner = origins.count == 1 ? payload.url : await CompanionEndpoints.firstAnswering(origins) { origin in
            guard let url = URL(string: origin)?.appendingPathComponent("pair") else { return false }
            var probe = URLRequest(url: url)
            probe.httpMethod = "OPTIONS"
            probe.timeoutInterval = CompanionEndpoints.probeTimeout
            return (try? await session.data(for: probe)).map { $0.1 is HTTPURLResponse } ?? false
        }
        return winner.flatMap(URL.init(string:))?.appendingPathComponent("pair")
    }
}
