// DesignSelectionBarContent.swift
// What the selection bar holds for the current pick: one element shows the grips of its kind, then the
// sentence field and Comment; a collected selection shows its count, the sentence field and a cancel. The
// views read this and only lay it out.

import Foundation

enum DesignSelectionBarContent: Equatable {
    case element(grips: [DesignEditControl], hint: Hint?)
    case collection(count: Int)

    /// The quiet line under the bar.
    enum Hint: Equatable {
        /// A text element is armed: a double-click or Enter types into it.
        case editText
        /// The runtime cannot write to the element (a script builds it): only the sentence changes it.
        case builtByScript
    }

    var isCollection: Bool {
        if case .collection = self { return true }
        return false
    }

    /// `picked`: the selected element; `collectedCount`: elements a Shift-/Cmd-click gathered; `isTyping`: text is being typed.
    static func of(
        picked: DesignEditTarget?, collectedCount: Int, isTyping: Bool, unreachable: Bool = false
    ) -> DesignSelectionBarContent? {
        if collectedCount > 0 { return .collection(count: collectedCount) }
        guard let picked else { return nil }
        if unreachable { return .element(grips: [], hint: .builtByScript) }
        let kind = DesignElementKind(picked)
        return .element(grips: kind.barGrips, hint: kind == .text && !isTyping ? .editText : nil)
    }
}
