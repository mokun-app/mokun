// DesignCatalog.swift
// Wire readers and pure helpers for the Design tab:
// the runtime's pack catalog (`getDesignPack`), project covers
// (`getDesignProjectCover`) and the preview list (`listChatArtifactPreviews`).
// Tolerant shape checks only — the runtime owns every rule. Mirrors Tauri
// `domain/design-catalog.ts`.

import Foundation
import SwiftUI

/// What the mode switch shows: the two runtime surfaces plus the Design tab.
/// Design is a client view over the CHAT runtime — the runtime never learns a
/// third mode (the CLI reads any non-"chat" value as code).
enum ClientSurface: String, CaseIterable, Identifiable {
    case code
    case chat
    case design

    var id: String { rawValue }

    var runtimeMode: MokunSurfaceMode { self == .code ? .code : .chat }

    static func of(mode: MokunSurfaceMode, designTab: Bool) -> ClientSurface {
        switch mode {
        case .code: return .code
        case .chat: return designTab ? .design : .chat
        }
    }

    var label: String {
        switch self {
        case .code: return String(localized: "Code", comment: "Workspace mode name")
        case .chat: return String(localized: "Chat", comment: "Workspace mode name")
        case .design: return String(localized: "Design", comment: "Workspace mode name")
        }
    }

    var systemImage: String {
        switch self {
        case .code, .chat: return runtimeMode.systemImage
        case .design: return "paintpalette"
        }
    }

    var help: String {
        switch self {
        case .code: return String(localized: "Work inside a project")
        case .chat: return String(localized: "Chat without choosing a project")
        case .design: return String(localized: "Design anything with a live preview")
        }
    }
}

struct DesignOutputTypeEntry: Equatable, Identifiable {
    let id: String
    let title: String
    /// Phosphor icon id from the runtime.
    let icon: String
    /// One sentence of runtime microcopy for the template tile; empty when an older runtime sends none.
    var description = ""
}

struct DesignTemplateEntry: Equatable, Identifiable {
    let id: String
    let outputType: String
    let title: String
    let description: String
}

struct DesignSystemEntry: Equatable, Identifiable {
    let id: String
    var title: String
    let category: String
    let summary: String
    /// `#rrggbb` strings, already shape-checked.
    let swatches: [String]
    /// The user imported it (runtime design-system library): renamable and removable, not part of the pack.
    var imported = false
}

/// One block of the design-system lists: imported, then the pack's styles —
/// each split by category.
struct DesignSystemSection: Identifiable, Equatable {
    struct Category: Identifiable, Equatable {
        /// Empty for systems without a category (no subheading).
        let title: String
        let systems: [DesignSystemEntry]
        var id: String { title }
    }

    let id: String
    let title: String
    let categories: [Category]

    var count: Int { categories.reduce(0) { $0 + $1.systems.count } }

    /// Imported first, then the pack's styles; categories in the runtime's order.
    static func sections(_ systems: [DesignSystemEntry]) -> [DesignSystemSection] {
        let blocks = [
            ("imported", String(localized: "Your design systems"), systems.filter(\.imported)),
            ("style", String(localized: "Styles"), systems.filter { !$0.imported }),
        ]
        return blocks.compactMap { id, title, entries in
            entries.isEmpty ? nil : DesignSystemSection(id: id, title: title, categories: byCategory(entries))
        }
    }

    private static func byCategory(_ entries: [DesignSystemEntry]) -> [Category] {
        var order: [String] = []
        var members: [String: [DesignSystemEntry]] = [:]
        for entry in entries {
            let key = entry.category.trimmingCharacters(in: .whitespaces)
            if members[key] == nil { order.append(key) }
            members[key, default: []].append(entry)
        }
        // Uncategorized systems lead, without a subheading.
        return order.sorted { $0.isEmpty && !$1.isEmpty }.map { Category(title: $0, systems: members[$0] ?? []) }
    }
}

/// "Have it built as an app" (`prepareDesignHandoff`): the hand-off folder the runtime
/// wrote inside the chosen code folder (`target`), and the prompt that asks a
/// coding agent there to build it.
struct DesignHandoff: Equatable {
    let dir: String
    let target: String
    let prompt: String
    let designs: Int

    /// `requestedTarget` stands in when the runtime does not echo `target`.
    static func decode(_ value: Any?, requestedTarget: String) -> DesignHandoff? {
        guard let record = value as? [String: Any],
              let dir = record["dir"] as? String, let prompt = record["prompt"] as? String else { return nil }
        let target = (record["target"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? requestedTarget
        return DesignHandoff(
            dir: dir, target: target, prompt: prompt, designs: (record["designs"] as? NSNumber)?.intValue ?? 0
        )
    }
}

/// What the picker previews of one design system (`getDesignSystemPreview`).
struct DesignSystemPreview: Equatable {
    let id: String
    let title: String
    let summary: String
    let swatches: [String]
    /// The system's `DESIGN.md`, as the agent reads it.
    let markdown: String

    static func decode(_ value: Any?) -> DesignSystemPreview? {
        guard let record = value as? [String: Any], record["success"] as? Bool == true,
              let preview = record["preview"] as? [String: Any],
              let system = preview["system"] as? [String: Any],
              let id = system["id"] as? String, !id.isEmpty else { return nil }
        return DesignSystemPreview(
            id: id,
            title: (system["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? id,
            summary: system["summary"] as? String ?? "",
            swatches: (system["swatches"] as? [Any] ?? []).compactMap { color in
                guard let hex = color as? String, DesignSwatch.rgb(hex) != nil else { return nil }
                return hex
            },
            markdown: preview["markdown"] as? String ?? ""
        )
    }
}

struct DesignPack: Equatable {
    var available = false
    var outputTypes: [DesignOutputTypeEntry] = []
    var templates: [DesignTemplateEntry] = []
    var designSystems: [DesignSystemEntry] = []
    /// The type a new design starts with when the user picked none (runtime
    /// `defaultOutputType`, e.g. "auto"); nil from older runtimes — then no
    /// type is preselected and the user picks one.
    var defaultOutputType: String?

    static let empty = DesignPack()

    /// The catalog carries nothing yet (not loaded, or the runtime has none).
    var isEmpty: Bool { outputTypes.isEmpty && templates.isEmpty && designSystems.isEmpty }

    /// The runtime owns the output-type list: any id of its shape is accepted,
    /// so a new type needs no client change (no client whitelist).
    static func isOutputTypeId(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.unicodeScalars.allSatisfy { scalar in
            (scalar >= "a" && scalar <= "z") || (scalar >= "0" && scalar <= "9") || scalar == "_" || scalar == "-"
        }
    }

    func outputType(_ id: String?) -> DesignOutputTypeEntry? {
        outputTypes.first { $0.id == id }
    }

    func templates(for outputType: String?) -> [DesignTemplateEntry] {
        templates.filter { $0.outputType == outputType }
    }

    func outputTypeTitle(_ id: String?) -> String {
        outputType(id)?.title ?? ""
    }

    /// Reads a `getDesignPack` result; invalid entries drop out.
    static func decode(_ value: Any?) -> DesignPack {
        guard let record = value as? [String: Any] else { return .empty }
        func list(_ key: String) -> [[String: Any]] { record[key] as? [[String: Any]] ?? [] }
        func str(_ entry: [String: Any], _ key: String) -> String { entry[key] as? String ?? "" }
        func nonEmpty(_ text: String, else fallback: String) -> String { text.isEmpty ? fallback : text }
        var pack = DesignPack(
            available: record["available"] as? Bool == true,
            outputTypes: list("outputTypes").compactMap { entry in
                let id = str(entry, "id")
                guard isOutputTypeId(id) else { return nil }
                return DesignOutputTypeEntry(
                    id: id,
                    title: nonEmpty(str(entry, "title"), else: id),
                    icon: nonEmpty(str(entry, "icon"), else: "palette"),
                    description: str(entry, "description")
                )
            },
            templates: list("templates").compactMap { entry in
                let id = str(entry, "id")
                let type = str(entry, "outputType")
                guard !id.isEmpty, isOutputTypeId(type) else { return nil }
                return DesignTemplateEntry(
                    id: id,
                    outputType: type,
                    title: nonEmpty(str(entry, "title"), else: id),
                    description: str(entry, "description")
                )
            },
            designSystems: list("designSystems").compactMap { entry in
                let id = str(entry, "id")
                guard !id.isEmpty else { return nil }
                return DesignSystemEntry(
                    id: id,
                    title: nonEmpty(str(entry, "title"), else: id),
                    category: str(entry, "category"),
                    summary: str(entry, "summary"),
                    swatches: (entry["swatches"] as? [Any] ?? []).compactMap { color in
                        guard let hex = color as? String, DesignSwatch.rgb(hex) != nil else { return nil }
                        return hex
                    },
                    imported: entry["imported"] as? Bool == true
                )
            }
        )
        // Only a type the catalog lists can be the default.
        if let id = record["defaultOutputType"] as? String, pack.outputType(id) != nil {
            pack.defaultOutputType = id
        }
        return pack
    }
}

struct DesignCover: Equatable {
    let ref: String
    let sessionId: String
    let title: String?
    let modifiedAt: Double
    let jpeg: Data

    /// Reads a `getDesignProjectCover` result (`{cover: … | null}`).
    static func decode(_ value: Any?) -> DesignCover? {
        guard let cover = (value as? [String: Any])?["cover"] as? [String: Any],
              let ref = cover["ref"] as? String, !ref.isEmpty,
              let base64 = cover["jpegBase64"] as? String, !base64.isEmpty,
              let jpeg = Data(base64Encoded: base64) else { return nil }
        let title = cover["title"] as? String
        return DesignCover(
            ref: ref,
            sessionId: cover["sessionId"] as? String ?? "",
            title: title?.isEmpty == false ? title : nil,
            modifiedAt: (cover["modifiedAt"] as? NSNumber)?.doubleValue ?? 0,
            jpeg: jpeg
        )
    }
}

enum DesignTabText {
    /// Project name from the brief: its first line, cut on a grapheme boundary.
    static func nameFromBrief(_ brief: String, maxGraphemes: Int = 48) -> String {
        let trimmed = brief.trimmingCharacters(in: .whitespacesAndNewlines)
        let firstLine = trimmed.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).first
        let line = String(firstLine ?? "").trimmingCharacters(in: .whitespaces)
        // `String` counts extended grapheme clusters.
        guard line.count > maxGraphemes else { return line.isEmpty ? String(localized: "Design") : line }
        let cut = String(line.prefix(maxGraphemes - 1))
        return cut.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression) + "…"
    }
}

/// Design-system swatches are runtime data (`#rrggbb`), not theme colors.
enum DesignSwatch {
    static func rgb(_ hex: String) -> (red: Double, green: Double, blue: Double)? {
        guard hex.count == 7, hex.first == "#" else { return nil }
        let digits = hex.dropFirst()
        guard digits.allSatisfy(\.isHexDigit), let value = UInt32(digits, radix: 16) else { return nil }
        return (
            Double((value >> 16) & 0xff) / 255,
            Double((value >> 8) & 0xff) / 255,
            Double(value & 0xff) / 255
        )
    }

    static func color(_ hex: String) -> Color? {
        rgb(hex).map { Color(.sRGB, red: $0.red, green: $0.green, blue: $0.blue, opacity: 1) }
    }
}
