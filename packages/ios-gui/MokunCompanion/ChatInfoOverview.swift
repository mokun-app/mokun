import MokunGUIKit
import SwiftUI

/// Plan card, then the Files and Sources rows of the chat, as quiet panel cards on the sheet.
struct ChatInfoOverview: View {
    let artifactCount: Int?
    let sources: [MessageCitation]
    let onShowFiles: () -> Void
    @EnvironmentObject var api: CompanionAPI
    @Environment(\.openURL) private var openURL
    @Environment(\.colorScheme) private var colorScheme
    @State private var sourcesOpen = false
    /// Starts as one line ("2/4 · current item"); the list is one tap away.
    @State private var planOpen = false

    var body: some View {
        let todos = api.state.todos ?? []
        let hasFiles = (artifactCount ?? 0) > 0
        let showStatus = RunStatusStrip.isVisible(for: api.state)
        if todos.isEmpty && !hasFiles && sources.isEmpty && !showStatus {
            CompanionEmptyState(
                title: Text(String(localized: "No tasks")),
                systemImage: "checklist",
                message: Text(String(localized: "Mokun's plan for this chat shows up here."))
            )
        } else {
            ScrollView {
                VStack(spacing: CompanionSpace.s12) {
                    if showStatus { card { RunStatusStrip(state: api.state) } }
                    if !todos.isEmpty { planCard(todos) }
                    if hasFiles {
                        disclosureRow(title: String(localized: "Files"), count: artifactCount ?? 0, open: false, action: onShowFiles)
                    }
                    if !sources.isEmpty { sourcesCard }
                }
                .padding(.horizontal, CompanionSpace.s16)
                .padding(.vertical, CompanionSpace.s8)
            }
        }
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        content()
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                    .fill(CompanionTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                            .strokeBorder(CompanionTheme.borderSoft, lineWidth: 1)
                    )
            )
    }

    private func planCard(_ todos: [CompanionTodo]) -> some View {
        let progress = todos.progress
        let current = progress.activeIndex.map { todos[$0] } ?? todos.first { TodoProgressPresentation.isOpenWork($0.status) } ?? todos.last
        return card {
            VStack(alignment: .leading, spacing: CompanionSpace.s10) {
                Button {
                    Haptics.selection()
                    withAnimation(.easeInOut(duration: 0.16)) { planOpen.toggle() }
                } label: {
                    HStack(spacing: CompanionSpace.s8) {
                        if planOpen {
                            Text(String(localized: "Plan"))
                                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                                .foregroundStyle(CompanionTheme.ink)
                            Spacer()
                        }
                        Text(progress.progressLabel)
                            .companionFont(CompanionTheme.chrome(CompanionType.label))
                            .foregroundStyle(planOpen ? CompanionTheme.inkMuted : CompanionTheme.inkSecondary)
                            .monospacedDigit()
                        if !planOpen, let current {
                            Text(verbatim: "·").foregroundStyle(CompanionTheme.border)
                            Text(current.content)
                                .companionFont(CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .lineLimit(1)
                                .truncationMode(.tail)
                            Spacer(minLength: CompanionSpace.s0)
                        }
                        Image(systemName: "chevron.right")
                            .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .rotationEffect(.degrees(planOpen ? 90 : 0))
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(planOpen ? String(localized: "Expanded") : String(localized: "Collapsed"))
                if planOpen {
                    ChatInfoProgressBar(fraction: ChatInfoFacts.progressFraction(progress))
                    VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                        ForEach(Array(todos.enumerated()), id: \.element.id) { index, todo in
                            TodoRow(content: todo.content, status: progress.statuses[index])
                        }
                    }
                }
            }
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s4)
        }
    }

    private var sourcesCard: some View {
        card {
            VStack(spacing: CompanionSpace.s0) {
                disclosureRow(title: String(localized: "Sources"), count: sources.count, open: sourcesOpen, framed: false) {
                    withAnimation(.easeInOut(duration: 0.16)) { sourcesOpen.toggle() }
                }
                if sourcesOpen {
                    ForEach(Array(sources.enumerated()), id: \.offset) { _, source in
                        Button {
                            if let url = source.webURL { openURL(url) }
                        } label: {
                            Label {
                                Text(source.displayTitle)
                            } icon: {
                                sourceIcon(source)
                            }
                                .companionFont(CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.ink)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.horizontal, CompanionSpace.s14)
                                .padding(.vertical, CompanionSpace.s8)
                        }
                        .buttonStyle(.plain)
                        .disabled(source.webURL == nil)
                    }
                }
            }
        }
    }

    /// The site's icon of a loaded page, else the link glyph (a document glyph for a file).
    @ViewBuilder
    private func sourceIcon(_ source: MessageCitation) -> some View {
        if let icon = BrowserPaneFavicon.image(source.favicon) {
            Image(uiImage: icon)
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fit)
                .frame(width: CompanionIconSize.toolbar, height: CompanionIconSize.toolbar)
                .padding(CompanionSpace.s2)
                // A site's icon is drawn for a light page: on a dark surface it gets a light ground.
                .background(
                    colorScheme == .dark ? CompanionTheme.ink.opacity(CompanionOpacity.nearSolid) : Color.clear,
                    in: RoundedRectangle(cornerRadius: CompanionRadius.badge, style: .continuous)
                )
                .accessibilityHidden(true)
        } else {
            Image(systemName: source.webURL == nil ? "doc" : "link")
        }
    }

    private func disclosureRow(
        title: String, count: Int, open: Bool, framed: Bool = true, action: @escaping () -> Void
    ) -> some View {
        let row = Button(action: action) {
            HStack {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.ink)
                Spacer()
                Text(count.formatted())
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .monospacedDigit()
                Image(systemName: "chevron.right")
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .rotationEffect(.degrees(open ? 90 : 0))
            }
            .padding(CompanionSpace.s14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        return Group { if framed { card { row } } else { row } }
    }
}

/// The plan's progress: a thin track with the apricot gradient up to the settled share.
struct ChatInfoProgressBar: View {
    let fraction: Double
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 4

    var body: some View {
        Capsule()
            .fill(CompanionTheme.chromeFill)
            .overlay(alignment: .leading) {
                GeometryReader { proxy in
                    Capsule()
                        .fill(LinearGradient(
                            colors: [CompanionTheme.accentFillTop, CompanionTheme.accentFillBottom],
                            startPoint: .leading, endPoint: .trailing))
                        .frame(width: proxy.size.width * fraction)
                }
            }
            .frame(height: height)
            .accessibilityHidden(true)
    }
}
