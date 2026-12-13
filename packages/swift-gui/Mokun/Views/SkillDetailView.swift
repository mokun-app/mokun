// SkillDetailView.swift
// Claude-style detail view for a single skill: metadata, rendered SKILL.md,
// a file tree for complex skills, and export as a .skill package.

import SwiftUI
import AppKit
import UniformTypeIdentifiers

struct SkillDetailView: View {
    @Environment(MokunAPIService.self) private var apiService

    let skill: SkillState
    let onBack: () -> Void

    @State private var viewModel: SkillDetailViewModel
    @State private var isExporting = false
    @State private var isDeleting = false
    @State private var showDeleteConfirm = false
    @State private var renderMarkdown = true

    private var canDelete: Bool { skill.source != "builtin" }

    init(skill: SkillState, onBack: @escaping () -> Void) {
        self.skill = skill
        self.onBack = onBack
        _viewModel = State(initialValue: SkillDetailViewModel())
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            hairline
            metadata
            hairline
            bodySplit
        }
        .task { viewModel.load(apiService: apiService, skillID: skill.id) }
        .onDisappear { viewModel.cancelPendingWork() }
        .mokunAlert(
            "Skill action failed",
            isPresented: Binding(
                get: { viewModel.errorMessage != nil },
                set: { if !$0 { viewModel.errorMessage = nil } }
            )
        ) {
            Button("OK", role: .cancel) { viewModel.errorMessage = nil }
        } message: {
            Text(viewModel.errorMessage ?? String(localized: "Unknown error"))
        }
        .mokunAlert(
            "Delete “\(skill.name)”?", action: .skillDelete,
            isPresented: $showDeleteConfirm,
            titleVisibility: .visible
        ) {
            Button("Delete skill", role: .destructive) { deleteSkill() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This permanently removes the skill folder from disk. This cannot be undone.")
        }
    }

    // MARK: - Header

    private var header: some View {
        HStack(spacing: 10) {
            MokunToolbarButton(systemImage: "chevron.left", help: "Back to all skills", action: onBack)

            MokunToolbarSeparator()

            MokunIconTile(systemImage: MokunSymbol.skill)
            Text(skill.name)
                .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .accessibilityAddTraits(.isHeader)

            Spacer()

            Button(action: exportSkill) {
                if isExporting {
                    MokunSpinner()
                } else {
                    Label("Export .skill", systemImage: "square.and.arrow.up")
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
            .disabled(isExporting)

            if canDelete {
                if isDeleting {
                    MokunSpinner()
                        .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
                } else {
                    MokunToolbarButton(systemImage: "trash", help: "Delete this skill") {
                        showDeleteConfirm = true
                    }
                }
            }
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.vertical, 12)
    }

    // MARK: - Metadata

    private var metadata: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                metaChip(icon: sourceIcon, text: sourceLabel)
                metaChip(icon: "bolt.fill", text: triggerLabel)
                if let cmd = skill.slashCommand, !cmd.isEmpty {
                    metaChip(icon: "terminal", text: cmd.hasPrefix("/") ? cmd : "/\(cmd)")
                }
                Spacer()
            }
            if !skill.description.isEmpty {
                Text(skill.description)
                    .font(MokunType.chrome(MokunType.sectionTitle))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.vertical, 12)
    }

    private var hairline: some View {
        MokunDivider(strength: .section)
    }

    private func metaChip(icon: String, text: String) -> some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.tiny, weight: .semibold)
            Text(text).font(MokunType.chrome(MokunType.body, weight: .medium))
        }
        .foregroundStyle(MokunTheme.inkSecondary)
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background(
            MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
            in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        )
    }

    private var sourceIcon: String {
        switch skill.source {
        case "project": return "folder"
        case "builtin": return "shippingbox"
        case "remote": return "cloud"
        default: return "person"
        }
    }

    private var sourceLabel: String {
        switch skill.source {
        case "project": return String(localized: "This project", comment: "Skill source")
        case "builtin": return String(localized: "Built-in", comment: "Skill source")
        case "remote": return String(localized: "Remote", comment: "Skill source")
        case "global": return String(localized: "Personal · all chats", comment: "Skill source")
        default: return String(localized: "Personal", comment: "Skill source")
        }
    }

    private var triggerLabel: String {
        (skill.slashCommand?.isEmpty == false) ? String(localized: "Slash command + auto") : String(localized: "Auto-detected")
    }

    // MARK: - Body split (file tree + viewer)

    private var bodySplit: some View {
        HStack(spacing: 0) {
            fileTreePanel
                .frame(width: 250)
            Rectangle()
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong))
                .frame(width: 1)
            fileViewer
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var fileTreePanel: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Files")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.horizontal, 14)
                .padding(.top, 12)
                .padding(.bottom, 6)
            if viewModel.isLoadingFiles {
                MokunSpinner().padding(.horizontal, 14)
                Spacer()
            } else {
                ScrollView {
                    SkillFileTreeListView(nodes: viewModel.files, selectedPath: viewModel.selectedPath) { node in
                        viewModel.select(node, apiService: apiService, skillID: skill.id)
                    }
                    .padding(.horizontal, 8)
                    .padding(.bottom, 12)
                }
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .background(MokunTheme.panelMuted.opacity(0.28))
    }

    @ViewBuilder
    private var fileViewer: some View {
        if viewModel.isLoadingFile {
            HStack(spacing: 8) {
                MokunSpinner(tint: MokunTheme.accent)
                Text("Loading…")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let file = viewModel.fileContent {
            VStack(spacing: 0) {
                fileToolbar(file)
                hairline
                fileBody(file)
            }
        } else {
            MokunEmptyState(
                systemImage: "doc.text",
                title: "Select a file",
                text: "Choose a file from the tree to view its contents."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func fileToolbar(_ file: SkillFileContent) -> some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: iconFor(file.relativePath), pointSize: MokunIconSize.inline, weight: .regular)
                .foregroundStyle(MokunTheme.inkMuted)
            Text(file.relativePath)
                .font(MokunType.mono(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
            Spacer()
            if file.truncated {
                Text("truncated")
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.warning)
            }
            if isMarkdown(file.relativePath), !file.isBinary {
                MokunSegmentedControl(
                    segments: [
                        .init(value: true, systemImage: "doc.richtext", title: "Preview", help: "Rendered preview"),
                        .init(value: false, systemImage: "chevron.left.forwardslash.chevron.right", help: LocalizedStringResource("Source", comment: "Show the file source instead of the rendered preview"))
                    ],
                    selection: renderMarkdown,
                    onSelect: { renderMarkdown = $0 }
                )
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    @ViewBuilder
    private func fileBody(_ file: SkillFileContent) -> some View {
        if file.isBinary || file.content == nil {
            MokunEmptyState(
                systemImage: "doc.zipper",
                title: "Binary file",
                text: "\(file.relativePath) is \(byteString(file.size)) and can't be previewed as text."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if isMarkdown(file.relativePath), renderMarkdown {
            ScrollView {
                MarkdownText(file.content ?? "")
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(20)
            }
        } else {
            ScrollView([.vertical, .horizontal]) {
                Text(file.content ?? "")
                    .font(MokunType.mono(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
            }
        }
    }

    @MainActor
    private func exportSkill() {
        let panel = NSSavePanel()
        panel.title = String(localized: "Export skill")
        panel.nameFieldStringValue = "\(skill.id).skill"
        if let skillType = UTType(filenameExtension: "skill") {
            panel.allowedContentTypes = [skillType]
        }
        guard panel.runModal() == .OK, let url = panel.url else { return }
        isExporting = true
        Task {
            defer { Task { @MainActor in isExporting = false } }
            do {
                let result = try await apiService.exportSkill(id: skill.id, destinationPath: url.path)
                await MainActor.run {
                    if !result.success {
                        viewModel.errorMessage = result.error ?? String(localized: "Export failed.")
                    }
                }
            } catch {
                await MainActor.run { viewModel.errorMessage = error.localizedDescription }
            }
        }
    }

    private func deleteSkill() {
        isDeleting = true
        Task {
            do {
                let ok = try await apiService.deleteSkill(id: skill.id)
                await MainActor.run {
                    isDeleting = false
                    if ok {
                        onBack()
                    } else {
                        viewModel.errorMessage = String(localized: "The skill could not be deleted.")
                    }
                }
            } catch {
                await MainActor.run {
                    isDeleting = false
                    viewModel.errorMessage = error.localizedDescription
                }
            }
        }
    }

    // MARK: - Helpers

    private func isMarkdown(_ path: String) -> Bool {
        let lower = path.lowercased()
        return lower.hasSuffix(".md") || lower.hasSuffix(".markdown")
    }

    private func byteString(_ size: Int) -> String {
        ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file)
    }
}

private func iconFor(_ path: String) -> String {
    InspectorArtifact.Kind.forExtension(URL(fileURLWithPath: path).pathExtension).icon
}

// MARK: - File tree

private struct SkillFileTreeListView: View {
    let nodes: [SkillFileNode]
    let selectedPath: String?
    let onSelect: (SkillFileNode) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            ForEach(nodes) { node in
                SkillFileTreeRow(node: node, depth: 0, selectedPath: selectedPath, onSelect: onSelect)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct SkillFileTreeRow: View {
    let node: SkillFileNode
    let depth: Int
    let selectedPath: String?
    let onSelect: (SkillFileNode) -> Void

    @State private var expanded = true

    private var isSelected: Bool { !node.isDirectory && node.relativePath == selectedPath }

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Button {
                if node.isDirectory { expanded.toggle() } else { onSelect(node) }
            } label: {
                HStack(spacing: 6) {
                    if node.isDirectory {
                        MokunSymbolImage(name: expanded ? "chevron.down" : "chevron.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .frame(width: 10)
                        MokunSymbolImage(name: "folder.fill", pointSize: MokunIconSize.inline, weight: .regular)
                            .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.strong))
                    } else {
                        Spacer().frame(width: 10)
                        MokunSymbolImage(name: iconFor(node.name), pointSize: MokunIconSize.inline, weight: .regular)
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    Text(node.name)
                        .font(MokunType.chrome(MokunType.body, weight: isSelected ? .medium : .regular))
                        .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
                .padding(.leading, CGFloat(depth) * 12)
                .padding(.vertical, 4)
                .padding(.horizontal, 6)
                .background(
                    isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear,
                    in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.mokunFocusablePlain)
            .accessibilityAddTraits(isSelected ? .isSelected : [])

            if node.isDirectory, expanded, let children = node.children {
                ForEach(children) { child in
                    SkillFileTreeRow(node: child, depth: depth + 1, selectedPath: selectedPath, onSelect: onSelect)
                }
            }
        }
    }
}
