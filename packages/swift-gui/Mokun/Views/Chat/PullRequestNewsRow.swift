import MokunGUIKit
import SwiftUI

/// News on the pull request the chat looks after: one quiet line each, not a user bubble.
struct PullRequestNewsRow: View {
    let news: PullRequestNews

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(news.items.enumerated()), id: \.offset) { _, item in
                PullRequestNewsLine(number: news.number, item: item)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
    }
}

private struct PullRequestNewsLine: View {
    let number: Int
    let item: PullRequestNews.Item

    @Environment(\.chatFontSize) private var fontSize

    private var isCheck: Bool { item.kind == "check_failed" }

    private var headline: String {
        isCheck
            ? String(localized: "Check failed in #\(number)")
            : String(localized: "\(item.author ?? "") commented on #\(number)")
    }

    /// The check, or the line of code a comment is about.
    private var subject: String? {
        guard !isCheck else { return item.name }
        return item.path.map { path in item.line.map { "\(path):\($0)" } ?? path }
    }

    private var link: URL? { item.url.flatMap { URL(string: $0) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let link {
                Button { ChatLinkOpenPolicy.open(link) } label: { head }
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
                    .help("Open in browser")
            } else {
                head
            }
            if !isCheck, let text = item.text?.nilIfEmpty {
                Text(verbatim: text)
                    .font(MokunType.chatChrome(fontSize, offset: -2))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(4)
                    .textSelection(.enabled)
                    .padding(.leading, MokunIconSize.control + 8)
            }
        }
    }

    private var head: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            MokunSymbolImage(name: isCheck ? "xmark" : "bubble.left", pointSize: MokunIconSize.tiny, weight: .bold)
                .foregroundStyle(isCheck ? MokunTheme.danger : MokunTheme.inkMuted)
                .frame(width: MokunIconSize.control)
                .accessibilityHidden(true)
            Text(headline)
                .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .layoutPriority(1)
            if let subject {
                Text(verbatim: subject)
                    .font(MokunType.mono(MokunType.monoCaption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
        .contentShape(Rectangle())
    }
}
