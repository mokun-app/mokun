// Views/Settings/PersonalizationPreview.swift
// One sample answer that changes with the answer-style picks, so a length or
// tone is seen rather than guessed. Illustration only: the real answer comes
// from the model, shaped by the same fields. The sample is Markdown and goes
// through the chat's own answer renderer, so headings and lists look as they
// do in a transcript.

import SwiftUI

enum PersonalizationSample {
    static var question: String {
        String(localized: "What can I cook tonight with eggs, pasta and a bit of cheese?", comment: "Answer-style preview: the user's question")
    }

    /// Markdown, assembled from the localized pieces below.
    static func answer(_ values: PersonalizationValues) -> String {
        let length = values.length ?? .balanced
        let tone = values.tone ?? .neutral
        let emoji = values.emoji == true
        return opener(tone, emoji: emoji) + body(length, structured: values.structure == true) + closer(tone, length: length, emoji: emoji)
    }

    /// One emoji family per tone: playful 🍝, warm ✨, neutral none.
    private static func mark(_ tone: AnswerTone, emoji: Bool) -> String {
        guard emoji else { return "" }
        switch tone {
        case .playful: return " 🍝"
        case .warm: return " ✨"
        case .neutral: return ""
        }
    }

    private static func opener(_ tone: AnswerTone, emoji: Bool) -> String {
        let text: String
        switch tone {
        case .playful: text = String(localized: "Good news: you already have dinner, you just don't know it yet.", comment: "Answer-style preview: playful opening")
        case .warm: text = String(localized: "That's a lovely little combination — here's an easy idea.", comment: "Answer-style preview: warm opening")
        case .neutral: return ""
        }
        return text + mark(tone, emoji: emoji) + (emoji ? "\n\n" : " ")
    }

    private static func closer(_ tone: AnswerTone, length: AnswerLength, emoji: Bool) -> String {
        guard tone == .playful, length != .brief else { return "" }
        return "\n\n" + String(localized: "Buon appetito.", comment: "Answer-style preview: playful closing") + mark(tone, emoji: emoji)
    }

    private static func body(_ length: AnswerLength, structured: Bool) -> String {
        switch length {
        case .brief:
            return String(localized: "Make a quick carbonara: cook the pasta, whisk the eggs with grated cheese, stir it into the hot pasta off the heat and add plenty of black pepper.", comment: "Answer-style preview: brief answer")
        case .balanced:
            return [
                String(localized: "Make a simple carbonara.", comment: "Answer-style preview: balanced answer, line 1"),
                String(localized: "Cook the pasta and keep a cup of the cooking water. Whisk two eggs with a handful of grated cheese.", comment: "Answer-style preview: balanced answer, line 2"),
                String(localized: "Take the pan off the heat, toss the hot pasta with the egg mix and a splash of the water until it turns creamy, then finish with black pepper.", comment: "Answer-style preview: balanced answer, line 3")
            ].joined(separator: "\n\n")
        case .thorough:
            return structured ? thoroughStructured : thoroughProse
        }
    }

    private static var thoroughStructured: String {
        func list(_ items: [String]) -> String { items.map { "- " + $0 }.joined(separator: "\n") }
        return [
            String(localized: "A quick carbonara, ready in about 15 minutes.", comment: "Answer-style preview: thorough answer, line 1"),
            "### " + String(localized: "Ingredients", comment: "Answer-style preview: heading"),
            list([
                String(localized: "200 g pasta", comment: "Answer-style preview: bullet"),
                String(localized: "2 eggs and a handful of grated cheese", comment: "Answer-style preview: bullet"),
                String(localized: "Black pepper, and salt for the water", comment: "Answer-style preview: bullet")
            ]),
            "### " + String(localized: "Steps", comment: "Answer-style preview: heading"),
            list([
                String(localized: "Cook the pasta in salted water and keep a cup of the cooking water.", comment: "Answer-style preview: bullet"),
                String(localized: "Whisk the eggs with the cheese.", comment: "Answer-style preview: bullet"),
                String(localized: "Off the heat, toss the hot pasta with the egg mix and a splash of water until creamy.", comment: "Answer-style preview: bullet")
            ]),
            "### " + String(localized: "Tips", comment: "Answer-style preview: heading"),
            list([
                String(localized: "Keep the pan off the heat, or the eggs will scramble.", comment: "Answer-style preview: bullet"),
                String(localized: "Got bacon or mushrooms? Fry them first and toss them in.", comment: "Answer-style preview: bullet")
            ])
        ].joined(separator: "\n\n")
    }

    private static var thoroughProse: String {
        [
            String(localized: "A quick carbonara, ready in about 15 minutes. You need 200 g of pasta, two eggs, a handful of grated cheese, black pepper and salt for the water.", comment: "Answer-style preview: thorough answer as running prose, first paragraph"),
            String(localized: "Cook the pasta in salted water and keep a cup of the cooking water. Whisk the eggs with the cheese, then take the pan off the heat and toss the hot pasta with the egg mix and a splash of water until it turns creamy.", comment: "Answer-style preview: thorough answer as running prose, second paragraph"),
            String(localized: "Keep the pan off the heat, or the eggs will scramble. If you have bacon or mushrooms, fry them first and toss them in.", comment: "Answer-style preview: thorough answer as running prose, last paragraph")
        ].joined(separator: "\n\n")
    }
}

struct PersonalizationPreviewCard: View {
    let values: PersonalizationValues

    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 12) {
            Text("Preview")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            userBubble
            MarkdownText(PersonalizationSample.answer(values), stripXml: false)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .animation(MokunMotion.quick, value: PersonalizationSample.answer(values))
            Text(languageNote)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    /// The transcript's user bubble (`UserRow`): prose face on a bordered panel.
    private var userBubble: some View {
        HStack {
            Spacer(minLength: 32)
            Text(PersonalizationSample.question)
                .font(MokunTheme.proseFont(fontSize))
                .foregroundStyle(MokunTheme.ink)
                .lineSpacing(fontSize * 0.38)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(MokunTheme.windowBackground)
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                        )
                )
        }
    }

    private var languageNote: String {
        if values.followsUserLanguage {
            return String(localized: "Replies come in the language you write in.", comment: "Answer-style preview note")
        }
        let name = AnswerLanguageCatalog.name(forTag: values.language ?? "")
        return String(localized: "Replies come in \(name).", comment: "Answer-style preview note; the argument is a language name")
    }
}
