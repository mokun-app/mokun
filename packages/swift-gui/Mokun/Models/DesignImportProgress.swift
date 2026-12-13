// DesignImportProgress.swift
// The design-system import's progress as the runtime reports it
// (`designSystemImportProgress`, `design/design-system-import-progress.ts`) and
// the run the Design tab's dialog shows: the wire record, the words for its
// phases and the bar's position. Pure — the store keeps the run, the dialog
// lays it out.

import Foundation

/// One record of the snapshot's `designSystemImportProgress`.
struct DesignImportProgress: Codable, Hashable {
    /// A phase id (`DesignImportPhase`); an id this build does not know decodes fine and reads as "Importing…".
    let phase: String
    /// 1-based position of `phase` in this source's plan.
    let step: Int
    let steps: Int
    /// Measured share of the phase done, when the phase counts something.
    var fraction: Double? = nil
    /// The system's own title, once the source has been read.
    var title: String? = nil
}

/// The runtime's closed set of phases, worded here in the user's language.
enum DesignImportPhase: String, CaseIterable {
    case reading
    case unpacking
    case convertingFigma = "converting_figma"
    case convertingTemplate = "converting_template"
    case renderingLayouts = "rendering_layouts"
    case analyzing
    case saving
    case preview

    /// What is happening now, as a present-tense line.
    var text: String {
        switch self {
        case .reading: return String(localized: "Reading the files…")
        case .unpacking: return String(localized: "Unpacking the archive…")
        case .convertingFigma: return String(localized: "Converting the Figma file…")
        case .convertingTemplate: return String(localized: "Reading the PowerPoint template…")
        case .renderingLayouts: return String(localized: "Rendering the slide layouts…")
        case .analyzing: return String(localized: "Reading colors, type and components…")
        case .saving: return String(localized: "Saving to your library…")
        case .preview: return String(localized: "Rendering the preview…")
        }
    }
}

/// One note of an import's result (`importDesignSystem.warnings`,
/// `design/design-warning.ts`): what the source could not carry over. The
/// runtime words `text` in the UI language, as it does a design error's reason;
/// `code` is the stable key, kept for tests and logs.
struct DesignImportWarning: Equatable, Hashable {
    let code: String
    let text: String

    /// The result's `warnings` list; an entry without text is dropped, an absent list is empty.
    static func parse(_ raw: Any?) -> [DesignImportWarning] {
        (raw as? [[String: Any]] ?? []).compactMap { entry in
            guard let text = (entry["text"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !text.isEmpty else { return nil }
            return DesignImportWarning(code: entry["code"] as? String ?? "", text: text)
        }
    }
}

/// What a finished import returns: the new system's id and the notes to show with it.
struct DesignSystemImportResult: Equatable {
    let id: String
    var warnings: [DesignImportWarning] = []
}

/// One import as the dialog shows it, from the pick to its end.
struct DesignImportRun: Equatable {
    enum Outcome: Equatable {
        case running
        case finished(systemId: String)
        case failed(String)
    }

    /// The picked file or folder, named until the runtime knows the system's title.
    let sourceName: String
    var progress: DesignImportProgress?
    var outcome: Outcome = .running
    /// What the finished import could not carry over; it holds the dialog open until Close.
    var warnings: [DesignImportWarning] = []

    var isRunning: Bool { outcome == .running }

    var title: String {
        let name = progress?.title ?? sourceName
        switch outcome {
        case .running: return String(localized: "Importing “\(name)”")
        case .finished: return String(localized: "Imported “\(name)”")
        case .failed: return String(localized: "Import failed")
        }
    }

    /// The line under the title: the current phase, or how the import ended.
    var status: String {
        switch outcome {
        case .running:
            return progress.flatMap { DesignImportPhase(rawValue: $0.phase) }?.text ?? String(localized: "Importing…")
        case .finished:
            return String(localized: "Ready to use")
        case .failed(let reason):
            return reason
        }
    }

    /// How far the bar is filled, 0…1: finished steps of the plan plus the
    /// running step's measured share. Nil while the runtime has not said what
    /// it is doing (the bar then has nothing to measure).
    var fraction: Double? {
        if case .finished = outcome { return 1 }
        return progress.map(Self.fraction(of:))
    }

    /// "Step 3 of 5" counts, while the import runs and the plan is known.
    var stepCounts: (step: Int, steps: Int)? {
        guard outcome == .running, let progress, progress.steps > 0 else { return nil }
        return (min(max(progress.step, 1), progress.steps), progress.steps)
    }

    static func fraction(of progress: DesignImportProgress) -> Double {
        guard progress.steps > 0 else { return 0 }
        let finished = Double(min(max(progress.step - 1, 0), progress.steps))
        let inStep = min(max(progress.fraction ?? 0, 0), 1)
        return min((finished + inStep) / Double(progress.steps), 1)
    }
}
