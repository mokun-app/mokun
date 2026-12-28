import XCTest
@testable import Mokun

/// The composer's project chip: when it shows, and what its popover says about the project from the records the
/// client holds. All data is invented.
final class ComposerProjectContextTests: XCTestCase {
    private func project(
        _ id: String, instructions: String? = nil, documents: Int = 0, paths: Int = 0, folder: String? = nil,
        design: Bool = false, system: String? = nil
    ) -> ChatProject {
        var record = ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: instructions, pinned: nil,
            rootPath: "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: 1,
            documents: (0..<documents).map {
                ChatProjectDocument(id: "d\($0)", name: "d\($0).pdf", originalPath: "", storedPath: "documents/d\($0).pdf", sizeBytes: 1, createdAt: 1)
            },
            readOnlyPaths: (0..<paths).map {
                ChatProjectReadOnlyPath(id: "p\($0)", label: "p\($0)", path: "/Users/alice/Ref/p\($0)", enabled: true, isDirectory: true, createdAt: 1)
            },
            design: design ? ChatProjectDesign(outputType: "deck") : nil
        )
        record.workingFolder = folder.map { ChatProjectWorkingFolder(path: $0) }
        record.designSystem = system
        return record
    }

    private let shared = ChatProject.sharedChatPlaceholder(rootPath: "/Users/alice/Chat Workspace")

    private func resolved(
        mode: MokunSurfaceMode = .chat, designComposer: Bool = false, incognito: Bool = false,
        root: String? = "/Users/alice/Projects/garden", projects: [ChatProject]? = nil
    ) -> ChatProject? {
        ComposerProjectContext.project(
            mode: mode, isDesignComposer: designComposer, isIncognito: incognito, workspaceRoot: root,
            projects: projects ?? [project("report"), project("garden"), shared]
        )
    }

    private func settings(memory: Bool) throws -> AppSettings {
        let json = """
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,
         "maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"defaultModel":"local",
         "docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off",
         "toonDelimiter":",","sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true,
         "autoMemoryEnabled":\(memory)}
        """
        return try JSONDecoder().decode(AppSettings.self, from: Data(json.utf8))
    }

    // MARK: Visibility

    func testAChatOfARealProjectShowsItsProject() {
        XCTAssertEqual(resolved()?.id, "garden")
    }

    func testTheRootIsComparedStandardized() {
        XCTAssertEqual(resolved(root: "/Users/alice/Projects/./garden/")?.id, "garden")
    }

    func testNoChipInTheSharedSpaceOrWithoutARoot() {
        XCTAssertNil(resolved(root: shared.rootPath))
        XCTAssertNil(resolved(root: nil))
        XCTAssertNil(resolved(root: ""))
    }

    func testACodeChatNamesItsWorkspaceFolder() {
        let code = resolved(mode: .code, root: "/Users/alice/Developer/seedling", projects: [])
        XCTAssertEqual(code?.name, "seedling")
        XCTAssertEqual(code?.rootPath, "/Users/alice/Developer/seedling")
        XCTAssertNil(resolved(mode: .code, root: nil))
        XCTAssertNil(resolved(mode: .code, incognito: true, root: "/Users/alice/Developer/seedling"))
    }

    func testNoChipForIncognitoOrDesign() {
        XCTAssertNil(resolved(incognito: true))
        XCTAssertNil(resolved(designComposer: true))
        XCTAssertNil(resolved(projects: [project("garden", design: true)]))
    }

    func testAChatOutsideEveryProjectShowsNone() {
        XCTAssertNil(resolved(root: "/Users/alice/Elsewhere"))
    }

    // MARK: Rows

    func testABareProjectSaysNothingAndShowsNoFolderOrSystemRow() throws {
        let rows = ComposerProjectContext.rows(
            project: project("garden"), settings: try settings(memory: true), memoryCount: nil, designSystemTitle: nil
        )
        XCTAssertEqual(rows.map(\.kind), [.instructions, .files, .memory])
        XCTAssertEqual(rows[0].value, "")
        XCTAssertEqual(rows[1].value, "")
        XCTAssertEqual(rows[2].value, "On")
    }

    func testRowsCarryTheProjectsFacts() throws {
        let record = project(
            "garden", instructions: "\n  Answer in short sentences.\nThen ask.", documents: 3, paths: 1,
            folder: "/Users/alice/Allotment/notes", system: "linear"
        )
        let rows = ComposerProjectContext.rows(
            project: record, settings: try settings(memory: false), memoryCount: 12, designSystemTitle: "Linear"
        )
        XCTAssertEqual(rows.map(\.kind), [.instructions, .files, .workingFolder, .memory, .designSystem])
        XCTAssertEqual(rows[0].value, "Answer in short sentences.")
        XCTAssertTrue(rows[1].value.contains("3"))
        XCTAssertEqual(rows[2].value, "notes")
        XCTAssertEqual(rows[3].value, "Off · 12")
        XCTAssertEqual(rows[4].value, "Linear")
    }

    func testTheDesignSystemFallsBackToTheRecordsName() throws {
        let rows = ComposerProjectContext.rows(
            project: project("garden", system: "linear"), settings: nil, memoryCount: nil, designSystemTitle: nil
        )
        XCTAssertEqual(rows.last?.value, "linear")
    }

    func testMemoryWithoutSettingsOrCountIsADash() {
        XCTAssertEqual(ComposerProjectContext.memoryLine(settings: nil, count: nil), "—")
        XCTAssertEqual(ComposerProjectContext.memoryLine(settings: nil, count: 4), "4")
    }

    func testEveryRowJumpsToTheSectionThatEditsIt() {
        let sections = Dictionary(uniqueKeysWithValues: [
            (ComposerProjectContext.Row.Kind.instructions, ProjectHomeSection.instructions),
            (.files, .sources), (.workingFolder, .general), (.memory, .memorySearch), (.designSystem, .general)
        ])
        for (kind, section) in sections {
            XCTAssertEqual(ComposerProjectContext.Row(kind: kind, title: "", value: "").section, section)
        }
    }
}
