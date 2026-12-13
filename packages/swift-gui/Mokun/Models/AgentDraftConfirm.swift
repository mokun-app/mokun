import Foundation

// The confirm card after "Describe → draft": what the runtime's draft turn proposed, in
// words, before anything is saved. Pure; the card renders it and "Edit" / "Create" act on `draft`.

struct AgentDraftConfirm: Equatable {
    var title: String
    /// The handle the agent would get; made unique among the existing ones.
    var handle: String
    /// The runtime's wording of each trigger; "Only when you start it" when there is none.
    var when: [String]
    /// Start of the instruction.
    var what: String
    /// The grants as the runtime's one sentence; empty when the agent asks for everything.
    var allowed: String
    /// Tool names the agent may use (display only).
    var tools: [String]
    var warnings: [String]
    /// The form fields to save or to edit.
    var draft: AgentDraft

    /// Longest instruction excerpt on the card.
    static let excerptLimit = 240

    var canCreate: Bool { missingField == nil }

    /// The field "Create" is waiting for; "Edit" opens with the cursor there.
    var missingField: AgentEditorFocus? {
        if title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || AgentNaming.problem(handle) != nil { return .title }
        if draft.prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .instruction }
        return nil
    }

    static func make(
        _ result: AgentDraftResult,
        triggerSummaries: [String],
        grantsSummary: String?,
        takenNames: [String],
        triggersEditable: Bool = true
    ) -> AgentDraftConfirm {
        let title = result.title.trimmingCharacters(in: .whitespacesAndNewlines)
        let handle = result.name.isEmpty ? "" : AgentNaming.unique(result.name, taken: takenNames)
        let prompt = result.prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        let triggers = triggersEditable ? result.triggers : []

        var draft = AgentDraft()
        draft.title = title
        draft.name = handle
        // Without a proposed handle the editor asks the runtime for one (`AgentEditorModel.setTitle`).
        draft.nameWasEdited = !handle.isEmpty
        draft.description = result.description
        draft.prompt = prompt
        draft.triggers = triggers
        draft.grants = result.grants
        draft.tools = result.tools.isEmpty ? nil : result.tools
        // "always" is the draft's default, not a choice: the runtime's default for the agent's triggers applies.
        let requested = AgentNotifyMode(wire: result.notifyMode)
        draft.notifyMode = requested == .always ? nil : requested

        let words = triggers.indices.map { index -> String in
            let said = triggerSummaries.indices.contains(index) ? triggerSummaries[index] : ""
            return said.isEmpty ? triggers[index].kindTitle : said
        }
        return AgentDraftConfirm(
            title: title,
            handle: handle,
            when: words.isEmpty ? [String(localized: "Only when you start it")] : words,
            what: prompt.count > excerptLimit ? String(prompt.prefix(excerptLimit)) + "…" : prompt,
            allowed: grantsSummary ?? "",
            tools: result.tools,
            warnings: result.warnings.map(warningText),
            draft: draft
        )
    }

    /// A dropped part of the draft, in words (the runtime sends a code and the offending text).
    static func warningText(_ warning: AgentDraftWarning) -> String {
        let subject = warning.subject ?? ""
        switch warning.code {
        case "name_invalid": return String(localized: "The proposed handle was not valid. Choose one in the editor.")
        case "description_missing": return String(localized: "The draft had no description; the title stands in.")
        case "prompt_missing": return String(localized: "The draft has no instructions yet. Add them in the editor.")
        case "trigger_dropped": return String(localized: "A trigger could not be used and was left out: \(subject)")
        case "tool_unknown": return String(localized: "A tool the app does not have was left out: \(subject)")
        case "grant_dropped", "grant_unknown": return String(localized: "A permission could not be used and was left out: \(subject)")
        case "grant_needs_explicit": return String(localized: "A permission was left out because it needs your explicit choice: \(subject)")
        case "notify_invalid": return String(localized: "The notification choice was not valid; the default applies.")
        default: return subject.isEmpty ? warning.code : "\(warning.code): \(subject)"
        }
    }
}
