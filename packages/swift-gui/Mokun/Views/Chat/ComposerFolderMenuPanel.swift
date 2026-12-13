// Chat/ComposerFolderMenuPanel.swift
// The menu of the composer's working-folder chip: the rows `ComposerFolderMenu` offers for whose folder it is.

import SwiftUI

struct ComposerFolderMenuPanel: View {
    let folder: String
    /// The index state in a word ("Ready", a percentage); nil shows none.
    let indexLabel: String?
    let items: [ComposerFolderMenu.Item]
    let onSelect: (ComposerFolderMenu.Item) -> Void

    private var name: String { (folder as NSString).lastPathComponent }

    var body: some View {
        ComposerPopoverScaffold(title: folder, width: 340) {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(items, id: \.self) { item in row(item) }
            }
        }
    }

    @ViewBuilder
    private func row(_ item: ComposerFolderMenu.Item) -> some View {
        switch item {
        case .change:
            ComposerMenuRow(icon: "folder.badge.gearshape", title: String(localized: "Change working folder"), subtitle: name) {
                onSelect(item)
            }
        case .useAnotherForChat:
            ComposerMenuRow(
                icon: "folder.badge.gearshape",
                title: String(localized: "Use another folder for this chat"),
                subtitle: String(localized: "The project folder stays for its other chats")
            ) { onSelect(item) }
        case .indexDetails:
            ComposerMenuRow(
                icon: "chart.bar.doc.horizontal",
                title: String(localized: "Index and transcription"),
                subtitle: indexLabel,
                showsChevron: true
            ) { onSelect(item) }
        case .openProjectSettings:
            ComposerMenuRow(icon: "gearshape", title: String(localized: "Open project settings")) { onSelect(item) }
        case .remove(let fallsBack):
            ComposerMenuRow(
                icon: "minus.circle",
                title: String(localized: "Remove working folder"),
                subtitle: fallsBack ? String(localized: "The chat returns to the project folder") : nil
            ) { onSelect(item) }
            .help(fallsBack ? String(localized: "Removes this chat’s own folder; the chat then works in the project folder.") : "")
        }
    }
}
