import SwiftUI

// MARK: - Category color (shared)

/// Category tints come from the themed `ProjectPalette` (light/dark aware),
/// never system colors.
func categoryColor(_ category: String) -> Color {
    switch category {
    case "decision":          return ProjectPalette.resolve("plum").color
    case "convention":        return ProjectPalette.resolve("indigo").color
    case "project-structure": return MokunTheme.accent
    case "fact":              return ProjectPalette.resolve("sage").color
    case "context":           return ProjectPalette.resolve("teal").color
    case "mistake":           return ProjectPalette.resolve("rose").color
    case "preference":        return ProjectPalette.resolve("terracotta").color
    default:                  return MokunTheme.inkMuted
    }
}

/// The categories a memory can be saved under, in the order the add sheet offers them.
let memoryCategories = ["fact", "decision", "convention", "preference", "context", "project-structure"]

/// What the memory sheet hands back: a new memory, or the edited fields of an existing one.
struct MemoryDraft {
    let category: String
    let topic: String
    let content: String
    let tags: [String]
}

/// Display name of a memory category; unknown ids fall back to the id itself.
func memoryCategoryLabel(_ category: String) -> String {
    switch category {
    case "decision":          return String(localized: "Decision", comment: "Memory category")
    case "convention":        return String(localized: "Convention", comment: "Memory category")
    case "project-structure": return String(localized: "Project structure", comment: "Memory category")
    case "fact":              return String(localized: "Fact", comment: "Memory category")
    case "context":           return String(localized: "Context", comment: "Memory category")
    case "mistake":           return String(localized: "Mistake", comment: "Memory category")
    case "preference":        return String(localized: "Preference", comment: "Memory category")
    default:                  return category.replacingOccurrences(of: "-", with: " ").capitalized
    }
}

/// What a filter chip calls a category: it names many memories, a row's category names one.
func memoryCategoryPluralLabel(_ category: String) -> String {
    switch category {
    case "decision":   return String(localized: "Decisions", comment: "Memory category, plural: filter chip")
    case "convention": return String(localized: "Conventions", comment: "Memory category, plural: filter chip")
    case "fact":       return String(localized: "Facts", comment: "Memory category, plural: filter chip")
    case "preference": return String(localized: "Preferences", comment: "Memory category, plural: filter chip")
    case "mistake":    return String(localized: "Mistakes", comment: "Memory category, plural: filter chip")
    default:           return memoryCategoryLabel(category)
    }
}

/// A category's glyph in its color: the filter chip's mark and the row's.
struct MemoryCategoryGlyph: View {
    let category: String
    let pointSize: CGFloat

    static func symbol(_ category: String) -> String {
        switch category {
        case "decision":          return "checkmark.circle"
        case "convention":        return "list.bullet"
        case "project-structure": return "folder"
        case "fact":              return "bookmark"
        case "context":           return "calendar"
        case "mistake":           return "exclamationmark.triangle"
        case "preference":        return "heart"
        default:                  return "tag"
        }
    }

    var body: some View {
        MokunSymbolImage(name: Self.symbol(category), pointSize: pointSize, weight: .medium)
            .foregroundStyle(categoryColor(category))
    }
}

/// The words a memory row says about its record. Pure.
enum MemoryRowText {
    enum Confidence { case high, medium, low }

    static func confidence(_ value: Double) -> Confidence {
        switch value {
        case 0.9...: return .high
        case 0.6..<0.9: return .medium
        default: return .low
        }
    }

    static func label(_ confidence: Confidence) -> String {
        switch confidence {
        case .high: return String(localized: "High confidence", comment: "Memory confidence")
        case .medium: return String(localized: "Medium confidence", comment: "Memory confidence")
        case .low: return String(localized: "Low confidence", comment: "Memory confidence")
        }
    }

    static func isSummary(_ memory: MokunAPIService.MemoryRecord) -> Bool {
        memory.topic.hasSuffix("-summary") || memory.tags.contains("compacted")
    }

    /// The line under a closed row's title: only what sets this memory apart, nil for an ordinary one.
    /// What Mokun picks up by itself is saved at medium confidence, so that level is ordinary too.
    static func note(_ memory: MokunAPIService.MemoryRecord) -> String? {
        if isSummary(memory) { return String(localized: "Automatic summary", comment: "Memory row: merged by Mokun") }
        return confidence(memory.confidence) == .low ? label(.low) : nil
    }

    /// The opened row's facts: age, confidence, tags.
    static func meta(_ memory: MokunAPIService.MemoryRecord, now: Date = Date()) -> String {
        let age = MokunRelativeAge.text(sinceMilliseconds: memory.createdAt, now: now)
        let saved = String(localized: "Saved \(age)", comment: "Memory row; the value is an age such as '3h ago'")
        let tags = memory.tags.map { "#\($0)" }.joined(separator: " ")
        return [saved, label(confidence(memory.confidence)), tags].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

// MARK: - Memory Row

/// One memory in a `SettingsCard`: its category's glyph, the title column and the text column. A click opens
/// the row in place: the whole text, then where the memory comes from.
struct MemoryRowView: View {
    let memory: MokunAPIService.MemoryRecord
    let isOpen: Bool
    /// The list is too narrow for two columns: the title stands over the text.
    let isStacked: Bool
    let isDeleting: Bool
    let onToggle: () -> Void
    let onEdit: () -> Void
    let onDelete: () -> Void

    private enum Target: Hashable { case row, edit, delete }

    @State private var isHovering = false
    @FocusState private var focus: Target?

    private var showsActions: Bool { isHovering || isOpen || focus != nil }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Button(action: onToggle) {
                HStack(alignment: .top, spacing: 10) {
                    MemoryCategoryGlyph(category: memory.category, pointSize: MokunIconSize.toolbar)
                        .frame(width: MokunIconSize.large)
                        .accessibilityLabel(memoryCategoryLabel(memory.category))
                    columns
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle().inset(by: -SettingsMetrics.rowVerticalInset))
            }
            .buttonStyle(.mokunFocusablePlain)
            .focused($focus, equals: .row)
            .accessibilityValue(isOpen ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .accessibilityAction(named: "Edit…", onEdit)
            .accessibilityAction(named: "Delete…", onDelete)
            rowActions
        }
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: showsActions)
        .mokunContextMenu {
            Button("Edit…", action: onEdit)
            Button("Delete…", role: .destructive, action: onDelete)
        }
    }

    @ViewBuilder
    private var columns: some View {
        if isStacked {
            VStack(alignment: .leading, spacing: 4) {
                title
                text
            }
        } else {
            HStack(alignment: .top, spacing: 16) {
                title.frame(width: MemoryListMetrics.titleWidth, alignment: .leading)
                text.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private var title: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(memory.topic)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(isOpen ? nil : MemoryListMetrics.closedLines)
            // The opened row says it in full below its text.
            if let note = MemoryRowText.note(memory), !isOpen || MemoryRowText.isSummary(memory) {
                Text(note)
                    .mokunTier(.detail)
                    .help(MemoryRowText.isSummary(memory) ? Text("Auto-generated summary of merged memories") : Text(note))
            }
        }
        .multilineTextAlignment(.leading)
    }

    private var text: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(memory.content)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(isOpen ? nil : MemoryListMetrics.closedLines)
                .fixedSize(horizontal: false, vertical: true)
            if isOpen {
                VStack(alignment: .leading, spacing: 4) {
                    Text(MemoryRowText.meta(memory)).mokunTier(.detail)
                    if memory.fromOutsideContent == true { outsideNote }
                }
            }
        }
        .multilineTextAlignment(.leading)
    }

    private var outsideNote: some View {
        HStack(spacing: 4) {
            MokunSymbolImage(name: "globe", pointSize: MokunIconSize.tiny, weight: .regular)
                .accessibilityHidden(true)
            Text("From an outside source")
        }
        .font(MokunTier.detail.font)
        .foregroundStyle(MokunTier.detail.ink)
        .help("The text comes from something Mokun read, such as a web page, not from you.")
    }

    @ViewBuilder
    private var rowActions: some View {
        // The room is reserved, so the text keeps its lines when the buttons appear.
        HStack(spacing: 2) {
            if isDeleting {
                MokunSpinner()
                    .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
            } else {
                MokunToolbarButton(systemImage: MokunSymbol.edit, help: "Edit this memory", size: MokunControlSize.miniIcon, action: onEdit)
                    .focused($focus, equals: .edit)
                MokunToolbarButton(systemImage: "trash", help: "Delete this memory", size: MokunControlSize.miniIcon, action: onDelete)
                    .focused($focus, equals: .delete)
            }
        }
        .frame(width: MokunControlSize.miniIcon * 2 + 2, alignment: .trailing)
        .opacity(showsActions || isDeleting ? 1 : 0)
    }
}

// MARK: - Edit Sheet

struct MemoryEditSheet: View {
    /// The memory being edited; nil while the user adds one.
    let memory: MokunAPIService.MemoryRecord?
    /// False when nothing was saved: the sheet stays open with what the user typed.
    let onSave: (MemoryDraft) async -> Bool

    @Environment(\.dismiss) private var dismiss
    @State private var category: String
    @State private var topic: String
    @State private var content: String
    @State private var tagsText: String
    @State private var isSaving = false

    init(memory: MokunAPIService.MemoryRecord? = nil, onSave: @escaping (MemoryDraft) async -> Bool) {
        self.memory = memory
        self.onSave = onSave
        _category = State(initialValue: memory?.category ?? "fact")
        _topic = State(initialValue: memory?.topic ?? "")
        _content = State(initialValue: memory?.content ?? "")
        _tagsText = State(initialValue: memory?.tags.joined(separator: ", ") ?? "")
    }

    private var parsedTags: [String] { MemoryTagParsing.parse(tagsText) }

    private var canSave: Bool {
        !topic.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isSaving
    }

    var body: some View {
        SettingsSheetScaffold(
            systemImage: memory == nil ? "plus" : MokunSymbol.edit,
            title: memory == nil ? String(localized: "Add memory") : String(localized: "Edit memory"),
            subtitle: memory?.topic,
            minWidth: 460,
            minHeight: 380
        ) {
            if let memory {
                Text(memoryCategoryLabel(memory.category))
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(categoryColor(memory.category))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(
                        categoryColor(memory.category).opacity(MokunOpacity.tint),
                        in: RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                    )
            }
        } content: {
            if memory == nil {
                field(String(localized: "Category")) {
                    SettingsMenuButton(
                        label: String(localized: "Category"),
                        selection: $category,
                        options: memoryCategories.map { SettingsSegmentOption(value: $0, label: memoryCategoryLabel($0)) }
                    )
                }
            }

            field(String(localized: "Topic")) {
                TextField("Topic", text: $topic)
                    .settingsTextFieldChrome()
            }

            field(String(localized: "Content", comment: "Memory text field label")) {
                TextEditor(text: $content)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .scrollContentBackground(.hidden)
                    .frame(minHeight: 120)
                    .padding(6)
                    .background(
                        MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid),
                        in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
            }

            field(String(localized: "Tags (comma-separated)")) {
                TextField("e.g. auth, frontend", text: $tagsText)
                    .settingsTextFieldChrome()
            }
        } footer: {
            Spacer()
            Button("Cancel") { dismiss() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button {
                isSaving = true
                Task {
                    let saved = await onSave(MemoryDraft(
                        category: category,
                        topic: topic.trimmingCharacters(in: .whitespacesAndNewlines),
                        content: content.trimmingCharacters(in: .whitespacesAndNewlines),
                        tags: parsedTags
                    ))
                    isSaving = false
                    if saved { dismiss() }
                }
            } label: {
                if isSaving { MokunSpinner() } else { Text("Save") }
            }
            .buttonStyle(MokunPrimaryButtonStyle())
            .keyboardShortcut(.defaultAction)
            .disabled(!canSave)
        }
    }

    private func field<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
            content()
        }
    }
}

enum MemoryTagParsing {
    /// Comma-separated tags; a tag may hold spaces ("code review"), a leading `#` is dropped.
    static func parse(_ text: String) -> [String] {
        text.split(separator: ",")
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: " #")) }
            .filter { !$0.isEmpty }
    }
}
