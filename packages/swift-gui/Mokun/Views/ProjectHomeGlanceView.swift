import SwiftUI

/// The overview column of the Chats tab: the instructions, what is set in the project's context, and its latest
/// files. Each card leads to the tab that edits it.
struct ProjectHomeGlanceView: View {
    static let width: CGFloat = 300

    let glance: ProjectHomeGlance
    let onEditInstructions: () -> Void
    let onShowFiles: () -> Void
    let onAddReadOnlyFolder: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            instructionsBlock
            contextBlock
            filesBlock
        }
    }

    // MARK: Cards

    private var instructionsBlock: some View {
        ProjectHomeGlanceBlock(title: String(localized: "Instructions")) {
            if glance.instructionPreview != nil {
                Button("Edit", action: onEditInstructions).buttonStyle(.plain).homeLinkStyle()
            }
        } content: {
            if let preview = glance.instructionPreview {
                Text(preview)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(5)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Tell Mokun how to work in this project: tone, formats, what to avoid.")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Add instructions", action: onEditInstructions)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
        }
    }

    private var contextBlock: some View {
        ProjectHomeGlanceBlock(title: String(localized: "Context")) {
            EmptyView()
        } content: {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(glance.facts, id: \.self) { fact in factRow(fact) }
                if let suggestion = glance.suggestion {
                    if !glance.facts.isEmpty { MokunDivider(strength: .hairline) }
                    suggestionRow(suggestion)
                }
            }
        }
    }

    @ViewBuilder
    private func factRow(_ fact: ProjectHomeGlance.Fact) -> some View {
        switch fact {
        case .filesInContext(let count):
            ProjectHomeKnowsRow(icon: "pin", label: String(localized: "Files in context"), value: count.formatted())
        case .workingFolder(let path):
            ProjectHomeKnowsRow(icon: "folder", label: (path as NSString).abbreviatingWithTildeInPath, value: "")
        case .readOnlyPaths(let count):
            ProjectHomeKnowsRow(icon: "lock.open", label: String(localized: "Read-only paths"), value: count.formatted())
        case .memories(let count):
            ProjectHomeKnowsRow(icon: "brain", label: String(localized: "Memory"), value: count.formatted())
        case .indexFailed:
            ProjectHomeKnowsRow(icon: "doc.text.magnifyingglass", label: String(localized: "Index"), value: String(localized: "Failed"))
        }
    }

    private func suggestionRow(_ suggestion: ProjectHomeGlance.Suggestion) -> some View {
        let (title, action): (String, () -> Void) = switch suggestion {
        case .addFiles: (String(localized: "Add files"), onShowFiles)
        case .addReadOnlyFolder: (String(localized: "Add a read-only folder"), onAddReadOnlyFolder)
        }
        return Button(action: action) {
            Label(title, systemImage: "plus")
                .font(MokunType.chrome(MokunType.body, weight: .medium))
        }
        .buttonStyle(.plain)
        .homeLinkStyle()
    }

    private var filesBlock: some View {
        ProjectHomeGlanceBlock(title: String(localized: "Recent files")) {
            if glance.fileCount > 0 {
                Button { onShowFiles() } label: { Text("All") }
                    .buttonStyle(.plain)
                    .homeLinkStyle()
            }
        } content: {
            if glance.recentFiles.isEmpty {
                Text("Files your chats create show up here.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(glance.recentFiles) { entry in recentRow(entry) }
                }
            }
        }
    }

    private func recentRow(_ entry: ProjectArtifactEntry) -> some View {
        let ext = (entry.fileName as NSString).pathExtension.uppercased()
        return HStack(spacing: 8) {
            if !ext.isEmpty, ext.count <= 5 {
                MokunChip(size: .compact) { Text(verbatim: ext) }
                    .frame(width: MokunControlSize.row + 8)
            } else {
                MokunSymbolImage(name: entry.inspectorArtifact.kind.icon, pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            Text(entry.fileName)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }
}

extension View {
    /// A quiet text link on a home card: the label of "Edit", "All", "Add …".
    func homeLinkStyle() -> some View {
        font(MokunType.chrome(MokunType.body, weight: .medium))
            .foregroundStyle(MokunTheme.ink)
    }
}

/// One card of a home's overview column: a title, an optional accessory and the content.
struct ProjectHomeGlanceBlock<Accessory: View, Content: View>: View {
    let title: String
    private let accessory: Accessory
    private let content: Content

    init(title: String, @ViewBuilder accessory: () -> Accessory, @ViewBuilder content: () -> Content) {
        self.title = title
        self.accessory = accessory()
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: title).mokunSectionTitle()
                Spacer(minLength: 8)
                accessory
            }
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .homeCard()
    }
}

/// One line of "what this project knows": glyph, label, value.
struct ProjectHomeKnowsRow: View {
    let icon: String
    let label: String
    let value: String

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: MokunControlSize.miniIcon)
            Text(label)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
            Spacer(minLength: 8)
            Text(value)
                .font(MokunType.chrome(MokunType.body, weight: .semibold).monospacedDigit())
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }
}
