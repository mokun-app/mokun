// Models/ProvidersTarget.swift
// A row of Settings › Providers another surface asks for: the chat model menu, the composer's warning,
// the settings search.

import Foundation

enum ProvidersTarget: Equatable {
    case allModels
    case provider(String)
    case addProvider
}
