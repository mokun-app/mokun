// Views/Providers/ProviderRemoveCopy.swift
// What the remove dialog says: that the models go with the provider, how many, and where chats continue.

import Foundation

enum ProviderRemoveCopy {
    static func message(modelCount: Int, servesChats: Bool, successor: ModelSuccessor.Pick?) -> String {
        var parts = [
            modelCount > 0
                ? String(localized: "Its connection settings are deleted and its \(modelCount) models leave the chat menu.")
                : String(localized: "Its connection settings are deleted.")
        ]
        if servesChats { parts.append(whereChatsGo(successor)) }
        parts.append(String(localized: "This cannot be undone."))
        return parts.joined(separator: " ")
    }

    /// For a dialog that takes the model of the chats away.
    static func whereChatsGo(_ successor: ModelSuccessor.Pick?) -> String {
        guard let successor else { return String(localized: "Chats stay without a model until you pick another.") }
        let target = successor.providerLabel.map { String(localized: "\(successor.name) from \($0)") } ?? successor.name
        return String(localized: "Chats switch to \(target).")
    }
}
