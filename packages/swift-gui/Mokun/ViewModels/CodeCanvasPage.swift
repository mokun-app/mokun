// CodeCanvasPage.swift
// A code session's HTML page in the Canvas (docs/tracker/Design-Everywhere-Plan.md, P16).
// The page is a workspace file, named on the route by its absolute path (`@fs/<path>`);
// only the runtime's live draft names it differently — by the workspace-relative path
// of a mockup (`.mokun/mockups/<name>/<page>.html`, `TurnStepSnapshot.designDraft.ref`),
// relative to the folder the session's tools write in (a worktree when one is bound).
// The client does not know that folder for certain, so the page is matched on the part
// of its path from `.mokun/mockups/` on — the only place a code session drafts.

import Foundation

enum CodeCanvasPage {
    private static let mockupsFolder = "/.mokun/mockups/"

    /// `.mokun/mockups/<name>/<page>.html` for a page strictly inside a `.mokun/mockups/`
    /// folder (no dot segment of its own — the runtime's rule); nil for any other file.
    static func mockupRef(path: String) -> String? {
        let standardized = URL(fileURLWithPath: path).standardizedFileURL.path
        // The last one: a workspace may itself sit below another project's mockups.
        guard let folder = standardized.range(of: mockupsFolder, options: .backwards) else { return nil }
        let inside = standardized[folder.upperBound...]
        let segments = inside.split(separator: "/", omittingEmptySubsequences: false)
        guard !segments.isEmpty,
              segments.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") }),
              CodeDesignSeed.isPage(String(inside))
        else { return nil }
        return ".mokun/mockups/" + String(inside)
    }

    static func isMockup(path: String) -> Bool { mockupRef(path: path) != nil }

    /// The ref a live draft names `artifact` by: its chat ref, else its mockup ref.
    static func draftRef(of artifact: InspectorArtifact) -> String? {
        artifact.ref ?? mockupRef(path: artifact.path)
    }
}
