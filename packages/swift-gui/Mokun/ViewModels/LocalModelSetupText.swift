// ViewModels/LocalModelSetupText.swift
// The words and steps of the page that customizes a local model.

import Foundation

enum LocalModelSetupText {
    // MARK: - Memory

    /// "38 GB of 64 GB", or what is missing.
    static func memory(_ need: LocalModelSetup.Need, totalMiB: Double) -> String {
        let over = need.overMiB
        guard over > 0 else {
            return LocalModelMemoryBar.share(need.totalMiB, totalMiB: totalMiB)
        }
        return String(
            localized: "Needs \(LocalModelText.memory(need.totalMiB)), \(LocalModelText.memory(over)) too much",
            comment: "Local model that does not fit; both arguments are sizes"
        )
    }

    // MARK: - Conversation length

    /// "131k", "1M"
    static func short(_ tokens: Int) -> String {
        tokens >= 1_000_000 ? "\(tokens / 1_000_000)M" : "\(tokens / 1_000)k"
    }

    /// "About 200 pages, 131k tokens"
    static func length(_ tokens: Int) -> String {
        String(
            localized: "About \(LocalModelText.pages(tokens: tokens)) pages, \(short(tokens)) tokens",
            comment: "Conversation length: a number of pages, then e.g. 131k"
        )
    }

    /// What reading the word table from its drive saves, or costs.
    static func wordTable(_ table: LocalModelSetup.WordTable, fromDrive: Bool) -> String {
        let size = LocalModelText.memory(table.sizeMiB)
        if fromDrive, table.slowDrive == true {
            return String(localized: "The model is on a slow drive, so its answers take longer. Without this, it needs \(size) more memory.", comment: "The argument is a size")
        }
        return String(localized: "Saves \(size) of memory. Answers stay the same.", comment: "The argument is a size")
    }

    /// Every doubling takes the same way on the slider, so short lengths are as easy to hit as long ones.
    static func position(_ tokens: Int) -> Double { log2(Double(max(1, tokens))) }

    /// The length at a place on the slider, in steps of 4,096 tokens.
    static func tokens(at position: Double, in setup: LocalModelSetup) -> Int {
        let stepped = (exp2(position) / 4_096).rounded() * 4_096
        return Int(min(Double(setup.trainedTokens), max(Double(setup.shortestTokens), stepped)))
    }

    // MARK: - Choices

    /// Minutes after which an unused model may leave the memory; 0 = never.
    static func idleSteps(_ setup: LocalModelSetup) -> [Double] {
        let chosen = setup.choices.idleMinutes ?? setup.automatic.idleMinutes
        return Set([5, 10, 60, 240, setup.automatic.idleMinutes, chosen]).filter { $0 > 0 }.sorted() + [0]
    }

    static func idle(_ minutes: Double) -> String {
        if minutes == 0 { return String(localized: "Never", comment: "When an unused model leaves the memory") }
        if minutes >= 60, minutes.truncatingRemainder(dividingBy: 60) == 0 {
            return String(localized: "After \(Int(minutes / 60)) h", comment: "When an unused model leaves the memory; hours")
        }
        return String(localized: "After \(Int(minutes)) min", comment: "When an unused model leaves the memory; minutes")
    }

    static let temperatures: [Double] = [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2]

    static func temperatureSteps(_ chosen: Double?) -> [Double?] {
        [nil] + Set(temperatures + [chosen].compactMap { $0 }).sorted()
    }

    static func temperature(_ value: Double?) -> String {
        value.map { $0.formatted(.number.precision(.fractionLength(1 ... 2))) } ?? automatic
    }

    static var automatic: String { String(localized: "Automatic", comment: "Mokun picks the value itself") }

    /// Automatic, which is all of them, then fewer and fewer.
    static func layerSteps(_ layers: Int, chosen: Int?) -> [Int?] {
        [nil] + Set([layers * 3 / 4, layers / 2, layers / 4, 0] + [chosen].compactMap { $0 }).sorted(by: >)
    }

    static func layers(_ count: Int?, of layers: Int) -> String {
        count.map { String(localized: "\($0) of \(layers)") } ?? automatic
    }

    // MARK: - Versions

    static func versionName(_ version: LocalModelVersion) -> String {
        guard let quality = LocalModelText.quality(bits: version.bits), let step = LocalModelText.step(bits: version.bits) else { return version.version }
        return "\(quality), \(step)"
    }

    static func versionNote(_ version: LocalModelVersion, isHere: Bool) -> String {
        isHere
            ? String(localized: "\(LocalModelText.disk(version.downloadBytes)), on this Mac", comment: "A model version that is here already; the argument is a size")
            : LocalModelText.download(version.downloadBytes)
    }
}

/// What the bar at the bottom says and does while something is changed.
struct LocalModelSetupVerdict: Equatable {
    let text: String
    let action: String
    /// The button does not lead.
    var isDoubtful = false

    static func make(_ version: LocalModelVersion?, isTooLarge: Bool) -> LocalModelSetupVerdict {
        if isTooLarge {
            return LocalModelSetupVerdict(
                text: String(localized: "More than this Mac can hold. Loading may fail."),
                action: version != nil ? String(localized: "Download anyway") : String(localized: "Apply anyway"),
                isDoubtful: true
            )
        }
        guard let version else {
            return LocalModelSetupVerdict(text: String(localized: "Applies from your next message."), action: MokunAction.designApplyEdit.text())
        }
        return LocalModelSetupVerdict(
            text: String(localized: "Downloads \(LocalModelText.disk(version.downloadBytes)). Then it appears in the chat menu.", comment: "Another version of a model; the argument is a size"),
            action: String(localized: "Download")
        )
    }
}
