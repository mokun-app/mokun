// Agents/AgentPermissionGroup.swift
// One group of the permission editor, one row: icon and title on the left, one flow of chips on the
// right (the group's rules, the offers as dashed chips, then the group's own add chip). Layout only;
// AgentEditorModel+Permissions sends the changes to the runtime.

import SwiftUI

struct AgentPermissionGroupView: View {
    @Bindable var model: AgentEditorModel
    let group: AgentGrantGroup
    let items: [AgentGrantItem]
    let offers: [AgentGrantOffer]
    let onConnect: () -> Void

    @State private var isAdding = false
    @State private var webKind = AgentWebKind.fetch
    /// Off: a typed command is allowed exactly as written.
    @State private var usesPlaceholder = false
    /// Servers whose tool list is open.
    @State private var openTools: Set<String> = []

    private var locked: Bool { model.isReadOnly }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                label
                FlowLayout(spacing: 8, fillsWidth: false) {
                    flow
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            ForEach(openConnections) { connection in tools(of: connection) }
                .padding(.leading, Self.labelWidth + 12)
            if usesPlaceholder && isAddingEntry && !locked {
                Text(placeholderHelp)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, Self.labelWidth + 12)
            }
        }
    }

    private enum Entry: Identifiable {
        case item(AgentGrantItem)
        case offer(AgentGrantOffer)

        var id: String {
            switch self {
            case .item(let item): return item.id
            case .offer(let offer): return offer.id
            }
        }
    }

    /// The chips, then the add chip: the last chip and the add chip are one unit, so a wrapping add chip never stands alone.
    /// An open entry field takes its own place, as it is wide.
    @ViewBuilder
    private var flow: some View {
        let entries = items.map(Entry.item) + offers.map(Entry.offer)
        let pairs = !locked && !isAddingEntry && !entries.isEmpty
        ForEach(pairs ? Array(entries.dropLast()) : entries) { entry in view(of: entry) }
        if pairs, let last = entries.last {
            HStack(spacing: 8) {
                view(of: last).frame(maxWidth: Self.pairedChipWidth, alignment: .leading)
                addChip
            }
        } else if !locked {
            addChip
        }
    }

    private var isAddingEntry: Bool { isAdding && (group == .web || group == .commands) }

    @ViewBuilder
    private func view(of entry: Entry) -> some View {
        switch entry {
        case .item(let item): chip(item)
        case .offer(let offer):
            AgentGrantOfferButton(offer: offer, locked: locked) { take(offer) } onDismiss: {
                if case .suggestion(let suggestion)? = offer.dismissal { model.dismissSuggestion(suggestion) }
            }
        }
    }

    /// A chip that travels with the add chip may not push the pair wider than a row; its text truncates in the middle.
    private static let pairedChipWidth: CGFloat = 300

    /// Wide enough for the longest group title, so every row's chips start at one edge.
    private static let labelWidth: CGFloat = 188

    // MARK: Label

    /// The icon and title on the chips' first line; the note is the tooltip and the hint, not a line.
    private var label: some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: icon, size: MokunControlSize.compactIcon)
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
        }
        .frame(width: Self.labelWidth, height: MokunControlSize.row, alignment: .leading)
        .help(note)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityHint(note)
        .accessibilityAddTraits(.isHeader)
    }

    private var icon: String {
        switch group {
        case .connections: return "puzzlepiece.extension"
        case .files: return "folder"
        case .web: return "globe"
        case .commands: return "terminal"
        }
    }

    private var title: String {
        switch group {
        case .connections: return String(localized: "Connections")
        case .files: return String(localized: "Files & folders")
        case .web: return String(localized: "Web")
        case .commands: return String(localized: "Commands and rules")
        }
    }

    private var note: String {
        switch group {
        case .connections: return String(localized: "Apps and services it may use")
        case .files: return String(localized: "Where it may read or write")
        case .web: return String(localized: "Pages it may open, sites it may drive")
        case .commands: return String(localized: "Shell commands and other rules it may use")
        }
    }

    private var addTitle: String {
        switch group {
        case .connections: return String(localized: "New connection…")
        case .files: return String(localized: "Folder")
        case .web: return String(localized: "Site")
        case .commands: return String(localized: "Command")
        }
    }

    private var addAccessibilityTitle: String {
        switch group {
        case .connections: return String(localized: "Add a connection")
        case .files: return String(localized: "Add a folder")
        case .web: return String(localized: "Add a website")
        case .commands: return String(localized: "Add a command")
        }
    }

    /// The group's own add action, last in the flow; a site or command turns it into an entry field in place.
    @ViewBuilder
    private var addChip: some View {
        if isAddingEntry {
            entry
        } else {
            AgentAddButton(title: addTitle, accessibilityTitle: addAccessibilityTitle, action: add)
        }
    }

    private func add() {
        switch group {
        case .connections: onConnect()
        case .files:
            guard let path = MokunFolderPicker.choose(message: String(localized: "Choose a folder this automation may use."))?.path else { return }
            model.apply(.folder(path: path, level: .read))
        case .web, .commands: isAdding = true
        }
    }

    // MARK: Rules

    private func chip(_ item: AgentGrantItem) -> some View {
        let server = connection(of: item)?.server
        let hasTools = item.connected && !(connection(of: item)?.tools.isEmpty ?? true)
        return AgentGrantChip(
            chip: item,
            row: model.row(item.id, rules: item.rules, unused: item.unused),
            locked: locked,
            toolsExpanded: hasTools ? server.map { openTools.contains($0) } : nil,
            onSetAccess: { access in if let change = item.setting(access) { model.apply(change) } },
            onRemove: { model.apply(item.removal) },
            onUndo: { model.apply(item.restore) },
            onToggleTools: { if let server { toggleTools(server) } }
        )
    }

    private func connection(of item: AgentGrantItem) -> AgentGrantSections.Connection? {
        guard case .connection(let server) = item.kind else { return nil }
        return model.permissions.sections.connections.first { $0.server == server }
    }

    private var openConnections: [AgentGrantSections.Connection] {
        let granted = items.filter { $0.status != .removed }.compactMap(connection(of:)).filter { openTools.contains($0.server) }
        let offered = offers.compactMap(\.listsToolsOf)
            .filter { server in openTools.contains(server) && !granted.contains { $0.server == server } }
            .compactMap { server in model.permissions.sections.connections.first { $0.server == server } }
        return granted + offered
    }

    /// An offer for a connection opens its tool list and grants nothing; any other offer is granted by one click.
    private func take(_ offer: AgentGrantOffer) {
        guard let server = offer.listsToolsOf else { return model.accept(offer) }
        toggleTools(server)
    }

    private func toggleTools(_ server: String) {
        if !openTools.insert(server).inserted { openTools.remove(server) }
    }

    private func tools(of connection: AgentGrantSections.Connection) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(connection.label)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
            Toggle(isOn: Binding(
                get: { connection.allTools },
                set: { model.apply(.serverWide(server: connection.server, on: $0)) }
            )) {
                Text("All tools of \(connection.label), also ones added later")
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
            }
            .toggleStyle(.mokunCheckbox)
            .disabled(locked)
            ForEach(connection.tools) { tool in
                Toggle(isOn: Binding(
                    get: { tool.allowed },
                    set: { model.apply(.tool(server: connection.server, tool: tool.name, allowed: $0)) }
                )) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(tool.label)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                        if let hint = tool.hint {
                            Text(hint.caption)
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                }
                .toggleStyle(.mokunCheckbox)
                .disabled(locked || connection.allTools)
            }
        }
        .padding(.leading, MokunControlSize.miniIcon)
    }

    // MARK: Entry

    private var entry: some View {
        let web = group == .web
        return AgentInlineEntry(
            placeholder: web ? "example.com" : "git status",
            accessibilityTitle: web ? String(localized: "Add a website, for example example.com") : String(localized: "Add a command, for example git status"),
            monospaced: !web,
            onAdd: { text in
                guard let change = AgentGrantChange.entry(in: group, web: webKind, placeholder: usesPlaceholder, text: text) else { return false }
                return await model.edit(change)
            },
            onCancel: {
                isAdding = false
                webKind = .fetch
                usesPlaceholder = false
            }
        ) {
            if web { kindMenu } else { placeholderSwitch }
        }
    }

    private var placeholderHelp: String { String(localized: "Allows every command that matches, not only this one.") }

    private var placeholderSwitch: some View {
        let title = String(localized: "Use * as a placeholder")
        return HStack(spacing: 6) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityHidden(true)
            Toggle(title, isOn: $usesPlaceholder)
                .toggleStyle(.mokunSwitch)
                .controlSize(.mini)
                .accessibilityLabel(title)
                .accessibilityHint(placeholderHelp)
        }
        .help(placeholderHelp)
    }

    /// Reading is the default; the other choice lets the agent drive the site in the browser.
    private var kindMenu: some View {
        MokunMenuButton {
            Button(String(localized: "Read")) { webKind = .fetch }
            Button(String(localized: "Operate in browser")) { webKind = .browser }
        } label: {
            HStack(spacing: 4) {
                Text(webKind == .fetch ? String(localized: "Read") : String(localized: "Operate in browser"))
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
            }
            .foregroundStyle(MokunTheme.inkSecondary)
        }
        .fixedSize()
        .accessibilityLabel(String(localized: "What the agent may do on this site"))
    }
}

/// An offer as a dashed "+ …" chip: one click grants it.
struct AgentGrantOfferButton: View {
    let offer: AgentGrantOffer
    let locked: Bool
    let onAccept: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onAccept) { AgentAddLabel(title: offer.label, hint: offer.hint) }
                .buttonStyle(.plain)
                .disabled(locked)
                .accessibilityLabel(String(localized: "Allow \(offer.label)"))
            if offer.dismissal != nil && !locked {
                AgentRemoveButton(help: String(localized: "Dismiss"), label: String(localized: "Dismiss \(offer.label)"), action: onDismiss)
            }
        }
        .agentDashedChipChrome()
    }
}
