// DesignEditStore+Tweaks.swift
// Fine-tune's declared controls: a change is kept as a draft at once (the
// control follows the user) and asked for a live preview once the control has
// been still for a moment, so a slider drag sends a request per pause, not per
// pixel. The flush writes every drafted control through `editDesignPage`.

import Foundation

extension DesignEditStore {
    /// What a control shows: the user's draft, else what the page holds.
    func tweakValue(_ tweak: DesignTweak) -> DesignTweakValue {
        tweakDrafts.value(for: tweak)
    }

    /// A control changed. Discrete controls (switch, menu) preview at once; the continuous ones wait for a pause.
    func setTweak(_ tweak: DesignTweak, _ value: DesignTweakValue) {
        guard mode == .tweaking else { return }
        tweakDrafts.set(tweak, value)
        noteChanged()
        tweakDebounces[tweak.id]?.cancel()
        let change = DesignEditRequest.tweak(id: tweak.id, value: value)
        guard tweak.kind == .range || tweak.kind == .color, tweakDebounce > .zero else {
            tweakDebounces[tweak.id] = nil
            preview(change)
            return
        }
        let delay = tweakDebounce
        tweakDebounces[tweak.id] = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled, let self else { return }
            self.tweakDebounces[tweak.id] = nil
            self.preview(change)
        }
    }
}
