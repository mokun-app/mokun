import MokunGUIKit
import SwiftUI

/// The Mac's Library on the phone: the files of every project — what their chats made and what they saved —
/// with the Mac's filters (kind, type, project) and search. A tap opens the file; saving, deleting and
/// In context stay on the Mac.
struct LibraryPage: View {
    @EnvironmentObject private var api: CompanionAPI
    @State private var listing: LibraryListing?
    @State private var failed = false
    @State private var query = ""
    @State private var kind: ProjectFilesFilter = .all
    @State private var category: LibraryCategory?
    @State private var projectId: String?
    @State private var opening: LibraryOpenTarget?

    private var entries: [LibraryEntry] { listing?.entries ?? [] }

    /// What the kind and type chips count: the selected project's files, every kind and type.
    private var scoped: [LibraryEntry] {
        guard let projectId else { return entries }
        return entries.filter { $0.projectId == projectId }
    }

    private var visible: [LibraryEntry] {
        CompanionLibrary.filter(
            entries, kind: kind, category: category, projectId: projectId, query: query,
            projectName: { listing?.projectName($0) })
    }

    var body: some View {
        List {
            if listing != nil, !entries.isEmpty {
                Section { filterBar }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
            }
            Section {
                ForEach(visible) { row($0) }
            } footer: {
                if listing?.truncated == true {
                    Text("Only the newest files are listed.")
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                }
            }
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Search files and chats"))
        .overlay { emptyState }
        .navigationTitle("Library")
        .navigationBarTitleDisplayMode(.large)
        .task { await load() }
        .refreshable { await load() }
        .pageViewerCover(item: $opening) { target in
            ArtifactDetailView(sessionId: target.sessionId, entry: target.entry.artifact)
        }
    }

    // MARK: - Filters

    private var filterBar: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            CompanionHorizontalStrip {
                HStack(spacing: CompanionSpace.s8) {
                    let counts = CompanionLibrary.counts(scoped)
                    ForEach(ProjectFilesFilter.visible(counts: counts, selected: kind)) { filter in
                        LibraryChip(title: "\(filter.title) \(counts.count(filter).formatted())", isSelected: kind == filter) {
                            kind = filter
                        }
                    }
                    typeMenu
                }
                .padding(.horizontal, CompanionSpace.s2)
            }
            let chips = CompanionLibrary.projectChips(entries, projects: listing?.projects ?? [], selected: projectId)
            if !chips.isEmpty {
                CompanionHorizontalStrip {
                    HStack(spacing: CompanionSpace.s8) {
                        ForEach(chips) { chip in projectChip(chip) }
                    }
                    .padding(.horizontal, CompanionSpace.s2)
                }
                .accessibilityLabel("Filter by project")
            }
        }
        .padding(.vertical, CompanionSpace.s4)
    }

    @ViewBuilder
    private var typeMenu: some View {
        let categories = CompanionLibrary.categories(in: scoped)
        if categories.count > 1 {
            Menu {
                Picker("Filter by type", selection: $category) {
                    Text("All types").tag(LibraryCategory?.none)
                    ForEach(categories) { Text($0.title).tag(Optional($0)) }
                }
            } label: {
                LibraryChipLabel(
                    title: category?.title ?? String(localized: "All types"), systemImage: "line.3.horizontal.decrease",
                    isSelected: category != nil)
            }
            .accessibilityLabel("Filter by type")
        }
    }

    private func projectChip(_ chip: CompanionLibrary.ProjectChip) -> some View {
        let isSelected = projectId == chip.id
        let project = api.projects.first { $0.id == chip.id }
        return Button {
            Haptics.selection()
            projectId = isSelected ? nil : chip.id
        } label: {
            LibraryChipLabel(
                title: "\(chip.name) \(chip.count.formatted())",
                systemImage: ProjectAppearance.symbol(project?.icon),
                symbolColor: ProjectAppearance.color(project?.color),
                isSelected: isSelected, removable: isSelected)
        }
        .buttonStyle(.plain)
    }

    // MARK: - Rows

    private func row(_ entry: LibraryEntry) -> some View {
        let readVia = CompanionLibrary.readingSessionId(for: entry, sessions: api.sessions)
        return Button {
            guard let readVia else { return }
            Haptics.selection()
            opening = LibraryOpenTarget(sessionId: readVia, entry: entry)
        } label: {
            HStack(spacing: CompanionSpace.s12) {
                Image(systemName: ArtifactFileKind.forPath(entry.path).icon)
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.large))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .frame(width: CompanionIconSize.display)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(entry.name)
                        .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
                        .foregroundStyle(CompanionTheme.ink)
                        .lineLimit(1)
                    Text(subtitle(entry, opens: readVia != nil))
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(1)
                }
                Spacer(minLength: CompanionSpace.s4)
                if kind == .all, entry.isInContext { stateMark(String(localized: "In context")) }
            }
            .padding(.vertical, CompanionSpace.s4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .listRowBackground(CompanionTheme.panelBackground)
    }

    /// Project (when every project shows), where the file came from, and when it changed.
    private func subtitle(_ entry: LibraryEntry, opens: Bool) -> String {
        guard opens else { return String(localized: "Open it on your \(api.hostKind.name).") }
        var parts: [String] = []
        if projectId == nil, let name = listing?.projectName(entry.projectId) { parts.append(name) }
        let source = entry.sessionTitle
            ?? ChatFileRowFacts.originText(entry.origin, listedFor: "", chatTitle: { id in api.sessions.first { $0.id == id }?.title })
        if let source, !source.isEmpty { parts.append(source) }
        if let modified = entry.modifiedAt, modified > 0 {
            parts.append(Date(timeIntervalSince1970: modified / 1000).formatted(.relative(presentation: .named, unitsStyle: .abbreviated)))
        }
        return parts.joined(separator: " · ")
    }

    private func stateMark(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .padding(.horizontal, CompanionSpace.s6)
            .padding(.vertical, CompanionSpace.s2)
            .background(CompanionTheme.borderSoft, in: Capsule())
    }

    // MARK: - States

    @ViewBuilder
    private var emptyState: some View {
        if listing == nil, failed {
            CompanionEmptyState(
                title: Text("Couldn't load the Library"), systemImage: "books.vertical",
                message: Text("Update Mokun on your \(api.hostKind.name), then pull to refresh."))
        } else if listing == nil {
            ProgressView()
        } else if entries.isEmpty {
            CompanionEmptyState(
                title: Text("No files yet"), systemImage: "books.vertical",
                message: Text("Files your chats make and save show up here."))
        } else if visible.isEmpty {
            CompanionEmptyState(title: Text("No matching files"), systemImage: "magnifyingglass", message: nil)
        }
    }

    private func load() async {
        if let fresh = await api.listLibrary() {
            listing = fresh
            failed = false
            if let selected = projectId, !fresh.projects.contains(where: { $0.id == selected }) { projectId = nil }
        } else {
            failed = true
        }
    }
}

/// A filter chip: a capsule that fills when selected.
private struct LibraryChip: View {
    let title: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.selection()
            action()
        } label: {
            LibraryChipLabel(title: title, isSelected: isSelected)
        }
        .buttonStyle(.plain)
    }
}

private struct LibraryChipLabel: View {
    let title: String
    var systemImage: String?
    var symbolColor: Color?
    let isSelected: Bool
    /// The selected project chip carries a ✕: tapping it shows every project again.
    var removable = false

    var body: some View {
        HStack(spacing: CompanionSpace.s6) {
            if let systemImage {
                Image(systemName: systemImage)
                    .foregroundStyle(isSelected ? CompanionTheme.onAccent : (symbolColor ?? CompanionTheme.inkSecondary))
                    .accessibilityHidden(true)
            }
            Text(title).lineLimit(1)
            if removable {
                Image(systemName: "xmark")
                    .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .bold))
                    .accessibilityLabel("Show all projects")
            }
        }
        .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
        .foregroundStyle(isSelected ? CompanionTheme.onAccent : CompanionTheme.ink)
        .padding(.horizontal, CompanionSpace.s12)
        .frame(minHeight: CompanionSpace.s32)
        .background {
            if isSelected {
                CompanionAccentFill(shape: Capsule(style: .continuous))
            } else {
                Capsule(style: .continuous)
                    .fill(CompanionTheme.panelBackground)
                    .overlay(Capsule(style: .continuous).stroke(CompanionTheme.borderSoft, lineWidth: 1))
            }
        }
        .hitTarget()
    }
}
