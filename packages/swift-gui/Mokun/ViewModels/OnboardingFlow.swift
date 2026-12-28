// ViewModels/OnboardingFlow.swift
// Pure rules of the first-run onboarding: the steps, when it shows, and the
// summary rows of the last step. No views, no runtime.

import Foundation

enum OnboardingStep: Int, CaseIterable, Identifiable {
    case welcome, model, bring, connect, you, terminal, ready

    var id: Int { rawValue }
    var next: OnboardingStep? { OnboardingStep(rawValue: rawValue + 1) }
    var previous: OnboardingStep? { OnboardingStep(rawValue: rawValue - 1) }
    /// Every step but the first and last can be passed over; the welcome has its own "Skip setup".
    var canSkip: Bool { self != .welcome && self != .ready }

    /// The name in the step strip.
    var title: String {
        switch self {
        case .welcome: String(localized: "Welcome")
        case .model: String(localized: "Model")
        case .bring: String(localized: "Bring along")
        case .connect: String(localized: "Connect")
        case .you: String(localized: "You")
        case .terminal: String(localized: "Terminal")
        case .ready: String(localized: "Ready")
        }
    }

    /// The one short line in the footer bar.
    var hint: String? {
        switch self {
        case .welcome, .ready: nil
        case .model: String(localized: "Keys stay in the macOS Keychain.", comment: "Onboarding footer hint")
        case .bring: String(localized: "Read on this Mac. Nothing is kept until you have reviewed it.", comment: "Onboarding footer hint")
        case .connect: String(localized: "Change both later in Settings.", comment: "Onboarding footer hint")
        case .you: String(localized: "Stored on this Mac. A cloud model gets it with your messages.", comment: "Onboarding footer hint")
        case .terminal: String(localized: "Later at any time in Settings › General.", comment: "Onboarding footer hint")
        }
    }

    /// A lock glyph precedes the hints that speak about where data stays.
    var hintHasLock: Bool { self == .model || self == .bring || self == .you }
}

/// What a step needs before its footer button turns from "Skip for now" into "Continue".
struct OnboardingProgress: Equatable {
    var hasModel = false
    var imported = false
    var connectedAnApp = false
    var changedLargeTools = false
    var hasTerminalCommand = false
    var values = PersonalizationValues()

    func isSatisfied(_ step: OnboardingStep) -> Bool {
        switch step {
        case .welcome, .ready: true
        case .model: hasModel
        case .bring: imported
        case .connect: connectedAnApp || changedLargeTools
        case .terminal: hasTerminalCommand
        case .you: values.length != nil || values.tone != nil || !values.hasNoFreeText
        }
    }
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
        modelName: String? = nil,
        arrivingModel: String? = nil,
        connectorTitles: [String],
        disabledTools: [String],
        values: PersonalizationValues,
        imported: ImportOutcome? = nil,
        hasTerminalCommand: Bool = false
    ) -> [OnboardingSummaryRow] {
        [
            modelRow(settings: settings, providerName: providerName, modelName: modelName, arrivingModel: arrivingModel),
            broughtRow(imported),
            appsRow(titles: connectorTitles, disabled: disabledTools),
            youRow(values),
            terminalRow(hasTerminalCommand)
        ]
    }

    private static func modelRow(settings: AppSettings?, providerName: String?, modelName: String?, arrivingModel: String?) -> OnboardingSummaryRow {
        let title = String(localized: "Model", comment: "Onboarding summary row")
        guard let settings, settings.hasSelectedProvider else {
            if let arrivingModel {
                return OnboardingSummaryRow(
                    step: .model, title: title,
                    value: String(localized: "\(arrivingModel) · still downloading", comment: "Onboarding summary: a local model is on its way"),
                    isConfigured: true
                )
            }
            return OnboardingSummaryRow(
                step: .model, title: title,
                value: String(localized: "No model yet — add one to start", comment: "Onboarding summary: no model is configured"),
                isConfigured: false
            )
        }
        let provider = providerName ?? settings.liveProviderId
        let value = settings.defaultModel.isEmpty ? provider : "\(provider) · \(modelName ?? settings.defaultModel)"
        return OnboardingSummaryRow(step: .model, title: title, value: value, isConfigured: true)
    }

    private static func broughtRow(_ imported: ImportOutcome?) -> OnboardingSummaryRow {
        let title = String(localized: "Brought along", comment: "Onboarding summary row: what an import from another assistant brought")
        guard let imported else {
            return OnboardingSummaryRow(step: .bring, title: title, value: notSetUp, isConfigured: false)
        }
        return OnboardingSummaryRow(step: .bring, title: title, value: ImportCountText.brought(imported), isConfigured: true)
    }

    /// Connected app names, then how many large tools are off; all on is the default, not a gap.
    private static func appsRow(titles: [String], disabled: [String]) -> OnboardingSummaryRow {
        let title = String(localized: "Apps & tools", comment: "Onboarding summary row: connected apps and switched-off large tools")
        var parts: [String] = []
        if !titles.isEmpty {
            let listed = titles.prefix(3).joined(separator: ", ")
            parts.append(titles.count > 3
                ? String(localized: "\(listed) and \(titles.count - 3) more", comment: "Onboarding summary: connected apps; the first argument is a comma-separated list")
                : listed)
        }
        if !disabled.isEmpty {
            parts.append(String(localized: "\(disabled.count) large tools off", comment: "Onboarding summary: number of large tools switched off"))
        }
        guard !parts.isEmpty else {
            return OnboardingSummaryRow(step: .connect, title: title, value: notSetUp, isConfigured: false)
        }
        return OnboardingSummaryRow(step: .connect, title: title, value: parts.joined(separator: " · "), isConfigured: true)
    }

    private static func youRow(_ values: PersonalizationValues) -> OnboardingSummaryRow {
        let title = String(localized: "You")
        var parts = [values.length?.label, values.tone?.label].compactMap { $0 }
        if !values.hasNoFreeText {
            parts.append(String(localized: "About you added", comment: "Onboarding summary: about-you text exists"))
        }
        guard !parts.isEmpty else {
            return OnboardingSummaryRow(step: .you, title: title, value: notSetUp, isConfigured: false)
        }
        return OnboardingSummaryRow(step: .you, title: title, value: parts.joined(separator: " · "), isConfigured: true)
    }

    private static func terminalRow(_ isSetUp: Bool) -> OnboardingSummaryRow {
        OnboardingSummaryRow(
            step: .terminal, title: String(localized: "Terminal"),
            value: isSetUp ? String(localized: "“mokun” command set up", comment: "Onboarding summary: every terminal finds the command") : notSetUp,
            isConfigured: isSetUp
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
