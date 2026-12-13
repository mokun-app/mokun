import AppKit
import SwiftUI

/// The pane's start page, in pieces: the hero with its address button, section headings, the
/// favicon tile and the card chrome the rows and tiles share.

/// The icon of a page or server: its favicon centred on a soft tile, else a tinted letter (or the glyph).
struct BrowserSiteTile: View {
    let favicon: String?
    /// What the letter comes from, and with the host what tints it.
    let name: String
    let host: String
    var size: CGFloat = MokunTileSize.lg
    var systemImage: String? = nil

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        Group {
            if let image = BrowserFavicon.image(favicon) {
                Image(nsImage: image)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fit)
                    .frame(width: size * 0.5, height: size * 0.5)
                    .frame(width: size, height: size)
                    .background(shape.fill(MokunTheme.panelMuted))
            } else if let systemImage {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.toolbar, weight: .medium)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .frame(width: size, height: size)
                    .background(shape.fill(MokunTheme.panelMuted))
            } else {
                let tint = BrowserFavicon.tint(forHost: host).color
                Text(verbatim: BrowserLaunchpadFormat.letter(name))
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(tint)
                    .frame(width: size, height: size)
                    .background(shape.fill(tint.opacity(MokunOpacity.tintStrong)))
            }
        }
        .clipShape(shape)
        .overlay(shape.strokeBorder(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
        .accessibilityHidden(true)
    }
}

/// Fill, hairline and hover lift of a launchpad card or tile.
struct BrowserLaunchpadCardChrome: ViewModifier {
    var isHovered = false
    var radius: CGFloat = MokunRadius.panel

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        content
            .background(shape.fill(isHovered ? MokunTheme.chromeRaised : MokunTheme.panelBackground))
            .overlay(shape.strokeBorder(
                isHovered ? MokunTheme.border : MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
            .offset(y: isHovered ? -1 : 0)
            .animation(MokunMotion.quick, value: isHovered)
    }
}

extension View {
    func browserLaunchpadCard(isHovered: Bool = false, radius: CGFloat = MokunRadius.panel) -> some View {
        modifier(BrowserLaunchpadCardChrome(isHovered: isHovered, radius: radius))
    }
}

/// The heading of a section: a small glyph and the eyebrow label.
struct BrowserLaunchpadHeading: View {
    let title: LocalizedStringKey
    let systemImage: String
    var hint: String? = nil

    var body: some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.caption, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text(title).mokunSectionLabel()
            if let hint {
                Text(verbatim: hint)
                    .font(MokunType.mono(MokunType.micro))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A key chord in the look of a key cap.
struct BrowserKeyCap: View {
    let keys: String

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
        Text(verbatim: keys)
            .font(MokunType.mono(MokunType.micro, weight: .medium))
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(shape.fill(MokunTheme.panelMuted))
            .overlay(shape.strokeBorder(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }
}

/// What the pane says before there is a page: the globe, a line about it and the address button.
struct BrowserLaunchpadHero: View {
    let onFocusAddress: () -> Void

    var body: some View {
        let tile = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(spacing: 12) {
            MokunSymbolImage(name: "globe", pointSize: MokunIconSize.display, weight: .medium)
                .foregroundStyle(MokunTheme.accent)
                .frame(width: 48, height: 48)
                .background(tile.fill(MokunTheme.accentFill.opacity(MokunOpacity.tintStrong)))
                .accessibilityHidden(true)
            Text("New page")
                .font(MokunType.chrome(MokunType.headline, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("Type an address above, or open a page from this project.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            BrowserLaunchpadAddressButton(action: onFocusAddress)
                .padding(.top, 8)
        }
        .frame(maxWidth: .infinity)
    }
}

/// The new-tab search box: a pill that hands focus to the header's address field.
private struct BrowserLaunchpadAddressButton: View {
    let action: () -> Void
    @State private var isHovered = false

    var body: some View {
        let shape = Capsule(style: .circular)
        Button(action: action) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: "magnifyingglass", pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text("Address, search or server name")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                BrowserKeyCap(keys: "⌘L")
            }
            .padding(.horizontal, 16)
            .frame(height: MokunControlSize.heroButton)
            .background(shape.fill(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid)))
            .overlay(shape.strokeBorder(
                isHovered ? MokunTheme.border : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunControlSize.heroButton / 2))
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
    }
}

/// Only chords `BrowserPaneShortcuts` really maps.
struct BrowserShortcutHints: View {
    var body: some View {
        HStack(spacing: 16) {
            hint("⌘L", Text("Address"))
            hint("⌘F", Text("Find in page"))
            hint("⌘R", Text(MokunAction.pageReload.label))
        }
        .font(MokunType.chrome(MokunType.caption))
        .foregroundStyle(MokunTheme.inkMuted)
        .frame(maxWidth: .infinity)
    }

    private func hint(_ keys: String, _ label: Text) -> some View {
        HStack(spacing: 6) {
            BrowserKeyCap(keys: keys)
            label
        }
        .accessibilityElement(children: .combine)
    }
}

/// When the page area shows the launchpad: no page at all, or a tab that has no address yet.
enum BrowserLaunchpadPolicy {
    static func showsLaunchpad(_ state: BrowserPaneState?) -> Bool {
        guard let state else { return true }
        return BrowserPane.isBlank(state.url) && !state.loading && state.loadError == nil
    }
}
