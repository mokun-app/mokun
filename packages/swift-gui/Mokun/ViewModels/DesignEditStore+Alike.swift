// DesignEditStore+Alike.swift
// One style change for every element like the picked one. The runtime alone decides which elements are
// alike and which keep their own value (`listAlikeDesignElements`); this asks, counts and has them
// outlined. Mirrors Tauri `app/use-design-alike.ts`.

import Foundation
import Observation

/// What the runtime answers about the elements like the picked one.
struct DesignAlikeElements: Equatable {
    /// The picked element's selector first.
    var selectors: [String] = []
    /// How many are set differently and stay as they are.
    var kept = 0
    /// The picked element's own values.
    var own: [String: String] = [:]
    /// Why no wider scope is offered (too many of a kind).
    var refusal: String?
}

@MainActor
@Observable
final class DesignAlikeModel {
    /// What an answer was asked for; an answer to anything else is dropped.
    struct Question: Equatable {
        let session: Int
        let selector: String
        /// The page's write time: a written page is asked about again.
        let stamp: Double?
        let changes: [String: String]
    }

    var found: DesignAlikeElements?
    /// The style goes to every element of the kind, not only the picked one.
    var all = false
    /// The choice is pointed at or has the keyboard: the others are outlined before anything is chosen.
    var isPeeking = false
    /// The changes made before "All" was chosen are still to be written to the others.
    @ObservationIgnored var owes = false
    /// The picked element's own values before this editing.
    @ObservationIgnored var previous: [String: String]?
    @ObservationIgnored var asked: Question?

    var isOffered: Bool {
        guard let found else { return false }
        return all || found.selectors.count > 1 || found.refusal != nil
    }

    var outlined: [String] { all || isPeeking ? Array((found?.selectors ?? []).dropFirst()) : [] }
}

extension DesignEditStore {
    /// Every style change since the pick, written or not.
    var styleChanges: [String: String] { written.style.merging(draftStyle) { _, draft in draft } }

    /// `change` with the reach the user chose.
    func scoped(_ change: DesignEditRequest) -> DesignEditRequest {
        guard alike.all, case .style(let selector, let props) = change else { return change }
        return .alikeStyle(selector: selector, props: props, previous: alike.previous ?? [:])
    }

    /// Asks which elements are alike for the change being made, unless that was asked already.
    func askAlike() {
        guard mode == .editing, let target, let page, let client else { return }
        let question = DesignAlikeModel.Question(
            session: session, selector: target.anchor.selector, stamp: baseline, changes: styleChanges
        )
        guard question != alike.asked else { return }
        alike.asked = question
        let previous = alike.previous
        Task { [weak self] in
            do {
                let answer = try await client.listAlikeDesignElements(
                    ref: page.ref, selector: question.selector, props: question.changes.isEmpty ? nil : question.changes,
                    previous: previous, sessionId: page.sessionId
                )
                self?.takeAlike(answer, for: question)
            } catch let failure as DesignFailure where failure.code == "edit_alike_too_many" {
                self?.takeAlike(DesignAlikeElements(refusal: failure.message), for: question)
            } catch {
                // The last answer stays; the same question may be asked again.
                if self?.alike.asked == question { self?.alike.asked = nil }
            }
        }
    }

    private func takeAlike(_ answer: DesignAlikeElements, for question: DesignAlikeModel.Question) {
        guard question == alike.asked else { return }
        alike.found = answer
        if answer.refusal == nil, alike.previous == nil { alike.previous = answer.own }
        showAlike()
    }

    func setAlikeAll(_ all: Bool) {
        guard target != nil, all != alike.all else { return }
        if all {
            alike.all = true
            alike.owes = !styleChanges.isEmpty
            if alike.owes {
                reapplyDraftPreview()
                noteChanged()
            }
        } else {
            // What is pending was made for all of them.
            handToWriter()
            alike.all = false
        }
        showAlike()
    }

    func peekAlike(_ isPeeking: Bool) {
        alike.isPeeking = isPeeking
        showAlike()
    }

    /// Back to "Only this one" with nothing known: another element, or no session.
    func forgetAlike() {
        alike.found = nil
        alike.all = false
        alike.isPeeking = false
        alike.owes = false
        alike.previous = nil
        alike.asked = nil
        showAlike()
    }

    /// ⌘Z with changes not written yet: they go back, and the style reaches only the picked element again.
    func takeBackPending() {
        alike.all = false
        alike.isPeeking = false
        dropPending()
        showAlike()
        askAlike()
    }

    private func showAlike() {
        preview?.setAlsoChanged(alike.outlined)
    }
}
