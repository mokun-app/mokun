import Foundation

/// The `@file` popup: its keys, the runtime lookup behind it and the token it writes into the draft.
extension ChatInputViewModel {
    func handleAutocompleteEvent(_ event: AutocompleteEvent) {
        switch event {
        case .hashTyped(let utf16Offset):
            hashUtf16Offset = max(0, utf16Offset - 1)
            autocompleteQuery = ""
            autocompleteSelection = 0
            updateSuggestions()
            showAutocomplete = true
        case .arrowUp:
            guard showAutocomplete, !autocompleteSuggestions.isEmpty else { return }
            autocompleteSelection = max(0, autocompleteSelection - 1)
        case .arrowDown:
            guard showAutocomplete, !autocompleteSuggestions.isEmpty else { return }
            autocompleteSelection = min(autocompleteSuggestions.count - 1, autocompleteSelection + 1)
        case .tabOrEnter:
            guard showAutocomplete, !isSearchingFiles, !autocompleteSuggestions.isEmpty else { return }
            acceptSuggestion(autocompleteSuggestions[min(autocompleteSelection, autocompleteSuggestions.count - 1)])
        case .escape, .deletedPastHash:
            dismissAutocomplete()
        }
    }

    /// Asks the runtime for the files matching `autocompleteQuery`; typed text settles first, and an
    /// answer for an older query is dropped.
    func updateSuggestions() {
        fileSearch?.cancel()
        guard let fileSource else { return }
        let query = autocompleteQuery
        isSearchingFiles = true
        fileSearch = Task { [weak self] in
            if !query.isEmpty {
                try? await Task.sleep(for: MokunTiming.inputDebounce)
                guard !Task.isCancelled else { return }
            }
            let found = (try? await fileSource.composerFiles(matching: query)) ?? []
            guard !Task.isCancelled, let self else { return }
            showFileSuggestions(found)
        }
    }

    private func showFileSuggestions(_ found: [FileSuggestion]) {
        isSearchingFiles = false
        autocompleteSuggestions = Array(found.prefix(FileAutocompletePopup.maxVisible))
        autocompleteSelection = min(autocompleteSelection, max(0, autocompleteSuggestions.count - 1))
    }

    func acceptSuggestion(_ suggestion: FileSuggestion) {
        guard let utf16Offset = hashUtf16Offset else { return }
        var text = inputText
        guard let hashIdx = utf16Index(at: utf16Offset, in: text) else {
            dismissAutocomplete()
            return
        }
        var end = text.index(after: hashIdx)
        while end < text.endIndex && text[end] != " " && text[end] != "\n" {
            end = text.index(after: end)
        }
        text.replaceSubrange(hashIdx..<end, with: ComposerTokenHighlight.fileToken(for: suggestion.path) + " ")
        inputText = text
        dismissAutocomplete()
    }

    func utf16Index(at offset: Int, in text: String) -> String.Index? {
        guard offset >= 0, offset < text.utf16.count else { return nil }
        return String.Index(utf16Offset: offset, in: text)
    }

    func dismissAutocomplete() {
        fileSearch?.cancel()
        isSearchingFiles = false
        showAutocomplete = false
        autocompleteQuery = ""
        autocompleteSuggestions = []
        autocompleteSelection = 0
        hashUtf16Offset = nil
    }
}
