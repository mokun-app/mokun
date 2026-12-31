// App/MokunHeaders.swift
// The one pane header, the one page header and the one divider. Tauri twins
// (`ui/primitives/PaneHeader|PageHeader|Divider.tsx`) take their numbers from
// the same names, pinned in `ui/theme/tokens.test.ts`. The canvas / preview
// bar is its own family and does not use these.

import SwiftUI

enum MokunHeaderMetrics {
    /// A pane header is the one-row bar of a side pane or panel.
    static let paneHeight: CGFloat = 36
    static let paneLeadingInset: CGFloat = 14
    static let paneTrailingInset: CGFloat = 8
    static let paneActionSpacing: CGFloat = 2
    /// A page header is the title block of a Settings / Customize / destination page.
    static let pageInset: CGFloat = 32
    static let pageTopInset: CGFloat = 28
    static let pageBottomInset: CGFloat = 20
    /// Leaves room for the dialog's close button.
    static let pageTrailingInset: CGFloat = 64
    static let pageTitleSpacing: CGFloat = 6
    static let pageActionSpacing: CGFloat = 8
}

/// `hairline` separates rows inside a region; `section` separates regions (a
/// header from its body).
enum MokunDividerStrength {
    case hairline
    case section

    var opacity: Double {
        switch self {
        case .hairline: return MokunOpacity.dimmed
        case .section: return MokunOpacity.strong
        }
    }
}

struct MokunDivider: View {
    var strength: MokunDividerStrength = .hairline
    var axis: Axis = .horizontal

    var body: some View {
        Rectangle()
            .fill(MokunTheme.borderSoft.opacity(strength.opacity))
            .frame(width: axis == .vertical ? 1 : nil, height: axis == .horizontal ? 1 : nil)
            .accessibilityHidden(true)
    }
}

/// Fixed-height row of a side pane or panel: live status on the left at
/// caption weight (no title — the selected tab already names the panel) and
/// the borderless toolbar buttons on the right. `.page` aligns it to a page's
/// inset instead of the pane's.
struct MokunPaneHeader<Status: View, Actions: View>: View {
    enum Inset { case pane, page }

    var inset: Inset = .pane
    var divider: MokunDividerStrength?
    @ViewBuilder let status: () -> Status
    @ViewBuilder let actions: () -> Actions

    init(
        inset: Inset = .pane,
        divider: MokunDividerStrength? = nil,
        @ViewBuilder status: @escaping () -> Status,
        @ViewBuilder actions: @escaping () -> Actions
    ) {
        self.inset = inset
        self.divider = divider
        self.status = status
        self.actions = actions
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: MokunHeaderMetrics.paneActionSpacing) {
                HStack(spacing: 6) {
                    status()
                }
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.middle)
                .accessibilityElement(children: .combine)
                Spacer(minLength: 6)
                actions()
            }
            .padding(.leading, inset == .page ? MokunHeaderMetrics.pageInset : MokunHeaderMetrics.paneLeadingInset)
            .padding(.trailing, inset == .page ? MokunHeaderMetrics.pageInset : MokunHeaderMetrics.paneTrailingInset)
            .frame(height: MokunHeaderMetrics.paneHeight)
            if let divider {
                MokunDivider(strength: divider)
            }
        }
    }
}

extension MokunPaneHeader where Actions == EmptyView {
    init(inset: Inset = .pane, divider: MokunDividerStrength? = nil, @ViewBuilder status: @escaping () -> Status) {
        self.init(inset: inset, divider: divider, status: status, actions: { EmptyView() })
    }
}

/// Pane title in the prose face (like the Design start page and the welcome
/// screen) over a one-line description, trailing actions beside it. `framed`
/// (a shell dialog's detail column) applies the page insets; an unframed
/// header sits in a container that already pads.
struct MokunPageHeader<Actions: View>: View {
    let title: String
    var subtitle: String?
    var framed = true
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        HStack(alignment: .bottom, spacing: MokunHeaderMetrics.pageActionSpacing) {
            VStack(alignment: .leading, spacing: MokunHeaderMetrics.pageTitleSpacing) {
                Text(title)
                    .mokunText(.modalTitle)
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            actions()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, framed ? MokunHeaderMetrics.pageInset : 0)
        .padding(.trailing, framed ? MokunHeaderMetrics.pageTrailingInset : 0)
        .padding(.top, framed ? MokunHeaderMetrics.pageTopInset : 0)
        .padding(.bottom, framed ? MokunHeaderMetrics.pageBottomInset : 0)
    }
}

extension MokunPageHeader where Actions == EmptyView {
    init(title: String, subtitle: String? = nil, framed: Bool = true) {
        self.init(title: title, subtitle: subtitle, framed: framed, actions: { EmptyView() })
    }
}
