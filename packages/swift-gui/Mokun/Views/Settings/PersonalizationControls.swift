// Views/Settings/PersonalizationControls.swift
// The controls of answer style and about-you, written once. The Settings
// "Personalization" pane and the onboarding's You step both lay these out;
// each host owns where the values are saved.

import SwiftUI

/// Length, tone, structure, emoji and language rows of one card. A function,
/// not a view: the card lays out each row it is handed, so they must reach it
/// as separate subviews.
@MainActor @ViewBuilder
func personalizationStyleRows(_ values: Binding<PersonalizationValues>) -> some View {
    settingsSegmentedRow(
        SettingsRowLabel.length.title,
        selection: values.length,
        options: AnswerLength.allCases.map { SettingsSegmentOption(value: AnswerLength?.some($0), label: $0.label) }
    )
    settingsSegmentedRow(
        SettingsRowLabel.tone.title,
        selection: values.tone,
        options: AnswerTone.allCases.map { SettingsSegmentOption(value: AnswerTone?.some($0), label: $0.label) }
    )
    SettingsToggleRow(
        title: SettingsRowLabel.headingsAndLists.title,
        detail: String(localized: "Structure longer answers"),
        isOn: Binding(get: { values.wrappedValue.structure ?? false }, set: { values.wrappedValue.structure = $0 })
    )
    SettingsToggleRow(
        title: SettingsRowLabel.emoji.title,
        detail: String(localized: "Allow emoji in answers"),
        isOn: Binding(get: { values.wrappedValue.emoji ?? false }, set: { values.wrappedValue.emoji = $0 })
    )
    settingsPickerRow(
        SettingsRowLabel.language.title,
        selection: Binding(
            get: { values.wrappedValue.language ?? PersonalizationValues.followUserLanguage },
            set: { values.wrappedValue.language = $0 }
        ),
        options: answerLanguageOptions(including: values.wrappedValue.language)
    )
}

private func answerLanguageOptions(including stored: String?) -> [SettingsSegmentOption<String>] {
    let followMe = SettingsSegmentOption(
        value: PersonalizationValues.followUserLanguage,
        label: String(localized: "Follow my language", comment: "Answer language: reply in the language the user writes in")
    )
    return [followMe] + AnswerLanguageCatalog.options(including: stored).map {
        SettingsSegmentOption(value: $0, label: AnswerLanguageCatalog.name(forTag: $0))
    }
}

/// "What should Mokun know about you?" and "How should Mokun respond?" — one
/// row each, for the same reason as the style rows.
@MainActor @ViewBuilder
func personalizationTextRows(_ values: Binding<PersonalizationValues>) -> some View {
    settingsTextFieldRow(
        SettingsRowLabel.preferredName.title,
        text: Binding(
            get: { values.wrappedValue.preferredName },
            set: { values.wrappedValue.preferredName = PersonalizationValues.clampedName($0) }
        ),
        placeholder: String(localized: "Your first name", comment: "Placeholder of the preferred-name field")
    )
    personalizationAboutArea(values, title: SettingsRowLabel.aboutYou.title)
    PersonalizationTextArea(
        title: SettingsRowLabel.responseInstructions.title,
        placeholder: String(localized: "e.g. Skip the preamble. Show code before explaining it. Ask before big refactors."),
        text: values.responseInstructions,
        starters: [
            PersonalizationStarter(
                chip: String(localized: "+ No preamble", comment: "Starter chip for the response instructions"),
                line: String(localized: "Skip the preamble and answer first.", comment: "Starter line for the response instructions")
            ),
            PersonalizationStarter(
                chip: String(localized: "+ Code first", comment: "Starter chip for the response instructions"),
                line: String(localized: "Show code before explaining it.", comment: "Starter line for the response instructions")
            ),
            PersonalizationStarter(
                chip: String(localized: "+ Ask first", comment: "Starter chip for the response instructions"),
                line: String(localized: "Ask before big refactors.", comment: "Starter line for the response instructions")
            )
        ]
    )
}

/// The about-you text with its starter chips; Settings and the onboarding step title it their own way.
@MainActor @ViewBuilder
func personalizationAboutArea(_ values: Binding<PersonalizationValues>, title: String) -> some View {
    PersonalizationTextArea(
        title: title,
        placeholder: String(localized: "e.g. I'm a product designer. I mostly build web prototypes in React and write in German and English."),
        text: values.aboutUser,
        starters: [
            PersonalizationStarter(
                chip: String(localized: "+ My role", comment: "Starter chip for the about-you text"),
                line: String(localized: "I work as …", comment: "Starter line for the about-you text")
            ),
            PersonalizationStarter(
                chip: String(localized: "+ Tools I use", comment: "Starter chip for the about-you text"),
                line: String(localized: "Tools I use: …", comment: "Starter line for the about-you text")
            ),
            PersonalizationStarter(
                chip: String(localized: "+ Languages", comment: "Starter chip for the about-you text"),
                line: String(localized: "I write in …", comment: "Starter line for the about-you text")
            )
        ]
    )
}

struct PersonalizationStarter: Identifiable {
    let chip: String
    let line: String
    var id: String { chip }
}

/// A multi-line field with a live counter and chips that add a starter line.
struct PersonalizationTextArea: View {
    let title: String
    let placeholder: String
    @Binding var text: String
    let starters: [PersonalizationStarter]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
            editor
            HStack(spacing: 8) {
                ForEach(starters) { starter in
                    Button(starter.chip) {
                        text = PersonalizationValues.inserting(starter.line, into: text)
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
                Spacer(minLength: 8)
                counter
            }
        }
    }

    private var counter: some View {
        // The runtime counts UTF-16 units, so the counter does too.
        let limit = PersonalizationValues.textLimit
        let used = text.utf16.count
        return Text("\(used.formatted()) / \(limit.formatted())", comment: "Character counter: used / allowed")
            .font(MokunType.chrome(MokunType.caption))
            .monospacedDigit()
            .foregroundStyle(used >= limit ? MokunTheme.warning : MokunTheme.inkMuted)
    }

    private var editor: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        return TextEditor(
            text: Binding(get: { text }, set: { text = PersonalizationValues.clamped($0) })
        )
        .font(MokunType.chrome(MokunType.body))
        .foregroundStyle(MokunTheme.ink)
        .scrollContentBackground(.hidden)
        .accessibilityLabel(title)
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
        .frame(minHeight: 96, maxHeight: 140)
        .overlay(alignment: .topLeading) {
            if text.isEmpty {
                Text(placeholder)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .settingsFieldBackground(shape)
    }
}

/// "Remember things from chats" — the existing memory opt-in.
struct PersonalizationMemoryRow: View {
    @Binding var values: PersonalizationValues

    var body: some View {
        SettingsToggleRow(
            title: String(localized: "Remember things from chats"),
            detail: String(localized: "Mokun keeps short notes it can reuse — you can see and delete every one under This project › Memory."),
            isOn: $values.remembersChats
        )
    }
}
