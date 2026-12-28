import SwiftUI

/// The quiet line under a settings row's title: a status, or that only this project decides the value.
enum SettingsRowMark: Equatable {
    case onlyHere
    case status(SandboxStatusLine)
}

private struct SettingsRowMarkLine: View {
    let mark: SettingsRowMark

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            glyph.accessibilityHidden(true)
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var text: String {
        switch mark {
        case .onlyHere: return String(localized: "Only in this project")
        case .status(let line): return line.text
        }
    }

    @ViewBuilder private var glyph: some View {
        switch mark {
        case .onlyHere: SettingsDeviationDot().alignmentGuide(.firstTextBaseline) { $0[.bottom] + 2 }
        case .status(let line):
            switch line.tone {
            case .good: symbol("checkmark", MokunTheme.success)
            case .warning: symbol("exclamationmark.triangle", MokunTheme.warning)
            case .neutral: symbol("lock", MokunTheme.inkMuted)
            }
        }
    }

    private func symbol(_ name: String, _ tint: Color) -> some View {
        MokunSymbolImage(name: name, pointSize: MokunIconSize.tiny, weight: .semibold).foregroundStyle(tint)
    }
}

/// "This differs from the app": under a row, and at the area that holds it.
struct SettingsDeviationDot: View {
    var body: some View {
        Circle()
            .fill(MokunTheme.accent)
            .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
    }
}

/// A row whose value a project can take over from the app: the mark says so, the arrow gives it back.
struct SettingsMarkedRow<Control: View>: View {
    let title: String
    var info: String? = nil
    var marks: [SettingsRowMark] = []
    var isEnabled = true
    var onFollowApp: (() -> Void)? = nil
    @ViewBuilder let control: () -> Control

    private var isOwn: Bool { marks.contains(.onlyHere) }

    var body: some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                SettingsRowText(title: title, infoTitle: info.map { _ in title }, infoSections: info.map { [(title: "", body: $0)] } ?? [])
                ForEach(Array(marks.enumerated()), id: \.offset) { _, mark in SettingsRowMarkLine(mark: mark) }
            }
            Spacer(minLength: 16)
            HStack(spacing: 8) {
                if isOwn, let onFollowApp {
                    MokunToolbarButton(systemImage: "arrow.uturn.backward", help: "Use the app setting", action: onFollowApp)
                }
                control()
                    .disabled(!isEnabled)
                    .opacity(isEnabled ? 1 : MokunOpacity.dimmed)
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }
}

/// `SettingsMarkedRow` with a switch.
struct SettingsMarkedToggleRow: View {
    let title: String
    var info: String? = nil
    var isOwn = false
    @Binding var isOn: Bool
    var isEnabled = true
    var onFollowApp: (() -> Void)? = nil

    var body: some View {
        SettingsMarkedRow(title: title, info: info, marks: isOwn ? [.onlyHere] : [], isEnabled: isEnabled, onFollowApp: onFollowApp) {
            Toggle(title, isOn: $isOn)
                .labelsHidden()
                .toggleStyle(.mokunSwitch)
        }
    }
}

/// A row that opens in place: title left, how much is behind it and a chevron right.
struct SettingsDisclosureRow<Content: View>: View {
    let title: String
    var value: String? = nil
    var systemImage: String? = nil
    @Binding var isExpanded: Bool
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(MokunMotion.standard) { isExpanded.toggle() }
            } label: {
                SettingsRowLink(title: title, value: value, systemImage: systemImage, chevronTurned: isExpanded)
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
            .accessibilityValue(isExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            if isExpanded {
                VStack(alignment: .leading, spacing: 8, content: content)
                    .padding(.bottom, 4)
                    .transition(.opacity)
            }
        }
    }
}

/// The face of a row that leads somewhere, or opens in place (`chevronTurned`).
struct SettingsRowLink: View {
    let title: String
    var value: String? = nil
    var systemImage: String? = nil
    var chevronTurned = false

    var body: some View {
        HStack(spacing: 12) {
            if let systemImage {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(MokunTheme.success)
                    .accessibilityHidden(true)
            }
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: systemImage == nil ? .medium : .regular))
                .foregroundStyle(systemImage == nil ? MokunTheme.ink : MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let value {
                Text(value)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .monospacedDigit()
            }
            MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(MokunTheme.inkMuted)
                .rotationEffect(.degrees(chevronTurned ? 90 : 0))
                .accessibilityHidden(true)
        }
        .frame(minHeight: MokunControlSize.row)
        .contentShape(Rectangle())
    }
}

/// The way from a project's section to the app's own page of the same settings.
struct SettingsAppLink: View {
    let action: () -> Void

    var body: some View {
        Button("App settings", action: action)
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
            .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
            .foregroundStyle(MokunTheme.inkSecondary)
    }
}
