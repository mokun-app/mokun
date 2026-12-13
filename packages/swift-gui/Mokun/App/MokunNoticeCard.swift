import SwiftUI

enum MokunNoticeTone {
    case info, success, warning, danger

    var tint: Color {
        switch self {
        case .info: MokunTheme.inkSecondary
        case .success: MokunTheme.success
        case .warning: MokunTheme.warning
        case .danger: MokunTheme.danger
        }
    }

    var systemImage: String {
        switch self {
        case .info: "info.circle.fill"
        case .success: "checkmark.circle.fill"
        case .warning, .danger: "exclamationmark.triangle.fill"
        }
    }
}

/// Notice card metrics, one spec for every in-surface banner. Tauri mirrors
/// them in `noticeMetrics` (`ui/theme/tokens.ts`), pinned in tokens.test.ts.
enum MokunNoticeMetrics {
    static let fillAlpha: Double = 0.1
    static let strokeAlpha: Double = 0.28
    static let glyph: CGFloat = 14
    static let gap: CGFloat = 10
    static let paddingH: CGFloat = 12
    static let paddingV: CGFloat = 8
}

/// The one in-surface notice: a rounded card with the tone at `fillAlpha`
/// fill / `strokeAlpha` stroke, a tone glyph (or a spinner while `isWorking`),
/// an optional bold title, the message, and trailing controls. Tauri
/// `NoticeCard`. Banners compose it; none draws its own tinted rectangle.
struct MokunNoticeCard<Content: View, Trailing: View>: View {
    var tone: MokunNoticeTone = .warning
    var title: String?
    var systemImage: String?
    var isWorking = false
    @ViewBuilder let content: () -> Content
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        let hasTrailing = Trailing.self != EmptyView.self
        HStack(alignment: .top, spacing: MokunNoticeMetrics.gap) {
            if isWorking {
                MokunSpinner(tint: tone.tint)
            } else {
                MokunSymbolImage(name: systemImage ?? tone.systemImage, pointSize: MokunNoticeMetrics.glyph, weight: .semibold)
                    .foregroundStyle(tone.tint)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                if let title {
                    Text(title)
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                }
                content()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if hasTrailing {
                HStack(spacing: 6) { trailing() }
            }
        }
        .padding(.leading, MokunNoticeMetrics.paddingH)
        .padding(.trailing, hasTrailing ? 6 : MokunNoticeMetrics.paddingH)
        .padding(.vertical, hasTrailing ? 5 : MokunNoticeMetrics.paddingV)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(tone.tint.opacity(MokunNoticeMetrics.fillAlpha))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                        .stroke(tone.tint.opacity(MokunNoticeMetrics.strokeAlpha), lineWidth: 1)
                )
        )
        .accessibilityElement(children: .contain)
    }
}

extension MokunNoticeCard where Trailing == EmptyView {
    init(
        tone: MokunNoticeTone = .warning,
        title: String? = nil,
        systemImage: String? = nil,
        isWorking: Bool = false,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.init(tone: tone, title: title, systemImage: systemImage, isWorking: isWorking, content: content) { EmptyView() }
    }
}

/// The message line of a notice: caption-size ink, so every card reads alike.
struct MokunNoticeText: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(MokunTheme.ink)
            .fixedSize(horizontal: false, vertical: true)
    }
}
