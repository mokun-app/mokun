import SwiftUI

/// Shared chrome for the dialogs Settings / Customize present as sheets (MCP
/// project trust, registry skill install, memory edit): icon-tile header with
/// an optional trailing accessory, internal hairline, scrolling body, hairline,
/// footer actions. Same card language as `ShellModalHost`.
struct SettingsSheetScaffold<Accessory: View, Content: View, Footer: View>: View {
    let systemImage: String
    var tint: Color = MokunTheme.accent
    let title: String
    var subtitle: String? = nil
    var minWidth: CGFloat = 520
    var minHeight: CGFloat = 420
    @ViewBuilder let accessory: () -> Accessory
    @ViewBuilder let content: () -> Content
    @ViewBuilder let footer: () -> Footer

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            hairline
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    content()
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            hairline
            HStack(spacing: 10) {
                footer()
            }
            .mokunActionRow()
            .padding(16)
        }
        .frame(minWidth: minWidth, minHeight: minHeight)
        .background(MokunTheme.windowBackground)
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            MokunIconTile(systemImage: systemImage, tint: tint)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            accessory()
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 16)
    }

    private var hairline: some View { settingsDivider() }
}

extension SettingsSheetScaffold where Accessory == EmptyView {
    init(
        systemImage: String,
        tint: Color = MokunTheme.accent,
        title: String,
        subtitle: String? = nil,
        minWidth: CGFloat = 520,
        minHeight: CGFloat = 420,
        @ViewBuilder content: @escaping () -> Content,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        self.init(
            systemImage: systemImage,
            tint: tint,
            title: title,
            subtitle: subtitle,
            minWidth: minWidth,
            minHeight: minHeight,
            accessory: { EmptyView() },
            content: content,
            footer: footer
        )
    }
}
