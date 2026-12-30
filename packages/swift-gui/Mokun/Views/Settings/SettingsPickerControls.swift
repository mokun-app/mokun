import SwiftUI
import MokunGUIKit

// Settings / Customize controls: the themed menu picker and the
// search field every settings row and Customize pane uses. Tauri
// mirrors them in `apps/tauri-gui/src/features/settings/settings-controls.tsx`.

enum SettingsControlMetrics {
    /// Menu buttons, text fields and the segmented track share one height so
    /// every settings row lines up; compact, so a row stays close to the
    /// sidebar's row rhythm instead of doubling it.
    static let height: CGFloat = 32
}

/// The one themed menu picker for Settings / Customize: raised chrome field,
/// current value + chevrons, checkmark on the selected entry. Replaces stock
/// `.menu` pickers so every dropdown matches the text fields beside it.
struct SettingsMenuButton<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [SettingsSegmentOption<Value>]
    var icon: ((Value) -> String)? = nil
    var placeholder = String(localized: "Default")
    var maxLabelWidth: CGFloat? = nil

    @State private var isHovered = false

    var body: some View {
        MokunMenuButton {
            ForEach(options) { option in
                Button { selection = option.value } label: {
                    if selection == option.value {
                        Label(option.label, systemImage: "checkmark")
                    } else if let icon {
                        Label(option.label, systemImage: icon(option.value))
                    } else {
                        Text(option.label)
                    }
                }
            }
        } label: {
            SettingsPickerFieldLabel(
                text: selectedLabel,
                icon: icon.map { $0(selection) },
                maxLabelWidth: maxLabelWidth,
                isHovered: isHovered
            )
        }
        .fixedSize()
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .accessibilityLabel(label)
        .accessibilityValue(selectedLabel)
    }

    private var selectedLabel: String {
        options.first(where: { $0.value == selection })?.label ?? placeholder
    }
}

/// Closed state of a settings picker: raised chrome field, current value and
/// chevrons. Shared by the menu picker and the catalog model picker.
struct SettingsPickerFieldLabel: View {
    let text: String
    var icon: String? = nil
    var monospaced = false
    var maxLabelWidth: CGFloat? = nil
    /// A project's badge before the name.
    var projectBadge: AgentHomeProject? = nil
    let isHovered: Bool

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        HStack(spacing: 8) {
            if let projectBadge {
                ProjectIconBadge(iconId: projectBadge.iconId, colorId: projectBadge.colorId, size: 20, glyphSize: MokunIconSize.tiny)
            }
            if let icon {
                MokunSymbolImage(name: icon, pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
            }
            Text(text)
                .font(monospaced
                    ? MokunType.mono(MokunType.monoCaption, weight: .medium)
                    : MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(monospaced ? .middle : .tail)
                .frame(maxWidth: maxLabelWidth, alignment: .leading)
            MokunSymbolImage(name: "chevron.up.chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(.horizontal, 12)
        .frame(height: SettingsControlMetrics.height)
        .settingsFieldBackground(shape, fillOpacity: isHovered ? 1 : MokunOpacity.strong)
        .contentShape(shape)
    }
}

/// The one search field of Settings / Customize panes (settings search,
/// skills, registry, models, memories): glyph, plain field, clear button.
struct SettingsSearchField<Trailing: View>: View {
    let prompt: String
    @Binding var text: String
    var accessibilityLabel: String? = nil
    /// For a sheet whose first step is the search: typing goes here, not to its Close button.
    var focusesOnAppear = false
    /// On top of a navigation column: a flat fill at the rows' height, its glyph and text on the rows' edges.
    var isNavigation = false
    @ViewBuilder var trailing: () -> Trailing

    @FocusState private var focused: Bool

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        HStack(spacing: isNavigation ? ShellModalMetrics.sidebarIconGap : 8) {
            MokunSymbolImage(name: "magnifyingglass", pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: isNavigation ? ShellModalMetrics.sidebarIconColumn : nil)
                .accessibilityHidden(true)
            TextField(prompt, text: $text)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .tint(MokunTheme.accent)
                .accessibilityLabel(accessibilityLabel ?? prompt)
                .focused($focused)
            if !text.isEmpty {
                Button {
                    text = ""
                } label: {
                    MokunSymbolImage(name: "xmark.circle.fill", pointSize: MokunIconSize.control, weight: .regular)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.mokunFocusablePlain)
                .help("Clear search")
                .accessibilityLabel("Clear search")
            }
            trailing()
        }
        .padding(.horizontal, 12)
        .frame(height: isNavigation ? MokunControlSize.row : SettingsControlMetrics.height)
        .background { if isNavigation { shape.fill(MokunTheme.chromeFill) } else { Color.clear.settingsFieldBackground(shape) } }
        .focusEffectDisabled()
        .mokunFocusOnAppear(focusesOnAppear) { focused = true }
    }
}

extension SettingsSearchField where Trailing == EmptyView {
    init(prompt: String, text: Binding<String>, accessibilityLabel: String? = nil, focusesOnAppear: Bool = false, isNavigation: Bool = false) {
        self.init(
            prompt: prompt, text: text, accessibilityLabel: accessibilityLabel, focusesOnAppear: focusesOnAppear,
            isNavigation: isNavigation
        ) { EmptyView() }
    }
}

// MARK: - Row controls (stepper, info, option catalog, field chrome)

/// Value + chevron stepper at text-field height.
struct SettingsStepper: View {
    let label: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    var step = 1
    var format: (Int) -> String = { "\($0)" }

    var body: some View {
        let canDecrement = value > range.lowerBound
        let canIncrement = value < range.upperBound
        let shape = RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
        HStack(spacing: 12) {
            Text(format(value))
                .font(MokunType.chrome(MokunType.body, weight: .medium).monospacedDigit())
                .foregroundStyle(MokunTheme.inkSecondary)
            VStack(spacing: 0) {
                arrow("chevron.up", isEnabled: canIncrement) {
                    value = min(range.upperBound, value + step)
                }
                arrow("chevron.down", isEnabled: canDecrement) {
                    value = max(range.lowerBound, value - step)
                }
            }
            .padding(4)
            .frame(height: SettingsControlMetrics.height)
            .settingsFieldBackground(shape)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(format(value))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: value = min(range.upperBound, value + step)
            case .decrement: value = max(range.lowerBound, value - step)
            @unknown default: break
            }
        }
    }

    private func arrow(_ systemImage: String, isEnabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(isEnabled ? MokunTheme.inkSecondary : MokunTheme.inkMuted.opacity(MokunOpacity.faint))
                .frame(width: 24, height: 16)
                .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
        .disabled(!isEnabled)
        // The stepper's adjustable action already speaks for these arrows.
        .accessibilityHidden(true)
    }
}

@MainActor
func settingsTextFieldRow(
    _ label: String,
    detail: String? = nil,
    text: Binding<String>,
    placeholder: String,
    isSecret: Bool = false
) -> some View {
    SettingsRow(title: label, detail: detail) {
        Group {
            if isSecret {
                SecureField(placeholder, text: text)
            } else {
                TextField(placeholder, text: text)
            }
        }
        .settingsTextFieldChrome()
        .frame(width: SettingsMetrics.fieldWidth)
    }
}

/// Clickable ⓘ that opens a compact explanation popover (macOS Settings–style).
struct SettingsInfoButton: View {
    let title: String
    let sections: [(title: String, body: String)]
    @State private var showInfo = false

    var body: some View {
        Button {
            showInfo.toggle()
        } label: {
            MokunSymbolImage(name: "info.circle", pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(showInfo ? MokunTheme.accent : MokunTheme.inkMuted)
                .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
        .help(title)
        .accessibilityLabel("About \(title)")
        .popover(isPresented: $showInfo, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: 12) {
                Text(title)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                ForEach(Array(sections.enumerated()), id: \.offset) { _, section in
                    VStack(alignment: .leading, spacing: 4) {
                        if !section.title.isEmpty {
                            Text(section.title)
                                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                                .foregroundStyle(MokunTheme.ink)
                        }
                        Text(section.body)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .padding(14)
            .frame(width: 300, alignment: .leading)
        }
    }
}

enum SettingsOptionCatalog {
    static var appearanceOptions: [SettingsSegmentOption<MokunAppearanceMode>] {
        MokunAppearanceMode.allCases.map { SettingsSegmentOption(value: $0, label: $0.label) }
    }

    /// Each language in its own name, so it is findable from any UI language.
    static var uiLanguageOptions: [SettingsSegmentOption<String>] {
        [SettingsSegmentOption(value: UiLanguageChoice.system, label: String(localized: "System language"))]
            + UiLanguageChoice.shippedLocalizations().map {
                SettingsSegmentOption(value: $0, label: UiLanguageChoice.endonym($0))
            }
    }

    static var cavemanOptions: [SettingsSegmentOption<String>] {
        [
            SettingsSegmentOption(value: "off", label: String(localized: "Off")),
            SettingsSegmentOption(value: "lite", label: String(localized: "Lite")),
            SettingsSegmentOption(value: "full", label: String(localized: "Full")),
            SettingsSegmentOption(value: "ultra", label: String(localized: "Ultra"))
        ]
    }

    static var toonOutputOptions: [SettingsSegmentOption<String>] {
        [
            SettingsSegmentOption(value: "off", label: String(localized: "Off")),
            SettingsSegmentOption(value: "on", label: String(localized: "On"))
        ]
    }

    static var streamRevealOptions: [SettingsSegmentOption<String>] {
        [
            SettingsSegmentOption(value: "smooth", label: String(localized: "Smooth")),
            SettingsSegmentOption(value: "instant", label: String(localized: "Instant"))
        ]
    }

    static var notificationLevelOptions: [SettingsSegmentOption<String>] {
        [
            SettingsSegmentOption(value: "off", label: String(localized: "Off")),
            SettingsSegmentOption(value: "important", label: String(localized: "Important")),
            SettingsSegmentOption(value: "all", label: String(localized: "All"))
        ]
    }

    static var toolDensityOptions: [SettingsSegmentOption<String>] {
        ChatToolDensity.allCases.map { SettingsSegmentOption(value: $0.rawValue, label: $0.label) }
    }

    static var toonDelimiterOptions: [SettingsSegmentOption<String>] {
        [
            SettingsSegmentOption(value: "comma", label: String(localized: "Comma", comment: "TOON output delimiter")),
            SettingsSegmentOption(value: "tab", label: String(localized: "Tab", comment: "TOON output delimiter: the tab character")),
            SettingsSegmentOption(value: "pipe", label: String(localized: "Pipe", comment: "TOON output delimiter: the | character"))
        ]
    }
}

struct SettingsTextFieldChrome: ViewModifier {
    func body(content: Content) -> some View {
        content
            .textFieldStyle(.plain)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .tint(MokunTheme.accent)
            .padding(.horizontal, 12)
            .frame(height: SettingsControlMetrics.height)
            .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
            .focusEffectDisabled()
    }
}

extension View {
    func settingsTextFieldChrome() -> some View {
        modifier(SettingsTextFieldChrome())
    }
}
