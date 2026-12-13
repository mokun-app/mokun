import SwiftUI

/// Spacing and layout of the picked element (Edit mode): padding, margin,
/// corner radius, gap and display, as many of them as `controls` names. A single pixel length also
/// gets a stepper; anything else (`12px 24px`) is edited as CSS text. The runtime decides what
/// is accepted; the preview follows each change.
struct DesignEditSpacingControls: View {
    let store: DesignEditStore
    let controls: [DesignEditControl]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(controls, id: \.self) { control in
                switch control {
                case .padding: lengthRow(String(localized: "Padding"), property: "padding")
                case .margin: lengthRow(String(localized: "Margin"), property: "margin")
                case .radius: lengthRow(String(localized: "Corner radius"), property: "border-radius")
                case .gap: lengthRow(String(localized: "Gap"), property: "gap")
                case .layout: displayRow
                default: EmptyView()
                }
            }
        }
    }

    private func lengthRow(_ title: String, property: String) -> some View {
        let value = store.styleValue(property)
        return HStack(spacing: 8) {
            rowLabel(title)
            TextField(title, text: Binding(get: { value }, set: { store.setStyle(property, $0) }))
                .mokunTextFieldChrome(height: MokunControlSize.compactIcon)
                .accessibilityLabel(title)
            if let pixels = DesignStyleLength.pixels(value) {
                Stepper(title, value: Binding(
                    get: { pixels },
                    set: { store.setStyle(property, DesignStyleLength.css($0)) }
                ), in: 0...400, step: 1)
                .labelsHidden()
            }
        }
    }

    private var displayRow: some View {
        let current = store.styleValue("display")
        return HStack(spacing: 8) {
            rowLabel(String(localized: "Layout"))
            Spacer(minLength: 0)
            SettingsMenuButton(
                label: String(localized: "Layout"),
                selection: Binding(get: { current }, set: { store.setStyle("display", $0) }),
                options: DesignDisplayChoice.options(including: current).map { SettingsSegmentOption(value: $0, label: $0) }
            )
        }
    }

    private func rowLabel(_ title: String) -> some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkSecondary)
            .frame(width: 88, alignment: .leading)
    }
}

/// One control a page declares for itself (Fine-tune): a slider, a menu, a
/// switch or a color picker, labelled in the user's language by the page.
struct DesignTweakRow: View {
    let tweak: DesignTweak
    let store: DesignEditStore

    var body: some View {
        HStack(spacing: 8) {
            Text(tweak.label)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(2)
                .frame(width: 120, alignment: .leading)
            control
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tweak.label)
    }

    @ViewBuilder
    private var control: some View {
        let value = store.tweakValue(tweak)
        switch tweak.kind {
        case .range:
            let number = min(max(value.number ?? tweak.min, tweak.min), tweak.max)
            Slider(
                value: Binding(get: { number }, set: { store.setTweak(tweak, .number($0)) }),
                in: tweak.min...tweak.max,
                step: tweak.step
            )
            .accessibilityLabel(tweak.label)
            .accessibilityValue(tweak.formatted(number))
            Text(tweak.formatted(number))
                .font(MokunType.chrome(MokunType.caption))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(minWidth: 40, alignment: .trailing)
        case .select:
            Spacer(minLength: 0)
            SettingsMenuButton(
                label: tweak.label,
                selection: Binding(
                    get: { value.text ?? tweak.options.first?.value ?? "" },
                    set: { store.setTweak(tweak, .text($0)) }
                ),
                options: tweak.options.map { SettingsSegmentOption(value: $0.value, label: $0.label) }
            )
        case .toggle:
            Spacer(minLength: 0)
            Toggle(tweak.label, isOn: Binding(
                get: { value.flag ?? false },
                set: { store.setTweak(tweak, .flag($0)) }
            ))
            .labelsHidden()
            .toggleStyle(.mokunSwitch)
            .accessibilityLabel(tweak.label)
        case .color:
            let css = value.text ?? ""
            ColorPicker(tweak.label, selection: Binding(
                get: { DesignCSSColor.color(css) ?? .clear },
                set: { store.setTweak(tweak, .text(DesignCSSColor.hex($0))) }
            ), supportsOpacity: false)
            .labelsHidden()
            Text(css)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
            Spacer(minLength: 0)
        }
    }
}
