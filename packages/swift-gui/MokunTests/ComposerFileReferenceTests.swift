import AppKit
import XCTest
@testable import Mokun

/// Posted synchronously on the main thread (`queue: nil`); the box only
/// satisfies the Sendable observer closure.
private final class ChangeCount: @unchecked Sendable {
    private(set) var value = 0
    func bump() { value += 1 }
}

/// A Folder-tab row dropped on the composer becomes a `#` reference; Finder
/// files keep attaching.
@MainActor
final class ComposerFileReferenceTests: XCTestCase {
    private let root = "/Users/test/Project"

    private func reference(_ path: String, root: String? = nil, isDirectory: Bool = false) -> ComposerFileReference {
        ComposerFileReference(path: path, root: root ?? self.root, isDirectory: isDirectory)
    }

    private func pasteboard() -> NSPasteboard {
        let board = NSPasteboard(name: NSPasteboard.Name("mokun.test.\(UUID().uuidString)"))
        board.clearContents()
        addTeardownBlock { board.releaseGlobally() }
        return board
    }

    // MARK: - Token

    func testTokenIsFolderRelativeInsideTheChatsWorkingFolder() {
        XCTAssertEqual(reference("docs/a.md").token(workingFolder: root + "/"), "@docs/a.md")
        XCTAssertEqual(reference("docs", isDirectory: true).token(workingFolder: root), "@docs")
    }

    func testTokenQuotesPathsWithWhitespace() {
        XCTAssertEqual(
            reference("Kunden/Nordlicht GmbH/Angebot.docx").token(workingFolder: root),
            "@\"Kunden/Nordlicht GmbH/Angebot.docx\""
        )
    }

    func testTokenFromAnotherRootIsAbsolute() {
        XCTAssertEqual(
            reference("a b.md", root: "/Users/test/Other").token(workingFolder: root),
            "@\"/Users/test/Other/a b.md\""
        )
        XCTAssertEqual(reference("a.md").token(workingFolder: nil), "@/Users/test/Project/a.md")
    }

    // MARK: - Insertion

    func testInsertionEndsWithASpaceAndLeadsOneAgainstAWord() {
        let token = "@a.md"
        XCTAssertEqual(ComposerFileReference.insertion(of: token, into: "", replacing: NSRange(location: 0, length: 0)), "@a.md ")
        XCTAssertEqual(ComposerFileReference.insertion(of: token, into: "read ", replacing: NSRange(location: 5, length: 0)), "@a.md ")
        XCTAssertEqual(ComposerFileReference.insertion(of: token, into: "read\n", replacing: NSRange(location: 5, length: 0)), "@a.md ")
        XCTAssertEqual(ComposerFileReference.insertion(of: token, into: "read", replacing: NSRange(location: 4, length: 0)), " @a.md ")
    }

    func testTextViewInsertsAtTheEndWhileUnfocusedAndNotifiesTheEditor() {
        let textView = SendableTextView()
        textView.workingFolder = root
        textView.string = "summarize"
        let changed = ChangeCount()
        let token = NotificationCenter.default.addObserver(
            forName: NSText.didChangeNotification, object: textView, queue: nil
        ) { _ in changed.bump() }
        defer { NotificationCenter.default.removeObserver(token) }

        textView.insertFileReference(reference("Nordlicht GmbH/Angebot.docx"))

        XCTAssertEqual(textView.string, "summarize @\"Nordlicht GmbH/Angebot.docx\" ")
        XCTAssertEqual(changed.value, 1, "the binding hears about the insertion like a keystroke")
        XCTAssertEqual(textView.selectedRange().location, (textView.string as NSString).length)
    }

    func testADraftSetIntoAnEmptyFieldKeepsTheComposerFontForItAndForTyping() throws {
        let textView = SendableTextView()
        let font = try XCTUnwrap(NSFont(name: "Georgia", size: 17))

        textView.showDraft("Explain this.", font: font)
        XCTAssertEqual(textView.textStorage?.attribute(.font, at: 0, effectiveRange: nil) as? NSFont, font)

        textView.showDraft("", font: font)
        textView.insertText("typed", replacementRange: NSRange(location: 0, length: 0))
        XCTAssertEqual(textView.textStorage?.attribute(.font, at: 0, effectiveRange: nil) as? NSFont, font)
    }

    func testEscAndShiftTabReachTheirActionsButNotDuringAComposition() throws {
        let textView = SendableTextView(frame: NSRect(x: 0, y: 0, width: 200, height: 40))
        var calls: [String] = []
        textView.keys.escape = { calls.append("esc") }
        textView.keys.backTab = { calls.append("mode") }
        func press(_ code: UInt16, _ characters: String, _ flags: NSEvent.ModifierFlags = []) throws {
            textView.keyDown(with: try XCTUnwrap(NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil,
                characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code
            )))
        }
        try press(53, "\u{1b}")
        try press(48, "\u{19}", .shift)
        XCTAssertEqual(calls, ["esc", "mode"])
        textView.setMarkedText("ni", selectedRange: NSRange(location: 2, length: 0), replacementRange: NSRange(location: 0, length: 0))
        try press(53, "\u{1b}")
        XCTAssertEqual(calls, ["esc", "mode"])
    }

    func testUndoAfterTheAppReplacedADraftLeavesTheNewTextAlone() throws {
        let textView = SendableTextView(frame: NSRect(x: 0, y: 0, width: 200, height: 40))
        textView.allowsUndo = true
        let window = NSWindow(contentRect: textView.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView?.addSubview(textView)
        textView.insertText("a sent message", replacementRange: NSRange(location: 0, length: 0))
        let undo = try XCTUnwrap(textView.undoManager)
        XCTAssertTrue(undo.canUndo)

        textView.replaceText(with: "")

        undo.undo()
        XCTAssertEqual(textView.string, "")
    }

    func testALeadingAtOpensTheFilesUnlessAnAgentAnswersIt() {
        let model = ChatInputViewModel()
        model.inputText = "@"
        model.updateAgentPalette(for: "@")
        model.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 1))
        XCTAssertTrue(model.showAutocomplete)
        XCTAssertFalse(model.showAgentPalette)

        model.mentionableAgents = [AgentMentionOption(name: "morning", title: "Morning briefing")]
        model.updateAgentPalette(for: "@")
        XCTAssertTrue(model.showAgentPalette)
        model.handleCommandEvent(.escape)
        XCTAssertFalse(model.showAgentPalette)
        XCTAssertFalse(model.showAutocomplete, "one escape closes what the @ opened")
    }

    // MARK: - Drop routing

    func testTreeDragRoutesToAReferenceEvenThoughItAlsoCarriesAFileURL() throws {
        let board = pasteboard()
        let item = NSPasteboardItem()
        let url = URL(fileURLWithPath: root + "/docs/a.md")
        item.setString(url.absoluteString, forType: .fileURL)
        item.setData(try JSONEncoder().encode(reference("docs/a.md")), forType: ComposerFileReference.pasteboardType)
        board.writeObjects([item])

        XCTAssertEqual(ComposerDrop.route(board), .reference(reference("docs/a.md")))
    }

    func testFinderDragStillAttaches() {
        let board = pasteboard()
        board.writeObjects([URL(fileURLWithPath: root + "/docs/a.md") as NSURL])

        XCTAssertFalse(ComposerFileReference.isPresent(in: board))
        XCTAssertEqual(ComposerDrop.route(board), .attach)
    }

    func testEmptyDragRoutesToNothing() {
        XCTAssertEqual(ComposerDrop.route(pasteboard()), .none)
    }

    func testRowDragProviderCarriesTheReferenceOnlyInAWorkingFolder() async throws {
        let node = WorkspaceFileNode(id: "docs/a b.md", name: "a b.md", relativePath: "docs/a b.md", isDirectory: false)
        let folderActions = ExplorerActions(
            workspaceRoot: root, explorer: WorkspaceExplorerStore(), editorStore: WorkspaceEditorStore(),
            requestDelete: { _ in }, activate: { _, _ in }, profile: .workingFolder
        )
        let provider = folderActions.dragProvider(for: node)
        XCTAssertTrue(provider.hasItemConformingToTypeIdentifier(ComposerFileReference.typeIdentifier))
        XCTAssertTrue(provider.canLoadObject(ofClass: URL.self), "moves in the tree and drags to Finder keep working")
        let data: Data = try await withCheckedThrowingContinuation { continuation in
            provider.loadDataRepresentation(forTypeIdentifier: ComposerFileReference.typeIdentifier) { data, error in
                if let data { continuation.resume(returning: data) } else { continuation.resume(throwing: error ?? CocoaError(.fileReadUnknown)) }
            }
        }
        XCTAssertEqual(try JSONDecoder().decode(ComposerFileReference.self, from: data), reference("docs/a b.md"))

        let codeActions = ExplorerActions(
            workspaceRoot: root, explorer: WorkspaceExplorerStore(), editorStore: WorkspaceEditorStore(),
            requestDelete: { _ in }, activate: { _, _ in }
        )
        XCTAssertFalse(codeActions.dragProvider(for: node).hasItemConformingToTypeIdentifier(ComposerFileReference.typeIdentifier))
    }
}
