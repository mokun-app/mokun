// Agents/AgentEditorParts.swift
// Pieces of the agent editor: trigger target, instruction field, chip flow
// the Try it out card and the latest test run. Layout only.

import SwiftUI

/// What a trigger sheet edits: a new trigger, or one at an index.
enum AgentTriggerTarget: Identifiable {
    case new
    /// A new trigger that starts as a single date and time (a template that needs one).
    case newOnce
    case edit(Int, AgentTrigger)

    var id: String {
        switch self {
        case .new: return "new"
        case .newOnce: return "new-once"
        case .edit(let index, let trigger): return "edit-\(index)-\(trigger.id)"
        }
    }

    var trigger: AgentTrigger? {
        if case .edit(_, let trigger) = self { return trigger }
        return nil
    }

    /// The interval a new trigger begins with.
    var startsWith: AgentScheduleEvery? {
        if case .newOnce = self { return .once }
        return nil
    }
}

/// The instruction in the prose face, as it will read to the model.
struct AgentInstructionEditor: View {
    @Binding var text: String
    /// Puts the cursor in the field (a template that needs details).
    var focusRequest = false
    /// Shown while the field is empty.
    var placeholder = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        TextEditor(text: $text)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .scrollContentBackground(.hidden)
            .accentColor(MokunTheme.accent)
            .padding(8)
            .frame(minHeight: 160)
            .overlay(alignment: .topLeading) {
                if text.isEmpty, !placeholder.isEmpty {
                    Text(placeholder)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .background(
                MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid),
                in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .stroke(isFocused ? MokunTheme.accentFill.opacity(MokunOpacity.faint) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            )
            .focused($isFocused)
            .focusEffectDisabled()
            .onChange(of: focusRequest) { _, wanted in if wanted { isFocused = true } }
            .mokunFocusOnAppear(focusRequest) { isFocused = true }
    }
}

/// "Skills": the installed skills every run of the agent loads, as removable chips followed by a dashed
/// add chip over the same catalog the chat's skill picker lists.
struct AgentSkillsSection: View {
    @Bindable var model: AgentEditorModel
    @Environment(MokunAPIService.self) private var apiService
    @State private var catalog: [SkillState] = []
    @State private var hasLoaded = false

    private var locked: Bool { model.isReadOnly }

    private var unselected: [SkillState] {
        catalog
            .filter { !model.draft.skills.contains($0.id) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    var body: some View {
        settingsSection(
            String(localized: "Skills"),
            subtitle: String(localized: "Skills every run loads, as if you had picked them in a chat.")
        ) {
            if !locked || !model.draft.skills.isEmpty {
                FlowLayout(spacing: 8, fillsWidth: false) {
                ForEach(model.draft.skills, id: \.self) { id in
                    AgentSkillChip(
                        text: name(of: id),
                        removable: !locked,
                        unresolved: hasLoaded && !catalog.contains { $0.id == id }
                    ) { model.draft.skills.removeAll { $0 == id } }
                }
                if !locked { addMenu }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .task {
            catalog = await apiService.loadSkillsCached()
            hasLoaded = true
        }
    }

    private var addMenu: some View {
        MokunMenuButton {
            if unselected.isEmpty {
                Button(catalog.isEmpty ? String(localized: "No skills installed") : String(localized: "Every installed skill is chosen.")) {}
                    .disabled(true)
            }
            ForEach(unselected) { skill in
                Button(skill.name) { model.draft.skills.append(skill.id) }
            }
        } label: {
            AgentAddLabel(title: String(localized: "Add skill"))
                .agentDashedChipChrome()
        }
        .fixedSize()
        .accessibilityLabel(String(localized: "Add skill"))
    }

    /// The installed skill's name; the id while the catalog is loading or no longer lists it.
    private func name(of id: String) -> String {
        catalog.first { $0.id == id }?.name ?? id
    }
}

/// A chosen skill: the same chip shape as an allowed website; a skill the catalog no longer lists keeps a warning mark.
private struct AgentSkillChip: View {
    let text: String
    let removable: Bool
    let unresolved: Bool
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: MokunSymbol.skill, pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityHidden(true)
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            if unresolved {
                MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.caption, weight: .semibold)
                    .foregroundStyle(MokunTheme.warning)
                    .help(String(localized: "This skill is no longer installed."))
                    .accessibilityLabel(String(localized: "This skill is no longer installed."))
            }
            if removable {
                AgentRemoveButton(
                    help: String(localized: "Remove this skill"),
                    label: String(localized: "Remove \(text)"),
                    action: onRemove
                )
            }
        }
        .agentChipChrome()
    }
}

extension View {
    /// The panel look of the inspector column beside the editor cards.
    func agentInspectorCard() -> some View {
        padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .agentCardBackground()
    }

    /// The card fill and hairline every agent panel shares.
    func agentCardBackground() -> some View {
        background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
    }
}

/// "Try it out": the safe dry run first, then the test run that really happens. What each does is the button's help.
struct AgentTryItCard: View {
    let model: AgentEditorModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Button { model.startDryRun() } label: {
                    HStack(spacing: 8) {
                        model.isDryRunning ? Text("Running…") : Text("Dry run")
                        Text("Safe")
                            .font(MokunType.chrome(MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.success)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 2)
                            .background(MokunTheme.success.opacity(MokunOpacity.tint), in: Capsule())
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                .disabled(!model.canDryRun)
                .help("Runs the automation once as a chat you watch. Built-in writes are only listed; tools of connected apps ask before they run.")
                if model.isDryRunning {
                    Button("Stop watching") { model.stopWatchingDryRun() }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                }
            }
            Divider().overlay(MokunTheme.borderSoft)
            Button { model.testRun() } label: {
                Label {
                    if model.isTesting {
                        Text("Starting…")
                    } else if model.startsAfterSaving {
                        Text("Save and start test run")
                    } else {
                        Text("Start test run")
                    }
                } icon: {
                    Image(systemName: "play").accessibilityHidden(true)
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            .disabled(!model.canTestRun)
            .help(model.startsAfterSaving
                ? String(localized: "Saves your changes, then runs the automation once for real as a chat you watch, with your usual approvals. Whatever it does is done.")
                : String(localized: "Runs the saved automation once for real as a chat you watch, with your usual approvals. Whatever it does is done."))
        }
        .agentInspectorCard()
    }
}

/// The latest test run: when, how long, its steps, the closing text, and a way into the chat.
struct AgentTestRunPanel: View {
    let model: AgentEditorModel
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let run = model.latestTest {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    MokunIconTile(systemImage: "play", size: MokunControlSize.compactIcon)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Test run")
                            .font(MokunType.chrome(MokunType.body, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                        Text(subtitle(run))
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                steps(run.digest)
                if let excerpt = run.digest.excerpt {
                    Text(excerpt)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(12)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button("Open whole run as chat") {
                    SessionListViewModel.focusSession(id: run.sessionId, apiService: apiService, appState: appState)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            }
            .agentInspectorCard()
        }
    }

    private func steps(_ digest: AgentRunDigest) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(digest.steps.prefix(12)) { step in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    MokunSymbolImage(
                        name: step.failed ? "exclamationmark.circle" : "checkmark.circle",
                        pointSize: MokunIconSize.inline,
                        weight: .semibold
                    )
                    .foregroundStyle(step.failed ? MokunTheme.danger : MokunTheme.success)
                    .accessibilityLabel(step.failed ? String(localized: "Failed") : String(localized: "Done"))
                    Text(step.title)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                }
            }
        }
    }

    private func subtitle(_ run: AgentTestRun) -> String {
        let started = Date(timeIntervalSince1970: run.startedAt / 1000)
        let ago = started.formatted(.relative(presentation: .named))
        guard let duration = run.duration else { return ago }
        let length = Duration.seconds(duration.rounded()).formatted(.units(allowed: [.minutes, .seconds], width: .narrow))
        return "\(ago) · \(length)"
    }
}
