import MokunGUIKit
import SwiftUI

/// The card's text of what will run: as tall as the dock has room for, and where it is cut it
/// fades, so nobody allows lines without knowing that they are there.
struct PermissionScrollBox<Content: View>: View {
    let maxHeight: CGFloat
    @ViewBuilder let content: () -> Content

    var body: some View {
        ClampedHeightLayout(maxHeight: maxHeight) {
            ScrollView(.vertical) { content() }.mokunScrollCue()
        }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                            .stroke(MokunTheme.borderSoft, lineWidth: 1)
                    )
            )
    }
}

/// The call's arguments as a read-only form: a label above each value, a long or
/// multi-line value in a monospaced block, nested fields indented under their group.
struct PermissionFieldList: View {
    let fields: [PermissionField]
    let maxHeight: CGFloat

    var body: some View {
        PermissionScrollBox(maxHeight: maxHeight) {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(fields.enumerated()), id: \.offset) { _, field in
                    row(field)
                        .padding(.leading, CGFloat(field.depth) * 12)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func row(_ field: PermissionField) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(field.label)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(field.isGroup ? MokunTheme.ink : MokunTheme.inkMuted)
            if !field.isGroup {
                Text(field.value)
                    .font(field.isBlock ? MokunType.mono(MokunType.monoCaption) : MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.ink)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .help(field.hint ?? "")
        .accessibilityElement(children: .combine)
    }
}
