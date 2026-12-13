import XCTest
@testable import Mokun

@MainActor
final class SkillsViewModelTests: XCTestCase {
    func testCancelPendingWorkClearsTheLoadingFlag() async {
        let viewModel = SkillsViewModel()
        viewModel.isLoading = true
        viewModel.loadSkills(apiService: .shared, appState: MokunAppState(), force: true)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(220))
        XCTAssertFalse(viewModel.isLoading)
    }

    func testCancelPendingWorkClearsTheInstallingFlag() async {
        let viewModel = SkillsViewModel()
        viewModel.installSkillPackage(
            from: URL(fileURLWithPath: "/tmp/nonexistent.skill"),
            apiService: .shared,
            appState: MokunAppState()
        )
        XCTAssertTrue(viewModel.isInstalling)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(220))
        XCTAssertFalse(viewModel.isInstalling)
    }

    private func skill(_ name: String, _ description: String = "") -> SkillState {
        SkillState(id: name, name: name, description: description, slashCommand: nil, source: nil, mode: nil, priority: nil)
    }

    func testFilteredSkillsFollowTheInputsAndStaySorted() {
        let viewModel = SkillsViewModel()
        viewModel.skills = [skill("pdf", "Read documents"), skill("Excel", "Spreadsheets"), skill("docx", "Word files")]
        XCTAssertEqual(viewModel.filteredSkills.map(\.name), ["docx", "Excel", "pdf"])
        viewModel.searchText = "word"
        XCTAssertEqual(viewModel.filteredSkills.map(\.name), ["docx"])
        viewModel.searchText = "  "
        XCTAssertEqual(viewModel.filteredSkills.count, 3)
    }

    func testInstallResultSurfacesSkippedSkillsAndIdCollisions() throws {
        let json = """
        {"success": true, "skillId": "alpha", "installedSkills": [
          {"skillId": "alpha", "skillName": "Alpha", "installPath": "/skills/alpha"}],
         "skippedSkills": [{"path": "beta", "error": "missing description"}],
         "idCollisions": [{"skillId": "alpha", "installPath": "/skills/alpha", "existingPath": "/other/alpha"}]}
        """
        let result = try JSONDecoder().decode(SkillInstallResult.self, from: Data(json.utf8))
        let notice = try XCTUnwrap(result.installNotice)
        XCTAssertTrue(notice.contains("beta"))
        XCTAssertTrue(notice.contains("missing description"))
        XCTAssertTrue(notice.contains("alpha"))
    }

    func testPlainInstallResultHasNoNotice() throws {
        let json = #"{"success": true, "skillId": "alpha", "installedSkills": []}"#
        let result = try JSONDecoder().decode(SkillInstallResult.self, from: Data(json.utf8))
        XCTAssertNil(result.installNotice)
    }
}
