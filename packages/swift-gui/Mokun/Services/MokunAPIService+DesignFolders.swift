// MokunAPIService+DesignFolders.swift
// The calls that move work between a design and the chat projects around it:
// hand a design to a chat project (`handOffDesignToChatProject`), start a
// design from a chat's page (`openInDesign`) or from the code workspace the
// runtime serves (`openRepoInDesign`) and read which pages can go to Design
// (`listChatArtifactPreviews` `canOpenInDesign`, `exports`). The runtime owns every copy and
// every record; this only asks and decodes.

import Foundation

/// Where a copied artifact came from and where it sits (`lineage` on `listChatFiles` and
/// `listProjectArtifacts` entries, on `listChatArtifactPreviews` pages and on the `copy` entry
/// of `designPageHistory`): the runtime's record of every move of a page between surfaces. A
/// copy, never a live link. Decode only; clients word it.
struct ArtifactLineage: Hashable, Sendable {
    struct Source: Hashable, Sendable {
        /// `chat`, `design`, `library` or `workspace`.
        let kind: String
        let projectId: String?
        let sessionId: String?
        /// The source unit or page: a session / library ref, or a path inside the workspace.
        let ref: String?
        /// `workspace`: absolute path of the workspace.
        let path: String?
        /// The page's title, or the design's name.
        let title: String?
        /// `design`: the design folder (UI: project) the design sat in.
        let folderName: String?
    }

    struct Target: Hashable, Sendable {
        /// `design`, `library` or `code`.
        let kind: String
        let projectId: String?
        let sessionId: String?
        let ref: String
        let path: String?
    }

    /// The source unit's version at copy time; nil on a record an earlier build wrote.
    struct Base: Hashable, Sendable {
        let hash: String
        let modifiedAt: Double
    }

    let source: Source
    let base: Base?
    let target: Target
    /// Milliseconds since the epoch; 0 when the record has no time.
    let at: Double

    init?(wire: Any?) {
        guard let record = wire as? [String: Any],
              let source = record["source"] as? [String: Any],
              let sourceKind = (source["kind"] as? String)?.nilIfEmpty,
              let target = record["target"] as? [String: Any],
              let targetKind = (target["kind"] as? String)?.nilIfEmpty,
              let targetRef = (target["ref"] as? String)?.nilIfEmpty else { return nil }
        self.source = Source(
            kind: sourceKind,
            projectId: (source["projectId"] as? String)?.nilIfEmpty,
            sessionId: (source["sessionId"] as? String)?.nilIfEmpty,
            ref: (source["ref"] as? String)?.nilIfEmpty,
            path: (source["path"] as? String)?.nilIfEmpty,
            title: (source["title"] as? String)?.nilIfEmpty,
            folderName: (source["folderName"] as? String)?.nilIfEmpty
        )
        self.target = Target(
            kind: targetKind,
            projectId: (target["projectId"] as? String)?.nilIfEmpty,
            sessionId: (target["sessionId"] as? String)?.nilIfEmpty,
            ref: targetRef,
            path: (target["path"] as? String)?.nilIfEmpty
        )
        if let base = record["base"] as? [String: Any], let hash = (base["hash"] as? String)?.nilIfEmpty {
            self.base = Base(hash: hash, modifiedAt: (base["modifiedAt"] as? NSNumber)?.doubleValue ?? 0)
        } else {
            self.base = nil
        }
        self.at = (record["at"] as? String).flatMap { try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
            .map { $0.timeIntervalSince1970 * 1000 } ?? 0
    }
}

/// What the runtime says about a copy's link to its source (`lineageFacts` next to `lineage` on
/// the same listings): the source changed after the copy was taken, it is gone, or copies of this
/// page changed. Data only: clients word it. Decode only.
struct ArtifactLineageFacts: Hashable, Sendable {
    struct CopyNewer: Hashable, Sendable {
        let target: ArtifactLineage.Target
        /// Milliseconds since the epoch.
        let modifiedAt: Double
    }

    /// The copy's source changed after the copy was taken (milliseconds since the epoch).
    let sourceNewer: Double?
    /// The copy's source no longer exists.
    let sourceGone: Bool
    /// Copies of this page that changed since they were taken.
    let copiesNewer: [CopyNewer]

    /// Nil when the record is absent, malformed or says nothing.
    init?(wire: Any?) {
        guard let record = wire as? [String: Any] else { return nil }
        sourceNewer = (record["sourceNewer"] as? [String: Any]).flatMap { ($0["modifiedAt"] as? NSNumber)?.doubleValue }
        sourceGone = record["sourceGone"] as? Bool == true
        copiesNewer = (record["copiesNewer"] as? [[String: Any]] ?? []).compactMap { entry in
            guard let target = entry["target"] as? [String: Any],
                  let kind = (target["kind"] as? String)?.nilIfEmpty,
                  let ref = (target["ref"] as? String)?.nilIfEmpty,
                  let modifiedAt = (entry["modifiedAt"] as? NSNumber)?.doubleValue else { return nil }
            return CopyNewer(
                target: ArtifactLineage.Target(
                    kind: kind,
                    projectId: (target["projectId"] as? String)?.nilIfEmpty,
                    sessionId: (target["sessionId"] as? String)?.nilIfEmpty,
                    ref: ref,
                    path: (target["path"] as? String)?.nilIfEmpty
                ),
                modifiedAt: modifiedAt
            )
        }
        if sourceNewer == nil, !sourceGone, copiesNewer.isEmpty { return nil }
    }
}

/// What a successful hand-off to a chat project returns.
struct DesignChatHandOff: Equatable, Sendable {
    /// `library/<name>` in the target project.
    let path: String
    let absolutePath: String?
    /// The copy's first page (`library/<name>/pages/<folder>/<file>`), the one the Canvas opens.
    var openRef: String? = nil

    static func decode(_ raw: Any?) throws -> DesignChatHandOff {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(
                DesignFailure(result, fallback: String(localized: "The design could not be added to the chat project.")).message
            )
        }
        guard let path = (result["path"] as? String)?.nilIfEmpty else { throw APIError.decodingError }
        return DesignChatHandOff(
            path: path,
            absolutePath: (result["absolutePath"] as? String)?.nilIfEmpty,
            openRef: (result["openRef"] as? String)?.nilIfEmpty
        )
    }
}

/// The wire shapes of the calls (pure, so the params are testable).
enum DesignHandoffWire {
    static func handOffParams(designId: String, targetProjectId: String) -> [String: Any] {
        ["id": designId, "targetProjectId": targetProjectId]
    }

    /// `folderId` nil starts a loose design; `name` and `brief` are the runtime's defaults when nil.
    /// A design that already came from the page is answered instead, unless `duplicate` asks for another.
    static func openInDesignParams(
        sessionId: String, ref: String, folderId: String?, name: String? = nil, brief: String? = nil,
        duplicate: Bool = false
    ) -> [String: Any] {
        var params: [String: Any] = ["sessionId": sessionId, "ref": ref]
        if let folderId { params["folderId"] = folderId }
        if let name = name?.nilIfEmpty { params["name"] = name }
        if let brief = brief?.nilIfEmpty { params["brief"] = brief }
        if duplicate { params["duplicate"] = true }
        return params
    }

    /// The runtime serves the code workspace, so there is no path to send: `seedPage` is a
    /// workspace-relative HTML page (`/`-separated); `outputType` and `name` are the runtime's
    /// defaults when nil; `folderId` puts the design in that Design project. A design already
    /// started from the same source is answered instead, unless `duplicate` asks for another.
    static func openRepoInDesignParams(
        seedPage: String?, outputType: String? = nil, name: String? = nil, folderId: String? = nil,
        duplicate: Bool = false
    ) -> [String: Any] {
        var params: [String: Any] = [:]
        if let seedPage = seedPage?.nilIfEmpty { params["seedPage"] = seedPage }
        if let outputType = outputType?.nilIfEmpty { params["outputType"] = outputType }
        if let name = name?.nilIfEmpty { params["name"] = name }
        if let folderId = folderId?.nilIfEmpty { params["folderId"] = folderId }
        if duplicate { params["duplicate"] = true }
        return params
    }

    /// The design an `openInDesign` / `openRepoInDesign` result names: the new one, or the one
    /// that already came from the same source (`existingDesignId`, nothing was made). `project` is
    /// a summary, not a full record: the design itself is read from the project list.
    static func decodeOpenedDesign(
        _ raw: Any?, fallback: String = String(localized: "The page could not be opened in Design.")
    ) throws -> OpenedDesign {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(DesignFailure(result, fallback: fallback).message)
        }
        guard let id = ((result["project"] as? [String: Any])?["id"] as? String)?.nilIfEmpty else {
            throw APIError.decodingError
        }
        return OpenedDesign(id: id, isExisting: (result["existingDesignId"] as? String)?.nilIfEmpty != nil)
    }

    /// What the chat Canvas needs of one listing: per page of chat `sessionId`, whether the runtime
    /// says it can go to Design, the export formats it offers for the page's design (never derived
    /// here), the drift flag of an outdated page and the design medium.
    static func decodePageListing(_ raw: Any?, sessionId: String) -> ChatPageListing {
        var openable: Set<String> = []
        var exports: [String: [DesignExportFormat]] = [:]
        var drift: [String: DesignPageDrift] = [:]
        var mediums: [String: String] = [:]
        for unit in DesignPreviewUnit.decodeList(raw) where unit.sessionId == sessionId {
            for page in unit.pages {
                if page.canOpenInDesign { openable.insert(page.ref) }
                exports[page.ref] = unit.offeredExports
                if let changed = page.drift { drift[page.ref] = changed }
                if let medium = page.medium { mediums[page.ref] = medium }
            }
        }
        return ChatPageListing(openable: openable, exports: exports, drift: drift, mediums: mediums)
    }
}

/// The design an "Open in Design" came to: made by the call, or found because it already came from the same source.
struct OpenedDesign: Equatable, Sendable {
    let id: String
    let isExisting: Bool
}

/// The runtime port of the hand-off sheet and the chat's Open in Design.
/// Injected so both are testable without IPC.
@MainActor
protocol DesignFolderHandoffProviding: AnyObject {
    func handOffDesignToChatProject(designId: String, targetProjectId: String) async throws -> DesignChatHandOff
    func openInDesign(sessionId: String, ref: String, folderId: String?, duplicate: Bool) async throws -> OpenedDesign
    func chatPageListing(sessionId: String) async throws -> ChatPageListing
}

/// The runtime port of "Open in Design" from the code workspace (`OpenInDesignFlow`).
@MainActor
protocol CodeDesignOpening: AnyObject {
    /// The design made, or the existing one; the runtime attaches the workspace it serves, so there is no path.
    func openRepoInDesign(seedPage: String?, outputType: String?, folderId: String?, duplicate: Bool) async throws -> OpenedDesign
}

extension MokunAPIService: DesignFolderHandoffProviding {
    func handOffDesignToChatProject(designId: String, targetProjectId: String) async throws -> DesignChatHandOff {
        let raw = try await performActionRaw(
            method: "handOffDesignToChatProject",
            params: DesignHandoffWire.handOffParams(designId: designId, targetProjectId: targetProjectId)
        )
        return try DesignChatHandOff.decode(raw)
    }

    func openInDesign(sessionId: String, ref: String, folderId: String?, duplicate: Bool) async throws -> OpenedDesign {
        let raw = try await performActionRaw(
            method: "openInDesign",
            params: DesignHandoffWire.openInDesignParams(
                sessionId: sessionId, ref: ref, folderId: folderId, duplicate: duplicate)
        )
        return try DesignHandoffWire.decodeOpenedDesign(raw)
    }

    func chatPageListing(sessionId: String) async throws -> ChatPageListing {
        let raw = try await performActionRaw(
            method: "listChatArtifactPreviews", params: ["sessionId": sessionId, "scope": "session"]
        )
        return DesignHandoffWire.decodePageListing(raw, sessionId: sessionId)
    }
}

extension MokunAPIService: CodeDesignOpening {
    func openRepoInDesign(seedPage: String?, outputType: String?, folderId: String?, duplicate: Bool) async throws -> OpenedDesign {
        let raw = try await performActionRaw(
            method: "openRepoInDesign",
            params: DesignHandoffWire.openRepoInDesignParams(
                seedPage: seedPage, outputType: outputType, folderId: folderId, duplicate: duplicate)
        )
        return try DesignHandoffWire.decodeOpenedDesign(raw, fallback: OpenInDesignRequest.failureText(seedPage: seedPage))
    }
}
