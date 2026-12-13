import AppKit
import SwiftUI

/// "Import cookies from your browser" — step one picks the browser profile and
/// "stay signed in", step two the websites to bring over. Driven by
/// `BrowserCookieImportStore`; cookie values never reach this view.
struct BrowserCookieImportSheet: View {
    @Bindable var store: BrowserCookieImportStore
    /// Runs after a successful import (the pane reloads its page).
    let onImported: @MainActor () -> Void

    var body: some View {
        Group {
            switch store.step {
            case .choose, .scanning:
                chooseStep
            case .sites, .importing:
                sitesStep
            }
        }
        .onExitCommand { store.close() }
    }

    // MARK: Step 1 — browser

    private var chooseStep: some View {
        SettingsSheetScaffold(
            systemImage: "key",
            title: String(localized: "Import cookies from your browser"),
            subtitle: String(localized: "Sign in to websites in Mokun's browser the way you are in yours"),
            minWidth: 520,
            minHeight: 330
        ) {
            HStack(spacing: 12) {
                Text("From")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                sourceMenu
            }
            persistCard
            Text(explanation)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            failureText
        } footer: {
            if store.isBusy { MokunSpinner() }
            Spacer()
            Button("Not now") { store.close() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button("Import") { store.continueToSites() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(store.selectedSource == nil || store.isBusy)
        }
    }

    private var sourceMenu: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        return MokunMenuButton {
            ForEach(store.sources) { source in
                Button {
                    store.selectedSourceId = source.id
                    store.failure = nil
                } label: {
                    Label {
                        Text(Self.title(of: source))
                    } icon: {
                        Image(nsImage: Self.icon(of: source))
                    }
                }
            }
        } label: {
            HStack(spacing: 8) {
                if let source = store.selectedSource {
                    Image(nsImage: Self.icon(of: source))
                        .resizable()
                        .frame(width: 18, height: 18)
                    Text(source.browserName)
                        .foregroundStyle(MokunTheme.ink)
                    if !source.profileName.isEmpty {
                        Text(source.profileName)
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                } else {
                    Text(store.isLoadingSources ? String(localized: "Looking for browsers…") : String(localized: "No browser found"))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.down")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .font(MokunType.chrome(MokunType.body))
            .lineLimit(1)
            .padding(.horizontal, 10)
            .frame(height: 36)
            .background(shape.fill(MokunTheme.panelBackground))
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .contentShape(shape)
        }
        .disabled(store.sources.isEmpty || store.isBusy)
    }

    private var persistCard: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return Toggle(isOn: $store.persist) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Stay signed in between sessions")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Text(
                    store.persistAvailable
                        ? String(localized: "Mokun's browser keeps you signed in after a restart")
                        : String(localized: "Needs the macOS Keychain — sign-ins last until Mokun quits")
                )
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toggleStyle(.mokunRow)
        .disabled(!store.persistAvailable || store.isBusy)
        .padding(14)
        .background(shape.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
    }

    private var explanation: String {
        var sentences = [
            String(localized: "You confirm with Touch ID and choose which websites to bring over. Nothing leaves this Mac.")
        ]
        switch store.selectedSource?.browser {
        case "safari":
            sentences.append(String(localized: "Safari's cookies are protected by macOS: Mokun needs Full Disk Access (System Settings › Privacy & Security)."))
        case "firefox", nil:
            break
        default:
            if let name = store.selectedSource?.browserName {
                sentences.append(String(localized: "macOS may ask for your Mac login password to unlock \(name)'s cookies. Enter it and choose Allow."))
            } else {
                sentences.append(String(localized: "macOS may ask for your Mac login password to unlock your browser's cookies. Enter it and choose Allow."))
            }
        }
        sentences.append(String(localized: "The agent can use these sign-ins when it works in the browser."))
        return sentences.joined(separator: " ")
    }

    // MARK: Step 2 — websites

    private var sitesStep: some View {
        SettingsSheetScaffold(
            systemImage: "globe",
            title: String(localized: "Choose websites"),
            subtitle: sitesSubtitle,
            minWidth: 520,
            minHeight: 480
        ) {
            HStack(spacing: 8) {
                searchField
                Button(allVisibleSelected ? String(localized: "Select none") : String(localized: "Select all")) {
                    store.setAllVisible(!allVisibleSelected)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                .disabled(store.visibleSites.isEmpty)
            }
            if store.visibleSites.isEmpty {
                MokunEmptyState(
                    systemImage: "magnifyingglass",
                    title: store.sites.isEmpty ? "No sign-ins found" : "No matching website",
                    text: store.sites.isEmpty ? "This browser holds no cookies Mokun can use." : "Try another name."
                )
            }
            LazyVStack(alignment: .leading, spacing: 6) {
                ForEach(store.visibleSites) { site in
                    Toggle(isOn: membership(site.site)) {
                        HStack {
                            Text(site.site)
                                .font(MokunType.chrome(MokunType.body))
                                .foregroundStyle(MokunTheme.ink)
                            Spacer(minLength: 8)
                            Text(String(localized: "\(site.cookies) cookies"))
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                    .toggleStyle(.mokunCheckbox)
                }
            }
            if store.unreadable > 0 {
                Text("\(store.unreadable) cookies could not be unlocked and are left out.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            failureText
        } footer: {
            if store.isBusy { MokunSpinner() }
            Spacer()
            Button("Cancel") { store.close() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button(importTitle) { store.importSelected(onImported: onImported) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(store.selectedSites.isEmpty || store.isBusy)
        }
    }

    private var sitesSubtitle: String {
        let count = store.sites.count
        guard let from = store.selectedSource?.browserName else {
            return String(localized: "\(count) websites from your browser")
        }
        return String(localized: "\(count) websites from \(from)")
    }

    private var importTitle: String {
        let count = store.selectedSites.count
        return String(localized: "Import \(count) websites")
    }

    private var allVisibleSelected: Bool {
        let visible = store.visibleSites
        return !visible.isEmpty && visible.allSatisfy { store.selectedSites.contains($0.site) }
    }

    private var searchField: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        return HStack(spacing: 6) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            TextField("Search websites", text: $store.filter)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
        }
        .padding(.horizontal, 10)
        .frame(height: 32)
        .background(shape.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }

    @ViewBuilder
    private var failureText: some View {
        if let failure = store.failure {
            Text(failure)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func membership(_ site: String) -> Binding<Bool> {
        Binding(
            get: { store.selectedSites.contains(site) },
            set: { on in
                if on { store.selectedSites.insert(site) } else { store.selectedSites.remove(site) }
            }
        )
    }

    // MARK: Source presentation

    static func title(of source: BrowserCookieSource) -> String {
        source.profileName.isEmpty ? source.browserName : "\(source.browserName) — \(source.profileName)"
    }

    /// The browser's own app icon; a globe when it is not installed as an app.
    static func icon(of source: BrowserCookieSource) -> NSImage {
        if let bundleId = source.bundleId,
           let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) {
            return NSWorkspace.shared.icon(forFile: url.path)
        }
        return NSImage(systemSymbolName: "globe", accessibilityDescription: nil) ?? NSImage()
    }
}
