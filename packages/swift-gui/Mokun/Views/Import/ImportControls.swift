// Views/Import/ImportControls.swift
// Small pieces the import screens share: the card, the numbered step, the radio row, the file
// picker and the inline refusal.

import SwiftUI
import UniformTypeIdentifiers

/// A raised card of the import screens: the onboarding panel look with a column of content.
struct ImportCard<Content: View>: View {
    var spacing: CGFloat = 12
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: spacing) { content() }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onboardingPanel()
    }
}

/// "1  Copy this prompt": a number in a soft circle, then the step's title.
struct ImportStepTitle: View {
    let number: Int
    let title: String

    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: "\(number)")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .background(Circle().fill(MokunTheme.accent.opacity(MokunOpacity.tint)))
                .accessibilityHidden(true)
            Text(title)
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
        }
    }
}

/// One answer of a question that has no default: a ring that fills when it is the pick.
struct ImportRadioRow: View {
    let title: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 10) {
                MokunSymbolImage(
                    name: isSelected ? "largecircle.fill.circle" : "circle",
                    pointSize: MokunIconSize.title,
                    weight: .regular
                )
                .foregroundStyle(isSelected ? MokunTheme.accent : MokunTheme.inkMuted)
                Text(title)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The runtime's own words for a preview or commit it refused.
struct ImportFailureNotice: View {
    let text: String?

    var body: some View {
        if let text {
            MokunNoticeCard(tone: .danger) { MokunNoticeText(text) }
        }
    }
}

/// A button's label that swaps for a spinner while its work runs.
struct ImportBusyLabel: View {
    let title: String
    let isBusy: Bool

    var body: some View {
        if isBusy {
            MokunSpinner()
        } else {
            Text(title)
        }
    }
}

enum ImportFilePicker {
    /// The exports the user picks: zip and json files, or folders (LM Studio keeps its chats in one).
    @MainActor
    static func choose() -> [String] {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = [.zip, .json]
        panel.prompt = String(localized: "Choose")
        return panel.runModal() == .OK ? panel.urls.map(\.path) : []
    }

    /// What a drop may start a read with: the same zip and json files and folders the panel offers.
    static func accepted(_ urls: [URL]) -> [String] {
        urls.filter { url in
            guard url.isFileURL else { return false }
            if (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true { return true }
            return ["zip", "json"].contains(url.pathExtension.lowercased())
        }
        .map(\.path)
    }
}
