import Foundation

/// What adding files to a project's files said, file by file (the runtime copies one at a time and refuses what
/// is too big, missing or inside the project itself).
struct LibraryAddOutcome: Equatable {
    struct Refusal: Equatable {
        let name: String
        let reason: String
    }

    var addedCount = 0
    var refusals: [Refusal] = []

    var isEmpty: Bool { addedCount == 0 && refusals.isEmpty }

    /// The one line the person reads about what was refused; nil when nothing was.
    var refusalLine: String? {
        guard let first = refusals.first else { return nil }
        if refusals.count == 1 {
            return String(localized: "“\(first.name)” was not added: \(first.reason)")
        }
        return String(localized: "Some files were not added: \(first.reason)")
    }
}

/// `addChatProjectLibraryFile` result: where the copy landed.
struct ChatLibraryAdd: Equatable, Sendable {
    let ref: String?
    let name: String?

    static func decode(_ raw: Any?) throws -> ChatLibraryAdd {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not add the file to the project"))
        }
        return ChatLibraryAdd(ref: (result["ref"] as? String)?.nilIfEmpty, name: (result["name"] as? String)?.nilIfEmpty)
    }
}
