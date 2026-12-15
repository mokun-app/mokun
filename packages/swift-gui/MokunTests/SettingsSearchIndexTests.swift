import XCTest
@testable import Mokun

final class SettingsSearchIndexTests: XCTestCase {
    func testProjectSettingsAreFoundAsCustomizeHits() {
        let hits = SettingsSearchIndex.customizeHits(matching: "reranker", panes: CustomizePane.chatPanes)
        XCTAssertEqual(hits.first?.pane, .index)
        XCTAssertEqual(
            SettingsSearchIndex.customizeHits(matching: "remember", panes: CustomizePane.chatPanes).first?.pane,
            .memory
        )
    }

    /// Search by meaning is a machine's RAM budget, set once for every project.
    func testOnboardingLeadsToTheWelcomeRowAlone() {
        XCTAssertEqual(SettingsSearchIndex.hits(matching: "onboarding").map(\.id), ["adv.welcome"])
        XCTAssertEqual(SettingsSearchIndex.categories(matching: "onboarding"), [.advanced])
    }

    func testOnDeviceModelsLiveInAdvancedSettings() {
        let hits = SettingsSearchIndex.hits(matching: "semantic")
        XCTAssertEqual(hits.map(\.id), ["adv.onDeviceModels"])
        XCTAssertTrue(SettingsSearchIndex.customizeHits(matching: "semantic", panes: CustomizePane.codePanes).isEmpty)
    }

    func testCustomizeHitsOnlyOfferPanesTheModeHas() {
        XCTAssertFalse(SettingsSearchIndex.customizeHits(matching: "sub-agents", panes: CustomizePane.codePanes).isEmpty)
        XCTAssertTrue(SettingsSearchIndex.customizeHits(matching: "sub-agents", panes: CustomizePane.chatPanes).isEmpty)
    }

    func testPrivacyRowsStayOnThePrivacyPane() {
        for id in ["privacy.local", "privacy.appManagement"] {
            let row = SettingsSearchIndex.rows.first { $0.id == id }
            XCTAssertEqual(row?.category, .privacy, id)
        }
    }

    func testAppManagementSearchLandsOnPrivacy() {
        let hits = SettingsSearchIndex.hits(matching: "chrome playwright")
        XCTAssertTrue(hits.contains { $0.id == "privacy.appManagement" })
        XCTAssertEqual(hits.first { $0.id == "privacy.appManagement" }?.category, .privacy)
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
        XCTAssertTrue(SettingsSearchIndex.hits(matching: "context size").contains { $0.id == "context.tokens" })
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
