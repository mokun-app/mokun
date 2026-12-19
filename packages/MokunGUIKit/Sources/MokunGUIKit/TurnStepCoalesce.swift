import Foundation

/// Adjacent-thinking coalesce and tool-title parsing for the turn rail. Tool chips are built by
/// `RailBeats.project`.
public enum TurnStepCoalesce {
    /// One title repeated `count` times, in words a person can read.
    public static func repeatedTitle(_ title: String, count: Int) -> String {
        String(localized: "\(title), \(count) times", bundle: .module, comment: "Rail step repeated: title and how often")
    }

    public static func coalesceThinking(_ steps: [RailStep]) -> [RailStep] {
        var merged: [RailStep] = []
        for step in steps {
            guard step.kind == .thinking, var last = merged.last, last.kind == .thinking else {
                merged.append(step)
                continue
            }
            let duration = [last.thinkingDurationMs, step.thinkingDurationMs]
                .compactMap { $0 }
                .reduce(0, +)
            let reasoning: String? = {
                let a = last.reasoning ?? ""
                let b = step.reasoning ?? ""
                if a.isEmpty { return b.isEmpty ? nil : b }
                if b.isEmpty || a.hasPrefix(b) { return a }
                if b.hasPrefix(a) { return b }
                return a + "\n\n" + b
            }()
            last.phase = last.phase == .running || step.phase == .running ? .running : step.phase
            last.title = step.title.isEmpty ? last.title : step.title
            last.summary = step.summary.isEmpty ? last.summary : step.summary
            last.subtitle = step.subtitle ?? last.subtitle
            last.icon = step.icon
            last.reasoning = reasoning
            last.toolCallId = nil
            last.toolName = nil
            last.argsPreview = nil
            last.startedAt = last.startedAt ?? step.startedAt
            last.completedAt = step.completedAt ?? last.completedAt
            last.thinkingDurationMs = duration > 0 ? duration : nil
            merged[merged.count - 1] = last
        }
        return merged
    }

    /// "Searched web (3)" → "Searched web". Runs twice per tool on every rail
    /// body, so it parses the ` (N)` suffix by hand instead of via regex.
    public static func toolTitleBase(_ title: String) -> String {
        var base = Substring(title)
        if base.last == ")", let open = base.lastIndex(of: "(") {
            let digits = base[base.index(after: open)..<base.index(before: base.endIndex)]
            if !digits.isEmpty, digits.allSatisfy({ $0.isASCII && $0.isNumber }) {
                base = base[..<open]
            }
        } else if let base = repeatedTitleBase(title) {
            return base
        }
        return base.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Inverts `repeatedTitle` in any language: the title must
    /// round-trip through the localized template for the number it ends in.
    private static func repeatedTitleBase(_ title: String) -> String? {
        let scalars = Array(title.unicodeScalars)
        guard let lastDigit = scalars.lastIndex(where: { $0.properties.numericType == .decimal }) else { return nil }
        var first = lastDigit
        while first > 0, scalars[first - 1].properties.numericType == .decimal { first -= 1 }
        let digits = String(String.UnicodeScalarView(scalars[first...lastDigit]))
        guard let count = Int(digits), first > 0,
              let comma = scalars[..<first].lastIndex(where: { ",\u{3001}\u{FF0C}".unicodeScalars.contains($0) })
        else { return nil }
        let base = String(String.UnicodeScalarView(scalars[..<comma])).trimmingCharacters(in: .whitespacesAndNewlines)
        return repeatedTitle(base, count: count) == title ? base : nil
    }
}
