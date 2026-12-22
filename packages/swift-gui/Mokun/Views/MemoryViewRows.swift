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

// MARK: - Memory Row

struct MemoryRowView: View {
    let memory: MokunAPIService.MemoryRecord
    let isDeleting: Bool
    let onEdit: () -> Void
    let onDelete: () -> Void

    @State private var isHovering = false

    private var isSummary: Bool {
        memory.topic.hasSuffix("-summary") || memory.tags.contains("compacted")
    }

    private var confidenceLabel: String {
        switch memory.confidence {
        case 0.9...: return String(localized: "High", comment: "Memory confidence")
        case 0.6..<0.9: return String(localized: "Med", comment: "Memory confidence: medium (short)")
        default: return String(localized: "Low", comment: "Memory confidence")
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            categoryPill

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    if isSummary {
                        MokunSymbolImage(name: "rectangle.stack.fill", pointSize: MokunIconSize.tiny, weight: .regular)
                            .foregroundStyle(MokunTheme.accent)
                            .help("Auto-generated summary of merged memories")
                    }
                    Text(memory.topic)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Spacer()
                    Text(confidenceLabel)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                    Text(MokunRelativeAge.text(sinceMilliseconds: memory.createdAt, style: .compact))
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Text(memory.content)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)

                if !memory.tags.isEmpty {
                    HStack(spacing: 4) {
                        ForEach(memory.tags.prefix(4), id: \.self) { tag in
                            Text("#\(tag)")
                                .font(MokunType.chrome(MokunType.bodySmall))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                }
            }

            rowActions
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(isHovering ? 0.95 : 0.75), lineWidth: 1)
                )
        )
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: isHovering)
        .mokunContextMenu {
            Button("Edit…", action: onEdit)
            Button("Delete…", role: .destructive, action: onDelete)
        }
    }

    private var categoryPill: some View {
        Text(memoryCategoryLabel(memory.category))
            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(categoryColor(memory.category))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(
                categoryColor(memory.category).opacity(MokunOpacity.tint),
                in: RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
            )
            .frame(minWidth: 70, alignment: .center)
            .padding(.top, 2)
    }

    @ViewBuilder
    private var rowActions: some View {
        if isDeleting {
            MokunSpinner()
                .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
        } else {
            HStack(spacing: 2) {
                MokunToolbarButton(systemImage: MokunSymbol.edit, help: "Edit this memory", action: onEdit)
                MokunToolbarButton(systemImage: "trash", help: "Delete this memory", action: onDelete)
            }
            .opacity(isHovering ? 1 : 0.35)
        }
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
