// Chat/FileAutocomplete.swift
// Floating autocomplete popup for #file references in the chat input.

import SwiftUI

// MARK: - File Suggestion Model

struct FileSuggestion: Identifiable, Equatable {
    let id: String
    let path: String
    let isDirectory: Bool

    var icon: String { isDirectory ? "folder.fill" : "doc.text" }
    var iconColor: Color { isDirectory ? MokunTheme.accent : MokunTheme.inkMuted }

    /// The last path component for display emphasis.
    var fileName: String {
        if let lastSlash = path.lastIndex(of: "/") {
            return String(path[path.index(after: lastSlash)...])
        }
        return path
    }

    /// The parent directory portion (dimmed).
    var parentPath: String {
        if let lastSlash = path.lastIndex(of: "/") {
            return String(path[path.startIndex...lastSlash])
        }
        return ""
    }
}

// MARK: - Workspace File Parser

/// Extracts file paths from the runtime workspace summary: the relative paths
/// listed after its `tree:` line (`refreshWorkspaceSummaryFn`). Header lines
/// (root, git, sandbox) are not files, and a summary without a tree — chat
/// projects, or the boot scan still running — yields no files.
func parseWorkspaceFiles(from summary: String) -> [FileSuggestion] {
    let lines = summary.components(separatedBy: .newlines)
    guard let treeIndex = lines.firstIndex(where: {
        $0.trimmingCharacters(in: .whitespaces) == "tree:"
    }) else { return [] }

    var suggestions: [FileSuggestion] = []
    var seen = Set<String>()
    for line in lines[(treeIndex + 1)...] {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        let isDir = trimmed.hasSuffix("/")
        let path = isDir ? String(trimmed.dropLast()) : trimmed
        guard !path.isEmpty, seen.insert(path).inserted else { continue }
        suggestions.append(FileSuggestion(id: path, path: path, isDirectory: isDir))
    }
    return suggestions
}

// MARK: - Fuzzy Match

/// Simple fuzzy match: all characters of the query appear in order in the target.
func fuzzyMatch(query: String, target: String) -> Bool {
    guard !query.isEmpty else { return true }
    let q = query.lowercased()
    let t = target.lowercased()

    var qi = q.startIndex
    var ti = t.startIndex

    while qi < q.endIndex && ti < t.endIndex {
        if q[qi] == t[ti] {
            qi = q.index(after: qi)
        }
        ti = t.index(after: ti)
    }

    return qi == q.endIndex
}

/// Score a fuzzy match — lower is better. Returns nil if no match.
func fuzzyScore(query: String, target: String) -> Int? {
    guard !query.isEmpty else { return 0 }
    let q = query.lowercased()
    let t = target.lowercased()

    var qi = q.startIndex
    var ti = t.startIndex
    var score = 0
    var lastMatchIndex = -1
    var currentIndex = 0

    while qi < q.endIndex && ti < t.endIndex {
        if q[qi] == t[ti] {
            // Bonus for consecutive matches
            if lastMatchIndex == currentIndex - 1 {
                score -= 1
            }
            // Bonus for matching at start or after separator
            if currentIndex == 0 || (ti > t.startIndex && "/._-".contains(t[t.index(before: ti)])) {
                score -= 2
            }
            lastMatchIndex = currentIndex
            qi = q.index(after: qi)
        } else {
            score += 1
        }
        ti = t.index(after: ti)
        currentIndex += 1
    }

    guard qi == q.endIndex else { return nil }
    return score
}

// MARK: - File Autocomplete Popup

struct FileAutocompletePopup: View {
    let suggestions: [FileSuggestion]
    let selectedIndex: Int
    let onSelect: (FileSuggestion) -> Void

    private let maxVisible = 8

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Header
            HStack(spacing: 6) {
                Image(systemName: "number")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
                Text("File reference")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer()
                Text("↑↓ navigate · ⏎ select · esc dismiss")
                    .font(MokunType.chrome(MokunType.sectionLabel))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)

            Divider().opacity(MokunOpacity.tint)

            if suggestions.isEmpty {
                HStack {
                    Spacer()
                    MokunEmptyState(compact: "No matching files")
                    Spacer()
                }
                .padding(.vertical, 16)
            } else {
                ScrollViewReader { proxy in
                    ScrollView(.vertical, showsIndicators: false) {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(suggestions.prefix(maxVisible).enumerated()), id: \.element.id) { index, suggestion in
                                FileAutocompleteRow(
                                    suggestion: suggestion,
                                    isSelected: index == selectedIndex
                                )
                                .id(suggestion.id)
                                .mokunTapAction(takesFocus: false) { onSelect(suggestion) }
                            }
                        }
                    }
                    .frame(maxHeight: CGFloat(min(suggestions.count, maxVisible)) * 32)
                    .onChange(of: selectedIndex) { _, newIndex in
                        if newIndex < suggestions.count {
                            withAnimation(MokunMotion.quick) {
                                proxy.scrollTo(suggestions[newIndex].id, anchor: .center)
                            }
                        }
                    }
                }
            }
        }
        .frame(width: 360)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 14, x: 0, y: -4)
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
        )
    }
}

// MARK: - File Autocomplete Row

struct FileAutocompleteRow: View {
    let suggestion: FileSuggestion
    let isSelected: Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: suggestion.icon)
                .font(MokunType.glyph(MokunIconSize.inline))
                .foregroundStyle(suggestion.iconColor)
                .frame(width: 16)
                .accessibilityHidden(true)

            // Parent path (dimmed) + file name (bright)
            HStack(spacing: 0) {
                if !suggestion.parentPath.isEmpty {
                    Text(suggestion.parentPath)
                        .font(MokunType.mono(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Text(suggestion.fileName)
                    .font(MokunType.mono(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
            }
            .lineLimit(1)

            Spacer()
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(
            isSelected
                ? MokunTheme.accent.opacity(MokunOpacity.tint)
                : Color.clear
        )
        .contentShape(Rectangle())
    }
}
