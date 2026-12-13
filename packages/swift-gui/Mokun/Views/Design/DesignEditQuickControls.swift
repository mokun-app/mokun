import SwiftUI

/// The small controls of a text element, shared by the selection bar and the page panel's full fields:
/// size stepper, Bold switch, alignment and the color button with its popover.

/// "− 24 +": the font size by whole pixels.
struct DesignSizeStepper: View {
    let store: DesignEditStore

    var body: some View {
        let size = store.styleValue("font-size")
        HStack(spacing: 2) {
            MokunToolbarButton(systemImage: "minus", help: "Smaller", size: MokunControlSize.miniIcon) {
                store.setStyle("font-size", DesignFontSize.stepped(size, by: -1))
            }
            Text("\(DesignFontSize.points(size))")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .frame(minWidth: 28)
                .accessibilityLabel("Size")
            MokunToolbarButton(systemImage: "plus", help: "Larger", size: MokunControlSize.miniIcon) {
                store.setStyle("font-size", DesignFontSize.stepped(size, by: 1))
            }
        }
    }
}

/// Bold on or off: on from the semibold weights up, a toggle writes 700 or 400.
struct DesignBoldToggle: View {
    let store: DesignEditStore

    var body: some View {
        let weight = store.styleValue("font-weight")
        MokunToolbarButton(
            systemImage: "bold", help: "Bold", isActive: DesignFontWeight.isBold(weight), size: MokunControlSize.miniIcon
        ) { store.setStyle("font-weight", DesignFontWeight.toggled(weight)) }
    }
}

/// The text alignment: left, center or right.
enum DesignTextAlignment: String, CaseIterable, Identifiable {
    case left, center, right

    var id: String { rawValue }

    var symbol: String { "text.align\(rawValue)" }

    var title: LocalizedStringResource {
        switch self {
        case .left: "Align left"
        case .center: "Center"
        case .right: "Align right"
        }
    }

    /// What the element shows now; anything the three do not name (`start`, `justify`) reads as left.
    static func current(_ css: String) -> DesignTextAlignment {
        DesignTextAlignment(rawValue: css) ?? .left
    }
}

/// A menu button that shows the current alignment.
struct DesignAlignmentMenu: View {
    let store: DesignEditStore

    var body: some View {
        let current = DesignTextAlignment.current(store.styleValue("text-align"))
        MokunMenuButton(
            content: {
                ForEach(DesignTextAlignment.allCases) { alignment in
                    Button { store.setStyle("text-align", alignment.rawValue) } label: {
                        if alignment == current {
                            Label(String(localized: alignment.title), systemImage: "checkmark")
                        } else {
                            Label(String(localized: alignment.title), systemImage: alignment.symbol)
                        }
                    }
                }
            },
            label: {
                MokunSymbolImage(name: current.symbol, pointSize: MokunIconSize.control, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                    .contentShape(Rectangle())
            },
            help: String(localized: "Alignment")
        )
        .accessibilityLabel("Alignment")
    }
}

/// The color the element shows now as a dot; it opens the color section in a popover.
struct DesignColorButton: View {
    let store: DesignEditStore
    let kind: DesignElementKind

    @State private var isPresented = false

    private var property: String { kind == .text ? "color" : "background-color" }

    var body: some View {
        let current = store.styleValue(property)
        let resolved = DesignColorChoice.token(of: current, in: store.tokens).map { store.tokenValue($0) } ?? current
        Button { isPresented.toggle() } label: {
            Circle()
                .fill(DesignCSSColor.color(resolved) ?? .clear)
                .frame(width: MokunIconSize.control, height: MokunIconSize.control)
                .overlay(Circle().strokeBorder(MokunTheme.border, lineWidth: 1))
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.toolbarButton))
        .help("Color")
        .accessibilityLabel("Color")
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            DesignEditColorSection(store: store, kind: kind)
                .padding(12)
                .frame(width: 280)
        }
    }
}
