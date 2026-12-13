import SwiftUI

// Controls of the project forms: the New project sheet, a project home's Settings tab and its sources.

struct ContextRow: View {
    let title: String
    let subtitle: String
    let icon: String
    let onRemove: () -> Void
    /// What the × says when it does not remove `title` itself.
    var removeHelp: String? = nil

    var body: some View {
        HStack(spacing: 10) {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.accent)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Text(subtitle)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            MokunToolbarButton(systemImage: "xmark", help: removeHelp.map { .verbatim($0) } ?? "Remove \(title)", action: onRemove)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
    }
}

struct MemoryLinkRow: View {
    let title: String
    let isLinked: Bool
    let onToggle: () -> Void

    var body: some View {
        Button(action: onToggle) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: isLinked ? "link.circle.fill" : "link.circle", pointSize: MokunIconSize.toolbar, weight: .medium)
                    .foregroundStyle(isLinked ? MokunTheme.accent : MokunTheme.inkMuted)
                    .frame(width: 22)
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 0)
                Text(isLinked ? String(localized: "Linked") : String(localized: "Link"))
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(isLinked ? MokunTheme.accent : MokunTheme.inkMuted)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
        .accessibilityAddTraits(isLinked ? .isSelected : [])
    }
}

struct EmptyProjectContextRow: View {
    let text: String

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
            .padding(.horizontal, 10)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
                    )
            )
    }
}

struct NewChatProjectSheet: View {
    @Binding var name: String
    @Binding var icon: String
    @Binding var color: String
    let onCancel: () -> Void
    let onCreate: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                ProjectIconBadge(iconId: icon, colorId: color, size: 40, glyphSize: 20, emphasized: true)
                VStack(alignment: .leading, spacing: 6) {
                    Text("New project")
                        .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text("Give this chat space a memory and a little bit of purpose.")
                        .font(MokunType.chrome(MokunType.sectionTitle))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("Name")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                ProjectTextField(String(localized: "Launch plan, research notes, spreadsheet review..."), text: $name)

                Text("Icon & color")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.top, 4)
                ProjectAppearancePicker(
                    selectedIcon: icon,
                    selectedColor: color,
                    onSelectIcon: { icon = $0 },
                    onSelectColor: { color = $0 }
                )
            }

            HStack {
                Spacer()
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button("Create", action: onCreate)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .mokunActionRow()
        }
        .padding(24)
        .frame(width: 440)
        .background(MokunTheme.windowBackground.ignoresSafeArea())
    }
}

struct ProjectAppearancePicker: View {
    let selectedIcon: String?
    let selectedColor: String?
    let onSelectIcon: (String) -> Void
    let onSelectColor: (String) -> Void

    private let iconColumns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 8)

    private var resolvedColorId: String {
        ProjectPalette.resolve(selectedColor).id
    }

    private var activeColor: Color {
        ProjectPalette.resolve(selectedColor).color
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // Color swatches
            HStack(spacing: 8) {
                ForEach(ProjectPalette.colors) { swatch in
                    Button {
                        onSelectColor(swatch.id)
                    } label: {
                        Circle()
                            .fill(swatch.color)
                            .frame(width: 24, height: 24)
                            .overlay(
                                Circle()
                                    .stroke(MokunTheme.ink.opacity(swatch.id == resolvedColorId ? 0.85 : 0), lineWidth: 2)
                                    .padding(-2)
                            )
                    }
                    .buttonStyle(.plain)
                    .help(swatch.label)
                }
                Spacer()
            }

            // Icon grid
            LazyVGrid(columns: iconColumns, spacing: 8) {
                ForEach(PhosphorIcons.catalog) { icon in
                    let isSelected = icon.id == PhosphorIcons.resolve(selectedIcon).id
                    Button {
                        onSelectIcon(icon.id)
                    } label: {
                        PhosphorGlyph(scalar: icon.scalar, size: 16)
                            .foregroundStyle(isSelected ? activeColor : MokunTheme.inkSecondary)
                            .frame(width: 32, height: 32)
                            .background(
                                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                    .fill(isSelected ? activeColor.opacity(MokunOpacity.tint) : MokunTheme.chromeRaised.opacity(MokunOpacity.dimmed))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                            .stroke(isSelected ? activeColor.opacity(MokunOpacity.strong) : MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: isSelected ? 1.4 : 1)
                                    )
                            )
                    }
                    .buttonStyle(.plain)
                    .help(icon.label)
                }
            }
        }
    }
}

/// The project's badge as a button: the colour swatches and the icon grid open in a popover, so the grid does
/// not sit in the page.
struct ProjectLookButton: View {
    let selectedIcon: String?
    let selectedColor: String?
    let onSelectIcon: (String) -> Void
    let onSelectColor: (String) -> Void
    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 8) {
                ProjectIconBadge(
                    iconId: selectedIcon, colorId: selectedColor,
                    size: MokunControlSize.row - 4, glyphSize: MokunIconSize.toolbar, emphasized: true
                )
                MokunSymbolImage(name: "chevron.up.chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
        .help("Icon & color")
        .accessibilityLabel(String(localized: "Icon & color"))
        .popover(isPresented: $isOpen, arrowEdge: .bottom) {
            ProjectLookPopover(
                selectedIcon: selectedIcon, selectedColor: selectedColor,
                onSelectIcon: onSelectIcon, onSelectColor: onSelectColor
            )
        }
    }
}

/// What the look button opens: the picker in a scroll view of its own, the one place the icon grid lives.
struct ProjectLookPopover: View {
    let selectedIcon: String?
    let selectedColor: String?
    let onSelectIcon: (String) -> Void
    let onSelectColor: (String) -> Void

    static let size = CGSize(width: 360, height: 380)

    var body: some View {
        ScrollView {
            ProjectAppearancePicker(
                selectedIcon: selectedIcon, selectedColor: selectedColor,
                onSelectIcon: onSelectIcon, onSelectColor: onSelectColor
            )
            .padding(16)
        }
        .frame(width: Self.size.width, height: Self.size.height)
    }
}

struct ProjectTextField: View {
    private let placeholder: String
    @Binding private var text: String
    @FocusState private var isFocused: Bool

    init(_ placeholder: String, text: Binding<String>) {
        self.placeholder = placeholder
        self._text = text
    }

    var body: some View {
        TextField(placeholder, text: $text)
            .textFieldStyle(.plain)
            .font(MokunType.chrome(MokunType.sectionTitle))
            .foregroundStyle(MokunTheme.ink)
            .tint(MokunTheme.accent)
            .padding(.horizontal, 12)
            .frame(height: 38)
            .background(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid), in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .stroke(isFocused ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: isFocused ? 1.2 : 1)
            )
            .shadow(color: MokunTheme.accentFill.opacity(isFocused ? 0.06 : 0), radius: 8, y: 2)
            .focused($isFocused)
            .focusEffectDisabled()
    }
}

struct ProjectTextEditor: View {
    /// The visible title above the editor; VoiceOver reads it as the field's name.
    let title: String
    @Binding var text: String
    let height: CGFloat
    @FocusState private var isFocused: Bool

    var body: some View {
        TextEditor(text: $text)
            .accessibilityLabel(title)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .scrollContentBackground(.hidden)
            .tint(MokunTheme.accent)
            .padding(8)
            .frame(height: height)
            .background(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid), in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .stroke(isFocused ? MokunTheme.accentFill.opacity(MokunOpacity.faint) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: isFocused ? 1.2 : 1)
            )
            .shadow(color: MokunTheme.accentFill.opacity(isFocused ? 0.05 : 0), radius: 8, y: 2)
            .focused($isFocused)
            .focusEffectDisabled()
    }
}
