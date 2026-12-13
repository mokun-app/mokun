// DesignGeneratingSourceTokens.swift
// A tiny tokenizer for tinting the code panel: markup tags and attributes,
// strings, punctuation. It works on one line at a time and guesses nothing
// about the language beyond that, so a half-streamed line still tints.

import Foundation

enum DesignGeneratingSourceTokens {
    enum Kind: Equatable { case text, tag, attribute, string, punctuation }

    struct Token: Equatable {
        let kind: Kind
        let text: String
    }

    static func tokenize(_ line: String) -> [Token] {
        let chars = Array(line)
        let selectorEnd = chars.contains("<") ? 0 : (chars.firstIndex(of: "{") ?? 0)
        var tokens: [Token] = []
        var index = 0
        var inTag = false
        var expectName = false
        func add(_ kind: Kind, _ text: String) {
            if let last = tokens.last, last.kind == .text, kind == .text {
                tokens[tokens.count - 1] = Token(kind: kind, text: last.text + text)
            } else {
                tokens.append(Token(kind: kind, text: text))
            }
        }
        while index < chars.count {
            let char = chars[index]
            let next = index + 1 < chars.count ? chars[index + 1] : nil
            if char == "\"" || char == "'" {
                var end = index + 1
                while end < chars.count, chars[end] != char { end += 1 }
                end = min(end + 1, chars.count)
                add(.string, String(chars[index..<end]))
                index = end
            } else if char == "<" {
                let opener = next == "/" || next == "!" ? 2 : 1
                add(.punctuation, String(chars[index..<min(index + opener, chars.count)]))
                index += opener
                inTag = true
                expectName = true
            } else if inTag, char == "/", next == ">" {
                add(.punctuation, "/>")
                index += 2
                inTag = false
            } else if inTag, char == ">" {
                add(.punctuation, ">")
                index += 1
                inTag = false
            } else if isWordCharacter(char) {
                var end = index
                while end < chars.count, isWordCharacter(chars[end]) { end += 1 }
                var after = end
                while after < chars.count, chars[after] == " " { after += 1 }
                let follower = after < chars.count ? chars[after] : nil
                let kind: Kind
                if inTag, expectName { kind = .tag }
                else if follower == "=" || follower == ":" { kind = .attribute }
                else if index < selectorEnd { kind = .tag }
                else { kind = .text }
                add(kind, String(chars[index..<end]))
                expectName = false
                index = end
            } else if "{}()[];:,=<>/.#@&|+*!?".contains(char) {
                add(.punctuation, String(char))
                index += 1
            } else {
                add(.text, String(char))
                index += 1
            }
        }
        return tokens
    }

    /// The first `count` characters of a tokenized line.
    static func truncate(_ tokens: [Token], to count: Int) -> [Token] {
        var remaining = count
        var result: [Token] = []
        for token in tokens where remaining > 0 {
            let text = token.text.count <= remaining ? token.text : String(token.text.prefix(remaining))
            result.append(Token(kind: token.kind, text: text))
            remaining -= text.count
        }
        return result
    }

    private static func isWordCharacter(_ char: Character) -> Bool {
        char.isLetter || char.isNumber || char == "-" || char == "_"
    }
}
