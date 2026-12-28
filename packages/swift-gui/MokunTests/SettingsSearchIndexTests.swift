import XCTest
@testable import Mokun

final class SettingsSearchIndexTests: XCTestCase {
    func testProjectSettingsAreFoundAsCustomizeHits() {
        let hits = SettingsSearchIndex.customizeHits(matching: "reranker", for: .chat)
        XCTAssertEqual(hits.first?.pane, .index)
        XCTAssertEqual(
            SettingsSearchIndex.customizeHits(matching: "remember", for: .chat).first?.pane,
            .memory
        )
    }

    func testOnboardingLeadsToTheWelcomeRowOnGeneral() {
        XCTAssertTrue(SettingsSearchIndex.hits(matching: "onboarding").contains { $0.id == "general.welcome" })
        XCTAssertEqual(SettingsSearchIndex.categories(matching: "onboarding"), [.general])
    }

    /// Search by meaning is a machine's RAM budget, set once for every project: it sits on Memory & search.
    func testOnDeviceModelsLiveOnMemoryAndSearch() {
        let hits = SettingsSearchIndex.hits(matching: "semantic")
        XCTAssertEqual(hits.first { $0.id == "memory.onDeviceModels" }?.category, .memory)
        XCTAssertEqual(Set(hits.map(\.category)), [.memory])
        XCTAssertTrue(SettingsSearchIndex.customizeHits(matching: "semantic", for: .code).isEmpty)
    }

    func testCustomizeHitsOnlyOfferPanesTheModeHas() {
        XCTAssertFalse(SettingsSearchIndex.customizeHits(matching: "sandbox", for: .chat).isEmpty)
        for codeOnly in ["hooks", "docsync"] {
            XCTAssertFalse(SettingsSearchIndex.customizeHits(matching: codeOnly, for: .code).isEmpty, codeOnly)
            XCTAssertTrue(SettingsSearchIndex.customizeHits(matching: codeOnly, for: .chat).isEmpty, codeOnly)
        }
    }

    func testRowsFollowTheirControlsToTheirNewPages() {
        let expected: [(String, SettingsCategory)] = [
            ("general.language", .general), ("general.notifications", .general), ("general.loginItem", .general), ("general.terminalCommand", .general),
            ("general.updates", .general), ("general.welcome", .general),
            ("personalization.terse", .personalization),
            ("web.bundledBrowser", .webSearch), ("web.places", .webSearch),
            ("backup.settingsFile", .backup),
            ("adv.context.auto", .advanced), ("adv.context.tokens", .advanced), ("adv.context.buffer", .advanced),
            ("adv.rebuildIndex", .advanced)
        ]
        for (id, category) in expected {
            XCTAssertEqual(SettingsSearchIndex.rows.first { $0.id == id }?.category, category, id)
        }
        let retired = ["adv.caveman", "adv.welcome", "adv.updates", "adv.settingsFile", "adv.onDeviceModels", "appearance.language", "appearance.places", "chats.notifications", "chats.loginItem", "backup.rebuildIndex"]
        XCTAssertTrue(SettingsSearchIndex.rows.allSatisfy { !retired.contains($0.id) && !$0.id.hasPrefix("privacy.") && !$0.id.hasPrefix("context.") })
    }

    func testAppManagementSearchLandsOnWebAndBrowser() {
        let hits = SettingsSearchIndex.hits(matching: "chrome playwright")
        XCTAssertEqual(hits.first { $0.id == "web.bundledBrowser" }?.category, .webSearch)
    }

    /// A row's search entry reads the label the pane draws, so every label has an entry
    /// and the entry's title is that label.
    func testEveryRowLabelHasASearchEntryTitledByIt() {
        let labelled = SettingsSearchIndex.rows.compactMap { row in row.label.map { ($0, row.title) } }
        XCTAssertEqual(Set(labelled.map(\.0)), Set(SettingsRowLabel.allCases))
        for (label, title) in labelled {
            XCTAssertEqual(title, label.title)
        }
    }

    func testSearchFindsRowsByTheirCurrentLabels() {
        XCTAssertTrue(SettingsSearchIndex.hits(matching: "context size").contains { $0.id == "adv.context.tokens" })
        XCTAssertEqual(SettingsSearchIndex.hits(matching: "desk pet").first?.title, SettingsRowLabel.deskPet.title)
        XCTAssertFalse(SettingsSearchIndex.rows.contains { $0.title == "Context Messages" })
    }

    func testEveryShortcutIsFoundByItsPaneTitle() {
        for id in MokunHotKeyID.allCases {
            let hit = SettingsSearchIndex.rows.first { $0.id == "keyboard.\(id.rawValue)" }
            XCTAssertEqual(hit?.title, id.title)
        }
    }

    func testProvidersLiveInSettings() {
        XCTAssertEqual(SettingsSearchIndex.categories(matching: "api key").first, .providers)
    }

    func testBackupSearchLandsOnBackup() {
        let hits = SettingsSearchIndex.hits(matching: "zip backup")
        XCTAssertTrue(hits.contains { $0.id == "backup.export" })
        XCTAssertEqual(hits.first { $0.id == "backup.export" }?.category, .backup)
        XCTAssertEqual(SettingsSearchIndex.categories(matching: "restore").first, .backup)
    }
}

/// `SettingsCard` groups a section's subviews: rows become cells, a note joins
/// the row above it, a bare subview splits the card.
final class SettingsCardLayoutTests: XCTestCase {
    func testNotesJoinTheRowAbove() {
        XCTAssertEqual(
            SettingsCardLayout.blocks([.row, .note, .row, .row, .note, .note]),
            [.card([[0, 1], [2], [3, 4, 5]])]
        )
    }

    func testLeadingNoteIsItsOwnCell() {
        XCTAssertEqual(SettingsCardLayout.blocks([.note, .row]), [.card([[0], [1]])])
    }

    func testBareSubviewSplitsTheCard() {
        XCTAssertEqual(
            SettingsCardLayout.blocks([.row, .bare, .row, .note]),
            [.card([[0]]), .bare(1), .card([[2, 3]])]
        )
        XCTAssertEqual(SettingsCardLayout.blocks([.bare]), [.bare(0)])
        XCTAssertEqual(SettingsCardLayout.blocks([]), [])
    }
}

final class SettingsDialogSizeTests: XCTestCase {
    func testSettingsHugsSidebarAndReadingColumnOnAWideWindow() {
        let size = ShellModalMetrics.size(for: .settings, window: CGSize(width: 2000, height: 1400))
        let readingRight = ShellModalMetrics.sidebarWidth + ShellModalMetrics.contentInset + SettingsMetrics.pageMaxWidth
        XCTAssertEqual(size.width - readingRight, MokunHeaderMetrics.pageTrailingInset)
        XCTAssertEqual(size.height, ShellModalMetrics.maximumHeight)
    }

    func testSettingsShrinksWithASmallWindow() {
        let size = ShellModalMetrics.size(for: .settings, window: CGSize(width: 900, height: 600))
        XCTAssertEqual(size.width, 900 - ShellModalMetrics.horizontalMargin * 2)
        XCTAssertEqual(size.height, 600 - ShellModalMetrics.verticalMargin * 2)
    }

    func testTheSettingsListFitsTheDefaultWindowAndGetsRoomyWhenItCan() {
        let sizes = SettingsCategory.groups.map(\.count)
        let dialog = ShellModalMetrics.size(for: .settings, window: CGSize(width: 1200, height: 800)).height
        XCTAssertEqual(ShellModalSidebarDensity.fitting(height: dialog, groupSizes: sizes), .compact)
        XCTAssertLessThanOrEqual(ShellModalSidebarDensity.compact.height(groupSizes: sizes), dialog, "no page hides below the fold")
        XCTAssertEqual(ShellModalSidebarDensity.fitting(height: ShellModalMetrics.maximumHeight, groupSizes: sizes), .roomy)
        XCTAssertEqual(ShellModalSidebarDensity.fitting(height: ShellModalMetrics.maximumHeight, groupSizes: sizes + [4]), .compact)
    }
}
