import SwiftUI

/// "Flow at the start": a saved browser flow every run of an agent-mode automation replays before the model begins.
struct AgentFlowSection: View {
    @Bindable var model: AgentEditorModel
    @Environment(MokunAPIService.self) private var apiService
    @State private var flows: [BrowserWorkflowSummary] = []

    private var chosen: String? { model.draft.workflow }

    var body: some View {
        settingsSection(
            String(localized: "Flow at the start"),
            subtitle: String(localized: "A saved browser flow every run replays first, before the agent starts.")
        ) {
            MokunMenuButton {
                Button("No flow") { model.draft.workflow = nil }
                if flows.isEmpty { MokunMenuNote(text: "No saved flows") }
                ForEach(flows) { flow in
                    Button(flow.name) { model.draft.workflow = flow.name }
                }
            } label: {
                SettingsPickerFieldLabel(text: chosen ?? String(localized: "No flow"), isHovered: false)
            }
            .fixedSize()
            .disabled(model.isReadOnly)
            .accessibilityLabel(String(localized: "Flow at the start"))
            .accessibilityValue(chosen ?? String(localized: "No flow"))
        }
        .task { flows = await apiService.browserPaneListWorkflows(sessionId: nil) }
    }
}
