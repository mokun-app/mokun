import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// What the page asks of the browser's own UI, drawn over the page area
/// (runtime `browserPane.prompt`): a small card for a dialog, a passkey
/// request or a file chooser, an anchored list for a dropdown. The runtime
/// owns the request; this view only asks the user and sends the answer.
struct BrowserPanePromptOverlay: View {
    let prompt: BrowserPanePrompt
    /// Where the page frame is drawn in the page area, and its CSS size.
    let imageRect: CGRect
    let viewport: CGSize
    /// The page's address (passkey: continue in the user's own browser).
    let pageURL: URL?
    /// The pane can import sign-ins from the user's browser.
    let canImportSignIns: Bool
    let onAnswer: (_ accept: Bool, _ value: String?, _ index: Int?, _ files: [String]?) -> Void
    let onImportSignIns: () -> Void
    var onCredentials: (_ username: String, _ password: String) -> Void = { _, _ in }

    @State private var text = ""
    @FocusState private var textFocused: Bool

    /// A dialog, passkey request or file chooser dims and blurs the page (`BrowserPane` applies `shellBackdrop`); a dropdown only tints it.
    static func dimsPage(_ prompt: BrowserPanePrompt) -> Bool { prompt.kind != "select" }

    private var backdrop: Color {
        Self.dimsPage(prompt) ? Color.clear : MokunTheme.shadowInk.opacity(MokunOpacity.hitTarget)
    }

    var body: some View {
        ZStack(alignment: .top) {
            // The page waits for the answer: clicks outside cancel a list, never reach the page.
            backdrop
                .mokunDismissScrim { if prompt.kind == "select" { onAnswer(false, nil, nil, nil) } }
            switch prompt.kind {
            case "select":
                selectList
            case "auth":
                BrowserAuthPromptCard(
                    prompt: prompt,
                    onSubmit: onCredentials,
                    onCancel: { onAnswer(false, nil, nil, nil) }
                )
                .padding(.top, 24)
                .padding(.horizontal, 16)
            default:
                card
                    .padding(.top, 24)
                    .padding(.horizontal, 16)
            }
        }
        .onAppear { text = prompt.defaultValue ?? "" }
        .onExitCommand { onAnswer(false, nil, nil, nil) }
    }

    // MARK: Cards

    private var card: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                MokunIconTile(systemImage: icon)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text(prompt.site)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            if let body = bodyText, !body.isEmpty {
                ScrollView {
                    Text(body)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.ink)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 160)
                .fixedSize(horizontal: false, vertical: true)
            }
            if prompt.kind == "dialog", prompt.dialog == "prompt" {
                TextField("", text: $text)
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body))
                    .focused($textFocused)
                    .onSubmit { onAnswer(true, text, nil, nil) }
                    .mokunFocusOnAppear { textFocused = true }
                    .padding(.horizontal, 10)
                    .frame(height: 32)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                            .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            }
            HStack(spacing: 8) {
                Spacer()
                buttons
            }
            .mokunActionRow()
        }
        .padding(16)
        .frame(maxWidth: 420)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .mokunElevation(.overlay)
    }

    @ViewBuilder
    private var buttons: some View {
        switch prompt.kind {
        case "dialog":
            if prompt.dialog != "alert" {
                Button("Cancel") { onAnswer(false, nil, nil, nil) }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
            }
            Button(prompt.dialog == "beforeunload" ? String(localized: "Leave") : String(localized: "OK")) {
                onAnswer(true, prompt.dialog == "prompt" ? text : nil, nil, nil)
            }
            .buttonStyle(MokunPrimaryButtonStyle())
            .keyboardShortcut(.defaultAction)
        case "passkey":
            if canImportSignIns, prompt.operation != "create" {
                Button("Import sign-in…") {
                    onAnswer(false, nil, nil, nil)
                    onImportSignIns()
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
            if let pageURL, ChatLinkOpenPolicy.isWebURL(pageURL) {
                Button("Open in browser") {
                    onAnswer(false, nil, nil, nil)
                    NSWorkspace.shared.open(pageURL)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
            Button("OK") { onAnswer(false, nil, nil, nil) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
        default:
            Button("Cancel") { onAnswer(false, nil, nil, nil) }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button(prompt.multiple == true ? String(localized: "Choose files…") : String(localized: "Choose file…")) { chooseFiles() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
        }
    }

    private var icon: String {
        switch prompt.kind {
        case "passkey": return "person.badge.key"
        case "file": return "doc.badge.arrow.up"
        default: return prompt.dialog == "beforeunload" ? "rectangle.portrait.and.arrow.right" : "exclamationmark.bubble"
        }
    }

    private var title: String {
        switch prompt.kind {
        case "passkey":
            return prompt.operation == "create" ? String(localized: "This site wants to create a passkey") : String(localized: "This site wants your passkey")
        case "file":
            return prompt.multiple == true ? String(localized: "Choose files to upload") : String(localized: "Choose a file to upload")
        default:
            return prompt.dialog == "beforeunload" ? String(localized: "Leave this site?") : String(localized: "The page says")
        }
    }

    private var bodyText: String? {
        switch prompt.kind {
        case "passkey":
            return prompt.operation == "create"
                ? String(localized: "Mokun's browser can't save passkeys. Create it in your own browser, or skip this step on the site.")
                : String(localized: "Mokun's browser can't reach the passkeys on this Mac. Choose another way to sign in on the site, continue in your own browser, or import your sign-in from it.")
        case "file":
            if let accept = prompt.accept, !accept.isEmpty { return String(localized: "The site accepts: \(accept)") }
            return nil
        default:
            return prompt.dialog == "beforeunload"
                ? String(localized: "Changes you made may not be saved.")
                : prompt.message
        }
    }

    private func chooseFiles() {
        let panel = NSOpenPanel()
        panel.title = title
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = prompt.multiple == true
        let types = Self.contentTypes(accept: prompt.accept)
        if !types.isEmpty { panel.allowedContentTypes = types }
        panel.begin { response in
            let files = response == .OK ? panel.urls.map(\.path) : []
            onAnswer(!files.isEmpty, nil, nil, files.isEmpty ? nil : files)
        }
    }

    /// The input's `accept` list (`.pdf`, `image/*`, `application/pdf`) as
    /// content types; empty = any file (an unknown entry widens the panel).
    nonisolated static func contentTypes(accept: String?) -> [UTType] {
        guard let accept, !accept.isEmpty else { return [] }
        var types: [UTType] = []
        for raw in accept.split(separator: ",") {
            let entry = raw.trimmingCharacters(in: .whitespaces).lowercased()
            let type: UTType?
            if entry.hasPrefix(".") {
                type = UTType(filenameExtension: String(entry.dropFirst()))
            } else if entry.hasSuffix("/*") {
                switch entry.dropLast(2) {
                case "image": type = .image
                case "video": type = .movie
                case "audio": type = .audio
                case "text": type = .text
                default: type = nil
                }
            } else {
                type = UTType(mimeType: entry)
            }
            // Unknown entries come back as dynamic types no file conforms to.
            guard let type, !type.isDynamic else { return [] }
            types.append(type)
        }
        return types
    }

    // MARK: Dropdown list

    private var selectList: some View {
        let anchor = prompt.anchor.map {
            BrowserPaneGeometry.localRect(
                viewportRect: CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height),
                imageRect: imageRect,
                viewport: viewport
            )
        } ?? CGRect(x: imageRect.midX - 100, y: imageRect.minY + 40, width: 200, height: 0)
        let options = prompt.options ?? []
        let width = max(anchor.width, 180)
        let height = min(CGFloat(options.count) * 26 + 10, 320)
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(Array(options.enumerated()), id: \.offset) { index, option in
                    if let group = option.group, index == 0 || options[index - 1].group != group {
                        Text(group)
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .padding(.horizontal, 10)
                            .padding(.top, 6)
                    }
                    BrowserPaneSelectRow(
                        label: option.label,
                        selected: index == prompt.selected,
                        indented: option.group != nil
                    ) { onAnswer(true, nil, index, nil) }
                    .disabled(option.disabled)
                }
            }
            .padding(6)
        }
        .frame(width: width, height: height)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
        .position(x: anchor.minX + width / 2, y: anchor.maxY + 4 + height / 2)
    }
}

/// One option of a dropdown list: hover highlight, a check on the current one.
private struct BrowserPaneSelectRow: View {
    let label: String
    let selected: Bool
    let indented: Bool
    let action: () -> Void
    @State private var hovering = false
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: "checkmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .opacity(selected ? 1 : 0)
                    .accessibilityHidden(true)
                Text(label.isEmpty ? " " : label)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(isEnabled ? MokunTheme.ink : MokunTheme.inkMuted)
            .padding(.leading, indented ? 16 : 6)
            .padding(.trailing, 8)
            .frame(height: 28)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(hovering && isEnabled ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
    }
}

/// The page area while a navigation stopped at an untrusted certificate
/// (runtime `browserPane.certificate`). It covers the page: going back is the
/// primary action, accepting the host is the user's explicit second choice.
struct BrowserPaneCertificateWarning: View {
    let certificate: BrowserPaneCertificate
    let onBack: () -> Void
    let onProceed: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return ZStack(alignment: .top) {
            MokunTheme.panelBackground
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    MokunIconTile(systemImage: "exclamationmark.triangle")
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Your connection is not private")
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        Text(certificate.host)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
                Text(explanation)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                if !certificate.code.isEmpty {
                    Text(certificate.code)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .textSelection(.enabled)
                }
                HStack(spacing: 8) {
                    Spacer()
                    if certificate.canProceed {
                        Button("Proceed anyway (unsafe)", action: onProceed)
                            .buttonStyle(MokunDangerButtonStyle())
                    }
                    Button("Back to safety", action: onBack)
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .keyboardShortcut(.defaultAction)
                }
                .mokunActionRow()
            }
            .padding(16)
            .frame(maxWidth: 460)
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .padding(.top, 32)
            .padding(.horizontal, 16)
        }
        .contentShape(Rectangle())
        .onExitCommand(perform: onBack)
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
