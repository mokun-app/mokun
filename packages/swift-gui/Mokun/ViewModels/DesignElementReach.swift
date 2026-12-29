// DesignElementReach.swift
// Whether the picked element can be changed by hand at all. The page agent sees what a script built like any
// other element, but the runtime writes into the page's source, so it is asked at selection time: a preview
// (which writes nothing) of the element's own layout is refused when its selector names nothing there.
// The selection's fields and grips follow. Mirrors Tauri `app/use-design-element-reach.ts`.

import Foundation
import Observation

@MainActor
@Observable
final class DesignElementReach {
    /// The selector the runtime cannot write to.
    private(set) var unreachable: String?

    @ObservationIgnored private var task: Task<Void, Never>?

    /// The runtime's refusals that mean "not in the page's source".
    static let refusals: Set<String> = ["edit_target_missing", "edit_not_styleable"]

    func isUnreachable(_ selector: String?) -> Bool { selector != nil && selector == unreachable }

    func clear() {
        task?.cancel()
        unreachable = nil
    }

    /// Asks about `target`; an answer for an element that is no longer picked is dropped. `refused` runs
    /// once the runtime says it cannot write there.
    func check(
        _ target: DesignEditTarget, page: DesignActionTarget?, client: (any DesignTabClient)?,
        refused: @escaping @MainActor () -> Void
    ) {
        clear()
        guard let page, let client else { return }
        let selector = target.anchor.selector
        let display = target.style["display"].flatMap { $0.isEmpty ? nil : $0 } ?? "block"
        task = Task { [weak self] in
            do {
                _ = try await client.editDesignPage(
                    ref: page.ref, edit: .style(selector: selector, props: ["display": display]), preview: true,
                    expectedModifiedAtMs: nil, sessionId: page.sessionId
                )
            } catch let failure as DesignFailure where failure.code.map(Self.refusals.contains) == true {
                guard !Task.isCancelled, let self else { return }
                self.unreachable = selector
                refused()
            } catch {
                // Anything else says nothing about the element: it stays editable and a write reports itself.
            }
        }
    }
}
