// ViewModels/OnboardingFlow.swift
// Pure rules of the first-run onboarding: the steps, when it shows, and the
// summary rows of the last step. No views, no runtime.

import Foundation

enum OnboardingStep: Int, CaseIterable, Identifiable {
    case welcome, model, bring, connectors, tools, style, about, ready

    var id: Int { rawValue }
    var next: OnboardingStep? { OnboardingStep(rawValue: rawValue + 1) }
    var previous: OnboardingStep? { OnboardingStep(rawValue: rawValue - 1) }
    /// Every step but the first and last can be passed over; the welcome has its own "Skip setup".
    var canSkip: Bool { self != .welcome && self != .ready }
}

enum OnboardingPresentation {
    /// Bumped when a later release adds onboarding steps worth showing again.
    static let currentVersion = 1
    static let launchArgument = "--onboarding"
    static let environmentKey = "MOKUN_ONBOARDING"

    static func isForced(arguments: [String], environment: [String: String]) -> Bool {
        arguments.contains(launchArgument) || environment[environmentKey] == "1"
    }

    /// Shown at launch when the stored version is older than `currentVersion`
    /// (an install that never stored one counts as 0) or when forced. A test
    /// host or `MOKUN_INERT` run shows it only when forced.
    static func shouldPresent(
        completedVersion: Int,
        arguments: [String],
        environment: [String: String],
        isInert: Bool
    ) -> Bool {
        if isForced(arguments: arguments, environment: environment) { return true }
        return !isInert && completedVersion < currentVersion
    }

    static func shouldPresentAtLaunch(
        defaults: UserDefaults = .standard,
        arguments: [String] = ProcessInfo.processInfo.arguments,
        environment: [String: String] = ProcessInfo.processInfo.environment,
        isInert: Bool = MokunRuntimeEnvironment.isInert
    ) -> Bool {
        shouldPresent(
            completedVersion: defaults.integer(forKey: MokunDefaultsKey.onboardingCompletedVersion),
            arguments: arguments,
            environment: environment,
            isInert: isInert
        )
    }

    /// Completing and skipping both end here.
    static func markCompleted(defaults: UserDefaults = .standard) {
        defaults.set(currentVersion, forKey: MokunDefaultsKey.onboardingCompletedVersion)
    }
}

/// One line of the "You're all set" step: what Mokun will use, or that the
/// step was left open, plus the step a "Change" link returns to.
struct OnboardingSummaryRow: Identifiable, Equatable {
    let step: OnboardingStep
    let title: String
    let value: String
    let isConfigured: Bool
    var id: Int { step.rawValue }
}

enum OnboardingSummary {
    static func rows(
        settings: AppSettings?,
        providerName: String?,
        connectorTitles: [String],
        disabledTools: [String],
        values: PersonalizationValues,
        imported: ImportOutcome? = nil
    ) -> [OnboardingSummaryRow] {
        [
            modelRow(settings: settings, providerName: providerName),
            broughtRow(imported),
            connectorsRow(titles: connectorTitles),
            toolsRow(disabled: disabledTools),
            styleRow(values),
            aboutRow(values)
        ]
    }

    private static func modelRow(settings: AppSettings?, providerName: String?) -> OnboardingSummaryRow {
        let title = String(localized: "Model", comment: "Onboarding summary row")
        guard let settings, settings.hasSelectedProvider else {
            return OnboardingSummaryRow(
                step: .model, title: title,
                value: String(localized: "No model yet — add one to start", comment: "Onboarding summary: no model is configured"),
                isConfigured: false
            )
        }
        let provider = providerName ?? settings.liveProviderId
        let value = settings.defaultModel.isEmpty ? provider : "\(provider) · \(settings.defaultModel)"
        return OnboardingSummaryRow(step: .model, title: title, value: value, isConfigured: true)
    }

    private static func broughtRow(_ imported: ImportOutcome?) -> OnboardingSummaryRow {
        let title = String(localized: "Brought along", comment: "Onboarding summary row: what an import from another assistant brought")
        guard let imported else {
            return OnboardingSummaryRow(step: .bring, title: title, value: notSetUp, isConfigured: false)
        }
        return OnboardingSummaryRow(step: .bring, title: title, value: ImportCountText.brought(imported), isConfigured: true)
    }

    private static func connectorsRow(titles: [String]) -> OnboardingSummaryRow {
        let title = String(localized: "Connectors", comment: "Onboarding summary row")
        guard !titles.isEmpty else {
            return OnboardingSummaryRow(step: .connectors, title: title, value: notSetUp, isConfigured: false)
        }
        let listed = titles.prefix(3).joined(separator: ", ")
        let value = titles.count > 3
            ? String(localized: "\(listed) and \(titles.count - 3) more", comment: "Onboarding summary: connected apps; the first argument is a comma-separated list")
            : listed
        return OnboardingSummaryRow(step: .connectors, title: title, value: value, isConfigured: true)
    }

    /// Always configured: all on is the default, not a gap.
    private static func toolsRow(disabled: [String]) -> OnboardingSummaryRow {
        let value = disabled.isEmpty
            ? String(localized: "All on", comment: "Onboarding summary: no chat tool is switched off")
            : String(localized: "\(disabled.count) off — fetched when a chat needs them", comment: "Onboarding summary: number of chat tools switched off")
        return OnboardingSummaryRow(step: .tools, title: String(localized: "Tools"), value: value, isConfigured: true)
    }

    private static func styleRow(_ values: PersonalizationValues) -> OnboardingSummaryRow {
        let title = String(localized: "Answer style", comment: "Onboarding summary row")
        let parts = [values.length?.label, values.tone?.label].compactMap { $0 }
        guard !parts.isEmpty else {
            return OnboardingSummaryRow(step: .style, title: title, value: notSetUp, isConfigured: false)
        }
        return OnboardingSummaryRow(step: .style, title: title, value: parts.joined(separator: " · "), isConfigured: true)
    }

    private static func aboutRow(_ values: PersonalizationValues) -> OnboardingSummaryRow {
        let title = String(localized: "About you", comment: "Onboarding summary row")
        if values.hasNoFreeText {
            return OnboardingSummaryRow(
                step: .about,
                title: title,
                value: String(localized: "Skipped — add it any time", comment: "Onboarding summary: nothing written yet"),
                isConfigured: false
            )
        }
        return OnboardingSummaryRow(
            step: .about,
            title: title,
            value: String(localized: "Added", comment: "Onboarding summary: about-you text exists"),
            isConfigured: true
        )
    }

    private static var notSetUp: String {
        String(localized: "Not set up yet", comment: "Onboarding summary: step left open")
    }
}

/// The three "Try one to start" cards. The prompt lands in the composer, unsent.
struct OnboardingStarter: Identifiable {
    let surface: ClientSurface
    let prompt: String
    var id: String { surface.rawValue }

    static var all: [OnboardingStarter] {
        [
            OnboardingStarter(
                surface: .code,
                prompt: String(localized: "Open a project and explain how it is put together", comment: "Onboarding starter prompt for Code")
            ),
            OnboardingStarter(
                surface: .chat,
                prompt: String(localized: "Plan a weekend trip to Lisbon with a rough budget", comment: "Onboarding starter prompt for Chat")
            ),
            OnboardingStarter(
                surface: .design,
                prompt: String(localized: "A landing page for my side project, in three variants", comment: "Onboarding starter prompt for Design")
            )
        ]
    }
}
