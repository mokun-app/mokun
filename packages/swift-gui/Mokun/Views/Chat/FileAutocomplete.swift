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

// MARK: - File Autocomplete Popup

struct FileAutocompletePopup: View {
    let suggestions: [FileSuggestion]
    let selectedIndex: Int
    /// A lookup is in flight: an empty list is not yet "no match".
    let isSearching: Bool
    let onSelect: (FileSuggestion) -> Void

    static let maxVisible = 8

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

            if suggestions.isEmpty, !isSearching {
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
                            ForEach(Array(suggestions.prefix(Self.maxVisible).enumerated()), id: \.element.id) { index, suggestion in
                                FileAutocompleteRow(
                                    suggestion: suggestion,
                                    isSelected: index == selectedIndex
                                )
                                .id(suggestion.id)
                                .mokunTapAction(takesFocus: false) { onSelect(suggestion) }
                            }
                        }
                    }
                    .frame(maxHeight: CGFloat(min(suggestions.count, Self.maxVisible)) * 32)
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
                        .truncationMode(.head)
                }
                // The folder gives way first: names that differ only at their end stay apart.
                Text(suggestion.fileName)
                    .font(MokunType.mono(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .truncationMode(.middle)
                    .layoutPriority(1)
            }
            .lineLimit(1)
            .help(suggestion.path)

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
