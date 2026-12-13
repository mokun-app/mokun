import SwiftUI

/// The page area while a navigation stopped at an untrusted certificate (runtime `browserPane.certificate`),
/// in the Mac's words. Going back is the primary action; opening the host anyway is the owner's explicit
/// second choice, and missing when the runtime says no one may accept the certificate.
struct BrowserPaneCertificateWarning: View {
    let certificate: BrowserPaneState.Certificate
    let onBack: () -> Void
    let onProceed: () -> Void

    var body: some View {
        ZStack(alignment: .top) {
            CompanionTheme.panelBackground
            VStack(alignment: .leading, spacing: CompanionSpace.s12) {
                Label {
                    Text("Your connection is not private")
                        .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                } icon: {
                    Image(systemName: "exclamationmark.triangle")
                        .foregroundStyle(CompanionTheme.danger)
                }
                Text(explanation)
                    .companionFont(CompanionTheme.chrome(CompanionType.body))
                    .foregroundStyle(CompanionTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if !certificate.code.isEmpty {
                    Text(verbatim: certificate.code)
                        .companionFont(CompanionTheme.mono(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .textSelection(.enabled)
                }
                Button("Back to safety", action: onBack)
                    .buttonStyle(.companionProminent)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, CompanionSpace.s4)
                if certificate.canProceed {
                    Button("Proceed anyway (unsafe)", role: .destructive, action: onProceed)
                        .companionFont(CompanionTheme.chrome(CompanionType.label))
                        .tint(CompanionTheme.danger)
                }
            }
            .padding(CompanionSpace.s20)
        }
    }

    private var explanation: String {
        let host = certificate.host
        guard certificate.canProceed else {
            return String(localized: "\(host) presented a certificate that cannot be accepted, so the page stays closed.")
        }
        switch certificate.kind {
        case "untrusted":
            return String(localized: "\(host) presented a certificate that Mokun's browser does not trust. That is normal for a router or another device on your own network, but it can also mean someone is intercepting the connection.")
        case "hostname":
            return String(localized: "\(host) presented a certificate issued for a different name. Someone may be intercepting the connection.")
        case "expired":
            return String(localized: "The certificate of \(host) has expired or is not valid yet.")
        default:
            return String(localized: "The certificate of \(host) is not valid.")
        }
    }
}
