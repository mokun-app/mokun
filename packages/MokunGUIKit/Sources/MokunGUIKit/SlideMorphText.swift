import SwiftUI

/// One line of text that is replaced in place with the `slide` motion: the words equal at both ends stay
/// put, the old middle lifts and fades where it stood, the new middle rises in after it. At rest it is
/// one plain `Text`-like line that truncates; the caller styles the text (and may lay one shimmer over
/// the whole view). `kind` tells a change within one kind of line from a swap between two kinds (a live
/// line that settles): a swap replaces the whole line. Reduce Motion replaces at once.
public struct SlideMorphText<Content: View>: View {
    private struct Signature: Equatable {
        let text: String
        let kind: AnyHashable
    }

    private struct Run {
        let id: Int
        let split: TextMorphSplit
        let leavingFrom: Double
        let styleOld: (String) -> Content
    }

    let text: String
    let kind: AnyHashable
    let style: (String) -> Content
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var run: Run?
    @State private var runCount = 0
    @State private var changedAt: Date?
    @State private var styleBefore: (String) -> Content

    public init(_ text: String, kind: AnyHashable = 0, @ViewBuilder style: @escaping (String) -> Content) {
        self.text = text
        self.kind = kind
        self.style = style
        _styleBefore = State(initialValue: style)
    }

    public var body: some View {
        Group {
            if let run {
                SlideLine(split: run.split, leavingFrom: run.leavingFrom, styleOld: run.styleOld, styleNew: style)
                    .id(run.id)
            } else {
                style(text).lineLimit(1).truncationMode(.tail)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(text)
        .onChange(of: Signature(text: text, kind: kind)) { old, new in begin(from: old, to: new) }
        .task(id: run?.id) {
            guard run != nil else { return }
            try? await Task.sleep(for: .seconds(SlideTimeline.total))
            if !Task.isCancelled { run = nil }
        }
    }

    private func begin(from old: Signature, to new: Signature) {
        let before = styleBefore
        styleBefore = style
        guard !reduceMotion, !old.text.isEmpty else {
            run = nil
            return
        }
        let split = TextMorphSplit.split(from: old.text, to: new.text, keep: old.kind == new.kind)
        let stillArriving = run.map { !$0.split.entering.isEmpty } ?? false
        let leavingFrom = stillArriving
            ? SlideTimeline.enterProgress(after: Date.now.timeIntervalSince(changedAt ?? .now))
            : 1
        runCount += 1
        changedAt = .now
        run = Run(id: runCount, split: split, leavingFrom: leavingFrom, styleOld: before)
    }
}
