import SwiftUI
import VisionKit

/// Result of scanning the Mac's pairing QR
/// (`mokun-companion://pair?url=https://…&code=…&fp=<sha256 hex>&exp=<unix ms>`).
struct PairingPayload: Equatable {
    let url: String
    let code: String
    /// SHA-256 of the Mac's certificate, lowercase hex.
    let fingerprint: String
    let expiresAt: Date
    /// Other https origins the Mac answers on (`alt`, repeatable), e.g. its Tailscale address.
    let alternateURLs: [String]

    init?(scanned: String) {
        guard let components = URLComponents(
                string: scanned.trimmingCharacters(in: .whitespacesAndNewlines)),
              components.scheme == "mokun-companion",
              components.host == "pair"
        else { return nil }
        func value(_ name: String) -> String? {
            components.queryItems?.first(where: { $0.name == name })?.value
        }
        guard let url = value("url"), url.hasPrefix("https://"),
              let code = value("code"), !code.isEmpty,
              let fingerprint = value("fp")?.lowercased(),
              fingerprint.count == 64, fingerprint.allSatisfy(\.isHexDigit),
              let expiry = value("exp").flatMap(Double.init)
        else { return nil }
        self.url = url
        self.code = code
        self.fingerprint = fingerprint
        self.expiresAt = Date(timeIntervalSince1970: expiry / 1000)
        alternateURLs = CompanionEndpoints.alternates(
            (components.queryItems ?? []).filter { $0.name == "alt" }.compactMap(\.value), excluding: url)
    }

    func isExpired(now: Date = Date()) -> Bool { expiresAt <= now }
}

/// Live camera QR scanner (VisionKit). Calls `onScan` once with the first
/// recognized QR payload; the caller dismisses the sheet.
struct QRScannerView: UIViewControllerRepresentable {
    let onScan: (String) -> Void

    static var isSupported: Bool {
        DataScannerViewController.isSupported && DataScannerViewController.isAvailable
    }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        try? scanner.startScanning()
        return scanner
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onScan: onScan) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onScan: (String) -> Void
        private var fired = false

        init(onScan: @escaping (String) -> Void) {
            self.onScan = onScan
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didAdd addedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            guard !fired else { return }
            for item in addedItems {
                if case .barcode(let barcode) = item, let payload = barcode.payloadStringValue {
                    fired = true
                    dataScanner.stopScanning()
                    onScan(payload)
                    return
                }
            }
        }
    }
}
