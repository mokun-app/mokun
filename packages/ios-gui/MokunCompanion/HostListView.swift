import SwiftUI
import UIKit

struct HostListView: View {
    @EnvironmentObject var hostStore: HostStore
    @EnvironmentObject var api: CompanionAPI
    @State private var showAdd = false
    @State private var addScanning = false
    @State private var showSettings = false
    @State private var hostToRemove: CompanionHost?

    var body: some View {
        List {
            Section {
                CompanionBrandHeader()
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 8, leading: 20, bottom: 20, trailing: 20))
            }

            if hostStore.hosts.isEmpty {
                VStack(spacing: CompanionSpace.s8) {
                    Text("No computers yet")
                        .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                    Text("On your Mac or PC: Mokun → Settings → Companion app → enable. It shows a one-time pairing QR.")
                        .companionFont(CompanionTheme.chrome(CompanionType.label))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                    firstPairingActions
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, CompanionSpace.s24)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }

            ForEach(hostStore.hosts) { host in
                Button {
                    Haptics.selection()
                    hostStore.select(host)
                } label: {
                    HStack(spacing: CompanionSpace.s12) {
                        Image(systemName: host.kind.symbol)
                            .companionFont(CompanionTheme.chrome(CompanionType.heading))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                            Text(host.name)
                                .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                                .foregroundStyle(CompanionTheme.ink)
                            Text(host.baseURL)
                                .companionFont(CompanionTheme.mono(CompanionType.caption))
                                .foregroundStyle(CompanionTheme.inkMuted)
                            if host.needsPairing {
                                Text("Pair again: this \(host.kind.name) now needs a one-time code.")
                                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                                    .foregroundStyle(CompanionTheme.warning)
                            }
                        }
                    }
                }
                .listRowBackground(CompanionTheme.panelBackground)
            }
            .onDelete { offsets in hostToRemove = offsets.first.map { hostStore.hosts[$0] } }
        }
        .confirmHostRemoval($hostToRemove) { host in
            Haptics.warning()
            hostStore.remove(host)
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    Haptics.tap()
                    showSettings = true
                } label: {
                    Image(systemName: "gearshape")
                }
                .accessibilityLabel("Settings")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Haptics.tap()
                    addScanning = false
                    showAdd = true
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel("Add computer")
            }
        }
        .sheet(isPresented: $showAdd) {
            AddHostView(scanOnAppear: addScanning)
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .environmentObject(hostStore)
                .environmentObject(api)
        }
    }

    /// The first screen's one primary action: scan where the camera exists, otherwise paste; pasting stays a quiet second.
    @ViewBuilder
    private var firstPairingActions: some View {
        let canScan = QRScannerView.isSupported
        VStack(spacing: CompanionSpace.s8) {
            Button {
                Haptics.tap()
                addScanning = canScan
                showAdd = true
            } label: {
                if canScan {
                    Label("Scan pairing QR", systemImage: "qrcode.viewfinder")
                } else {
                    Label("Paste pairing link", systemImage: "link")
                }
            }
            .buttonStyle(.companionProminent)
            if canScan {
                Button("Paste pairing link") {
                    Haptics.tap()
                    addScanning = false
                    showAdd = true
                }
                .companionFont(CompanionTheme.chrome(CompanionType.label))
            }
        }
        .padding(.top, CompanionSpace.s8)
    }
}

extension View {
    /// The one confirmation before a saved computer and its pairing token are dropped.
    func confirmHostRemoval(_ host: Binding<CompanionHost?>, onConfirm: @escaping (CompanionHost) -> Void) -> some View {
        confirmationDialog(
            host.wrappedValue.map { String(localized: "Remove \($0.name)?") } ?? "",
            isPresented: Binding(get: { host.wrappedValue != nil }, set: { if !$0 { host.wrappedValue = nil } }),
            titleVisibility: .visible, presenting: host.wrappedValue
        ) { item in
            Button("Remove", role: .destructive) { onConfirm(item) }
        } message: { _ in
            Text("This iPhone forgets the pairing. Pair again to reconnect.")
        }
    }
}

/// Mokun wordmark + logo, centered — the app's masthead in place of a nav
/// title (logo in a rounded, shadowed tile above the Palatino "Mokun" title).
struct CompanionBrandHeader: View {
    var body: some View {
        VStack(spacing: CompanionSpace.s10) {
            Image("mokun-logo")
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .frame(width: 72, height: 72)
            VStack(spacing: CompanionSpace.s1) {
                Text("Mokun")
                    .companionFont(CompanionTheme.prose(CompanionType.pageTitle, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text("Companion")
                    .companionFont(CompanionTheme.chrome(CompanionType.body))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

struct AddHostView: View {
    @EnvironmentObject var hostStore: HostStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = HostKind.defaultName(of: .mac)
    @State private var link: String
    @State private var showScanner = false
    @State private var pairing = false
    @State private var errorMessage: String?
    private let scanOnAppear: Bool

    /// `link` arrives filled in when the pairing link was opened from outside the app; the user confirms the name.
    /// `scanOnAppear` opens the camera at once, for the first screen's scan button.
    init(link: String = "", scanOnAppear: Bool = false) {
        _link = State(initialValue: link)
        self.scanOnAppear = scanOnAppear && QRScannerView.isSupported
    }

    var body: some View {
        NavigationStack {
            Form {
                if QRScannerView.isSupported {
                    Section {
                        Button {
                            Haptics.tap()
                            errorMessage = nil
                            showScanner = true
                        } label: {
                            Label("Scan pairing QR", systemImage: "qrcode.viewfinder")
                        }
                    }
                }
                Section("Computer") {
                    TextField("Name", text: $name)
                }
                Section("Pairing link") {
                    if let facts = PairingFacts(link: link) {
                        Label("Mokun pairing link", systemImage: "checkmark.circle")
                        LabeledContent("Address") { Text(facts.address).textSelection(.enabled) }
                        LabeledContent("Fingerprint") { Text(facts.fingerprint) }
                            .font(.caption.monospaced())
                        Button("Use a different link") { link = "" }
                    } else {
                        TextField("Paste from Settings → Companion app", text: $link)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                    if let errorMessage {
                        Text(errorMessage)
                            .font(.caption)
                            .foregroundStyle(CompanionTheme.danger)
                    }
                }
                Section {
                    Text("Settings → Companion app in the Mokun app shows a one-time pairing QR. It expires after a few minutes and works for one phone.")
                        .font(.caption)
                        .foregroundStyle(CompanionTheme.inkMuted)
                }
            }
            .onAppear { if scanOnAppear { showScanner = true } }
            .sheet(isPresented: $showScanner) {
                QRScannerView { scanned in
                    showScanner = false
                    link = scanned
                    Task { await pair() }
                }
                .ignoresSafeArea()
            }
            .scrollContentBackground(.hidden)
            .companionGroundBackground()
            .tint(CompanionTheme.ink)
            .navigationTitle("Add computer")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Pair") { Task { await pair() } }
                        .disabled(link.isEmpty || pairing)
                }
            }
        }
    }

    private func pair() async {
        guard let payload = PairingPayload(scanned: link) else {
            Haptics.warning()
            errorMessage = String(localized: "That is not a Mokun pairing code.")
            return
        }
        pairing = true
        defer { pairing = false }
        do {
            let redeemed = try await PairingClient.redeem(payload, deviceName: UIDevice.current.name)
            guard hostStore.add(
                name: name, baseURL: payload.url, fingerprint: payload.fingerprint, token: redeemed.token,
                alternateURLs: payload.alternateURLs
            ) else {
                Haptics.warning()
                errorMessage = String(localized: "Couldn't save the pairing key to the Keychain. Nothing was added.")
                return
            }
            Haptics.success()
            dismiss()
        } catch {
            Haptics.warning()
            errorMessage = error.localizedDescription
        }
    }
}
