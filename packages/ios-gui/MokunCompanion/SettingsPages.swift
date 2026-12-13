import SwiftUI

/// The saved computers: the connected one on top with its state, a tap switches to another, a swipe removes one,
/// and "Add computer" pairs a new one.
struct SettingsComputersPage: View {
    @EnvironmentObject private var hostStore: HostStore
    @EnvironmentObject private var api: CompanionAPI
    @State private var hostToRemove: CompanionHost?
    @State private var showAdd = false

    var body: some View {
        Form {
            Section {
                ForEach(ordered) { host in
                    row(host)
                        .settingsRow()
                        .contextMenu {
                            Button(role: .destructive) { hostToRemove = host } label: {
                                Label("Remove", systemImage: "trash")
                            }
                        }
                }
                .onDelete { offsets in hostToRemove = offsets.first.map { ordered[$0] } }
                Button {
                    Haptics.tap()
                    showAdd = true
                } label: {
                    SettingsLabel(String(localized: "Add computer"), systemImage: "plus")
                }
                .settingsRow()
            } footer: {
                VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                    Text("Mokun Companion connects to the Mokun app on your computer over Tailscale or your local network. Enable it there: Mokun → Settings → iOS Companion.")
                    Text("Swipe a computer to remove it. Tokens are stored in the iOS Keychain.")
                }
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .navigationTitle("Computers")
        .navigationBarTitleDisplayMode(.inline)
        .confirmHostRemoval($hostToRemove) { host in
            Haptics.warning()
            hostStore.remove(host)
        }
        .sheet(isPresented: $showAdd) { AddHostView() }
    }

    /// The connected computer first, the rest in the order they were paired.
    private var ordered: [CompanionHost] {
        let current = hostStore.hosts.filter { $0.id == hostStore.selectedHostId }
        return current + hostStore.hosts.filter { $0.id != hostStore.selectedHostId }
    }

    private func row(_ host: CompanionHost) -> some View {
        let current = host.id == hostStore.selectedHostId
        return HStack(spacing: CompanionSpace.s12) {
            Button {
                guard !current else { return }
                Haptics.selection()
                hostStore.select(host)
            } label: {
                HStack(spacing: CompanionSpace.s12) {
                    Image(systemName: host.kind.symbol)
                        .companionFont(CompanionTheme.chrome(CompanionIconSize.title))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .frame(width: CompanionIconSize.display)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                        Text(host.name)
                            .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
                            .foregroundStyle(CompanionTheme.ink)
                        if current {
                            ConnectionStatusLine()
                        } else {
                            Text(host.baseURL)
                                .companionFont(CompanionTheme.mono(CompanionType.caption))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: CompanionSpace.s0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if current, case .failed = api.status {
                Button("Retry") { Task { await api.reconnectIfNeeded() } }
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .buttonStyle(.borderless)
            } else if current {
                Image(systemName: "checkmark")
                    .foregroundStyle(CompanionTheme.ink)
                    .accessibilityLabel("Connected")
            }
        }
        .padding(.vertical, CompanionSpace.s2)
    }
}

/// The chat's reading size, with a sample paragraph in the chat's own type.
struct SettingsTextSizePage: View {
    @AppStorage(CompanionPreferenceKey.chatTextSize) private var chatTextSize = ChatTextSize.standard

    var body: some View {
        Form {
            Section {
                Text("The quick brown fox jumps over the lazy dog.")
                    .companionFont(CompanionTheme.prose(chatTextSize))
                    .foregroundStyle(CompanionTheme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, CompanionSpace.s8)
                    .settingsRow()
            }
            Section {
                HStack(spacing: CompanionSpace.s12) {
                    Image(systemName: "textformat.size.smaller")
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .accessibilityHidden(true)
                    Slider(value: $chatTextSize, in: ChatTextSize.range, step: 1)
                        .accessibilityValue(Text("\(Int(chatTextSize)) pt"))
                    Image(systemName: "textformat.size.larger")
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .accessibilityHidden(true)
                }
                .settingsRow()
            } footer: {
                Text("\(Int(chatTextSize)) pt")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .navigationTitle("Chat text size")
        .navigationBarTitleDisplayMode(.inline)
    }
}
