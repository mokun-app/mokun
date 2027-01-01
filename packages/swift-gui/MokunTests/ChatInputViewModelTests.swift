import XCTest
import MokunGUIKit
import Observation
@testable import Mokun

@MainActor
final class ChatInputViewModelTests: XCTestCase {
    func testCommandPaletteFiltersAndAcceptsCommand() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.forSurface(.code), surfaceMode: .code)

        viewModel.inputText = "/rev"
        viewModel.handleTextChange(viewModel.inputText)

        XCTAssertTrue(viewModel.showCommandPalette)
        XCTAssertEqual(viewModel.commandSuggestions.map(\.id), ["review"])

        viewModel.handleCommandEvent(.tabOrEnter)

        XCTAssertEqual(viewModel.inputText, "/review ")
        XCTAssertFalse(viewModel.showCommandPalette)
        XCTAssertTrue(viewModel.commandSuggestions.isEmpty)
    }

    func testACommandWithAPageOpensItAndLeavesNothingToSend() throws {
        let viewModel = ChatInputViewModel()
        var opened: [ComposerCommandPage] = []
        viewModel.openPage = { opened.append($0) }
        let wire = #"[{"id":"hooks","opens":"hooks"},{"id":"later","opens":"someday"}]"#
        let commands = try JSONDecoder().decode([ComposerSlashCommand].self, from: Data(wire.utf8))
        viewModel.setAvailableComposerCommands(commands, surfaceMode: .code)

        viewModel.inputText = "/hoo"
        viewModel.handleTextChange(viewModel.inputText)
        viewModel.handleCommandEvent(.tabOrEnter)
        XCTAssertEqual(opened, [.pane(.hooks)])
        XCTAssertEqual(viewModel.inputText, "")

        viewModel.inputText = "/hooks "
        XCTAssertTrue(viewModel.openTypedPage())
        XCTAssertEqual(opened, [.pane(.hooks), .pane(.hooks)])

        for text in ["/hooks are slow, why?", "/later", "hooks"] {
            viewModel.inputText = text
            XCTAssertFalse(viewModel.openTypedPage(), text)
        }
    }

    func testAControlTypedInFullLeavesReturnToTheSend() throws {
        let viewModel = ChatInputViewModel()
        let wire = #"[{"id":"compact","control":true},{"id":"review"}]"#
        let commands = try JSONDecoder().decode([ComposerSlashCommand].self, from: Data(wire.utf8))
        viewModel.setAvailableComposerCommands(commands, surfaceMode: .code)
        for (text, takesKeys) in [("/comp", true), ("/compact", false), ("/review", true)] {
            viewModel.inputText = text
            viewModel.handleTextChange(text)
            XCTAssertEqual(viewModel.commandRowsTakeKeys, takesKeys, text)
        }
    }

    func testAPanelCommandAsksTheComposerToOpenIt() throws {
        let appState = MokunAppState()
        appState.open(try XCTUnwrap(ComposerCommandPage(wire: "model")))
        appState.open(try XCTUnwrap(ComposerCommandPage(wire: "context")))
        XCTAssertEqual(appState.composerPanels.model, 1)
        XCTAssertEqual(appState.composerPanels.context, 1)
    }

    func testCommandPaletteDismissesAfterCompletedCommand() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.forSurface(.code), surfaceMode: .code)

        viewModel.inputText = "/review this file"
        viewModel.handleTextChange(viewModel.inputText)

        XCTAssertFalse(viewModel.showCommandPalette)
        XCTAssertTrue(viewModel.commandSuggestions.isEmpty)
        XCTAssertEqual(viewModel.activeComposerCommand?.id, "review")
    }

    func testCommandPaletteSaysWhenNoCommandMatches() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.forSurface(.code), surfaceMode: .code)

        viewModel.updateCommandPalette(for: "/nosuchcommand")
        XCTAssertTrue(viewModel.saysNoCommandMatches)

        viewModel.updateCommandPalette(for: "/srv/data/readme.txt")
        XCTAssertFalse(viewModel.showCommandPalette)
    }

    func testChatSurfaceHidesCodeCommandsEvenWhenServerSendsThem() {
        let viewModel = ChatInputViewModel()
        viewModel.setAvailableComposerCommands(ComposerSlashCommand.all, surfaceMode: .chat)

        viewModel.inputText = "/"
        viewModel.handleCommandEvent(.slashTyped)

        XCTAssertTrue(viewModel.showCommandPalette)
        XCTAssertFalse(viewModel.commandSuggestions.contains { $0.category == "Code" })
        XCTAssertTrue(viewModel.commandSuggestions.contains { $0.id == "table" })
        XCTAssertNil(ComposerSlashCommand.leadingCommand(in: "/commit", commands: viewModel.availableComposerCommands))
    }

    func testAutocompleteReplacesHashReferenceWithSelectedPath() async {
        let viewModel = ChatInputViewModel()
        let files = StubFileSource(answers: [
            "": [FileSuggestion(id: "README.md", path: "README.md", isDirectory: false)],
            "sr": [FileSuggestion(id: "src/App.swift", path: "src/App.swift", isDirectory: false)]
        ])
        viewModel.fileSource = files

        viewModel.inputText = "open #"
        viewModel.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 6))
        await viewModel.fileSearch?.value
        XCTAssertEqual(viewModel.autocompleteSuggestions.map(\.path), ["README.md"])

        viewModel.inputText = "open #s"
        viewModel.handleTextChange(viewModel.inputText)
        viewModel.inputText = "open #sr"
        viewModel.handleTextChange(viewModel.inputText)
        // Return while the answer is out must not pick a row of the previous query.
        viewModel.handleAutocompleteEvent(.tabOrEnter)
        XCTAssertEqual(viewModel.inputText, "open #sr")
        await viewModel.fileSearch?.value

        XCTAssertTrue(viewModel.showAutocomplete)
        XCTAssertEqual(viewModel.autocompleteQuery, "sr")
        XCTAssertEqual(files.queries, ["", "sr"], "a keystroke inside the debounce is not sent")
        XCTAssertEqual(viewModel.autocompleteSuggestions.map(\.path), ["src/App.swift"])

        viewModel.handleAutocompleteEvent(.tabOrEnter)

        XCTAssertEqual(viewModel.inputText, "open #src/App.swift ")
        XCTAssertFalse(viewModel.showAutocomplete)
        XCTAssertNil(viewModel.hashUtf16Offset)
    }

    func testTheTopLevelListingDecodesFilesAndFolders() {
        let rows = MokunAPIService.composerTopLevelFiles(from: [
            "success": true,
            "entries": [["path": "src", "isDirectory": true], ["path": "README.md", "isDirectory": false]]
        ])
        XCTAssertEqual(rows.map(\.path), ["src", "README.md"])
        XCTAssertEqual(rows.map(\.isDirectory), [true, false])
        XCTAssertTrue(MokunAPIService.composerTopLevelFiles(from: ["success": false]).isEmpty)
    }

    func testComposerMcpPinsSurviveFirstSessionIdAssignment() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift", "github"]

        viewModel.adoptComposerMcpPins(from: nil, to: "session-1")

        XCTAssertEqual(viewModel.chatMcpServers, Set(["github", "vibedrift"]))
    }

    func testComposerMcpPinsRestoreWhenSwitchingChats() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift"]
        viewModel.rememberComposerMcpPins(for: "session-a")

        viewModel.adoptComposerMcpPins(from: "session-a", to: "session-b")
        XCTAssertTrue(viewModel.chatMcpServers.isEmpty)

        viewModel.chatMcpServers = ["github"]
        viewModel.adoptComposerMcpPins(from: "session-b", to: "session-a")
        XCTAssertEqual(viewModel.chatMcpServers, Set(["vibedrift"]))
    }

    func testComposerMcpPinsSameSessionIsNoOp() {
        let viewModel = ChatInputViewModel()
        viewModel.chatMcpServers = ["vibedrift"]
        viewModel.adoptComposerMcpPins(from: "session-1", to: "session-1")
        XCTAssertEqual(viewModel.chatMcpServers, Set(["vibedrift"]))
    }

    func testAnOlderComposerRefreshNeverOverwritesANewerOneAndAFailedReadKeepsTheAgents() {
        let viewModel = ChatInputViewModel()
        let stale = viewModel.beginComposerRefresh()
        let fresh = viewModel.beginComposerRefresh()
        viewModel.finishComposerRefresh(fresh, commands: nil, agents: [AgentSummary(name: "morning", title: "Morning")], surfaceMode: .chat)
        viewModel.finishComposerRefresh(stale, commands: nil, agents: [], surfaceMode: .chat)
        XCTAssertEqual(viewModel.mentionableAgents.map(\.id), ["morning"])

        let failed = viewModel.beginComposerRefresh()
        viewModel.finishComposerRefresh(failed, commands: nil, agents: nil, surfaceMode: .chat)
        XCTAssertEqual(viewModel.mentionableAgents.count, 1, "a failed read is not an empty list")
    }

}

@MainActor
final class ComposerDraftStateTests: XCTestCase {
    private func file(_ label: String) -> PendingAttachment {
        var file = PendingAttachment(sourcePath: "/tmp/\(label)", thumbnail: nil, label: label, kind: .document)
        file.ipcId = "id-\(label)"
        return file
    }

    func testOnlyAMessageThatReachesTheTranscriptMovesIt() {
        let state = ComposerDraftState()
        state.noteSend(queued: true)
        XCTAssertEqual(state.sentCount, 0)
        state.noteSend(queued: false)
        XCTAssertEqual(state.sentCount, 1)
    }

    private func state(on chat: String, text: String) -> ComposerDraftState {
        let state = ComposerDraftState()
        _ = state.show(chat)
        state.model.inputText = text
        return state
    }

    /// The state outlives the composer view, so a chat left while another bar showed is restored on return.
    func testEveryChatKeepsItsDraftAndFiles() {
        let state = state(on: "a", text: "draft of a")
        state.pendingAttachments = [file("plan.pdf")]
        _ = state.show("imported")
        _ = state.show("b")
        XCTAssertEqual(state.model.inputText, "")
        XCTAssertTrue(state.pendingAttachments.isEmpty)
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "draft of a")
        XCTAssertEqual(state.pendingAttachments.map(\.label), ["plan.pdf"])
        XCTAssertNil(state.show("a"), "the chat already held changes nothing")
    }

    func testAnEditBorrowsTheFieldAndGivesTheDraftBack() {
        let state = state(on: "a", text: "half typed")
        state.beginEdit("m1", text: "sent earlier")
        XCTAssertEqual(state.model.inputText, "sent earlier")
        state.endEdit()
        XCTAssertEqual(state.model.inputText, "half typed")

        state.beginEdit("m1", text: "sent earlier")
        _ = state.show("b")
        _ = state.show("a")
        XCTAssertNil(state.editingMessageId)
        XCTAssertEqual(state.model.inputText, "half typed", "the edit text never becomes a new message")
    }

    func testAFailedSendReturnsToItsOwnChat() {
        let state = state(on: "a", text: "")
        _ = state.show("b")
        state.model.inputText = "draft of b"
        state.giveBack(to: "a", text: "not sent", attachments: [file("plan.pdf")], editingMessageId: nil, error: "refused")
        XCTAssertEqual(state.model.inputText, "draft of b")
        XCTAssertTrue(state.pendingAttachments.isEmpty)
        XCTAssertNil(state.model.attachError)
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "not sent")
        XCTAssertEqual(state.pendingAttachments.map(\.label), ["plan.pdf"])
        XCTAssertEqual(state.model.attachError, "refused")
    }

    func testAFailedEditReturnsAsAnEdit() {
        let state = state(on: "a", text: "")
        _ = state.show("b")
        state.giveBack(to: "a", text: "changed wording", attachments: [], editingMessageId: "m1", error: nil)
        XCTAssertNil(state.editingMessageId)
        _ = state.show("a")
        XCTAssertEqual(state.editingMessageId, "m1")
        XCTAssertEqual(state.model.inputText, "changed wording")
    }

    func testAPlainSendFailingDuringAnEditJoinsTheWaitingDraft() {
        let state = state(on: "a", text: "")
        state.beginEdit("m1", text: "sent earlier")
        state.giveBack(to: "a", text: "not sent", attachments: [], editingMessageId: nil, error: nil)
        XCTAssertEqual(state.model.inputText, "sent earlier")
        state.endEdit()
        XCTAssertEqual(state.model.inputText, "not sent")
    }

    func testDictationStaysWithTheChatItStartedIn() {
        let state = state(on: "a", text: "Note:")
        let dictation = state.beginDictation()
        state.showDictation("buy")
        XCTAssertEqual(state.model.inputText, "Note: buy")
        _ = state.show("b")
        state.model.inputText = "draft of b"
        XCTAssertTrue(state.dictatesElsewhere)
        state.showDictation("buy oat")
        state.finishDictation("buy oat milk", of: dictation)
        XCTAssertEqual(state.model.inputText, "draft of b")
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "Note: buy oat milk")
    }

    func testAnUnsentFirstMessageComesBackWithItsFilesToItsOwnChat() {
        let inbox = ComposerUnsentInbox()
        let state = ComposerDraftState(unsent: inbox)
        _ = state.show("a")
        state.model.inputText = "draft of a"
        let notes = StoreAttachment(id: "att-1", label: "notes.pdf", originalPath: "/tmp/notes.pdf", kind: "document")
        let gone = StoreAttachment(id: "att-2", label: "gone.pdf", originalPath: nil, kind: "document")
        inbox.leave(for: "new", text: "summarise this", uploaded: [notes, gone], missingIds: ["att-2"])
        state.takeUnsent()
        XCTAssertEqual(state.model.inputText, "draft of a")
        _ = state.show("new")
        XCTAssertEqual(state.model.inputText, "summarise this")
        XCTAssertEqual(state.pendingAttachments.map(\.ipcId), ["att-1"])
        XCTAssertNil(inbox.take(for: "new"), "handed over once")
    }

    func testAMessageThatIsInTheChatAgainLeavesTheFieldUnlessItWasChanged() {
        let inbox = ComposerUnsentInbox()
        let state = ComposerDraftState(unsent: inbox)
        _ = state.show("a")
        inbox.leave(for: "a", text: "Make it blue", uploaded: [])
        state.takeUnsent()
        inbox.withdraw(from: "a", text: "Make it blue")
        state.dropWithdrawn(from: inbox)
        XCTAssertEqual(state.model.inputText, "")

        state.model.inputText = "Make it blue and wider"
        inbox.withdraw(from: "a", text: "Make it blue")
        state.dropWithdrawn(from: inbox)
        XCTAssertEqual(state.model.inputText, "Make it blue and wider")
    }

    func testAComposerAlreadyOnTheNewChatTakesTheUnsentMessage() {
        let inbox = ComposerUnsentInbox()
        let state = ComposerDraftState(unsent: inbox)
        _ = state.show("new")
        inbox.leave(for: "new", text: "", uploaded: [StoreAttachment(id: "att-1", label: "photo.png", originalPath: nil, kind: "image")])
        state.takeUnsent()
        XCTAssertEqual(state.pendingAttachments.map(\.label), ["photo.png"])
    }

    func testTextTypedAfterADictationSurvivesASwitch() {
        let state = state(on: "a", text: "Note:")
        let dictation = state.beginDictation()
        state.showDictation("buy")
        state.finishDictation("buy milk", of: dictation)
        state.model.inputText = "Note: buy milk and bread"
        _ = state.show("b")
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "Note: buy milk and bread")
    }

    func testAnEditDuringADictationDoesNotDoubleTheWords() {
        let state = state(on: "a", text: "Note:")
        let dictation = state.beginDictation()
        state.showDictation("buy oat")
        state.model.inputText = "Note: buy oat today"
        state.showDictation("buy oat milk")
        XCTAssertEqual(state.model.inputText, "Note: buy oat today milk", "later words follow the person's text")
        _ = state.show("b")
        state.finishDictation("buy oat milk", of: dictation)
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "Note: buy oat today milk")
    }

    func testAnEditBeforeTheFinalTranscriptStaysInTheHeldChat() {
        let state = state(on: "a", text: "")
        let dictation = state.beginDictation()
        state.showDictation("buy oat")
        state.model.inputText = "buy rye"
        state.finishDictation("Buy oat.", of: dictation)
        XCTAssertEqual(state.model.inputText, "buy rye", "a rewritten transcript is not added again")
    }

    func testRevisedWordsDoNotSwallowWhatWasSaidAfterTheEdit() {
        XCTAssertEqual(
            ComposerDraftState.unshownWords(of: "Send the tea order, to Mira today.", after: "send the tea order"),
            "to Mira today."
        )
        XCTAssertEqual(ComposerDraftState.unshownWords(of: "Send the tee order.", after: "send the tea order"), "")
        XCTAssertEqual(ComposerDraftState.unshownWords(of: "Send it.", after: "send the tea order"), "")
    }

    func testTheWordsOfAScriptWithoutSpacesAreCounted() {
        XCTAssertEqual(ComposerDraftState.unshownWords(of: "お茶を注文して、明日届けて", after: "お茶を注文して"), "明日届けて")
        XCTAssertEqual(ComposerDraftState.unshownWords(of: "お茶を注文して。", after: "お茶を注文して"), "")
    }

    func testADictationThatNeverRecordedLeavesTheDraftAlone() {
        let state = state(on: "a", text: "Note:")
        _ = state.beginDictation()
        state.model.inputText = "Note: typed instead"
        _ = state.show("b")
        _ = state.show("a")
        XCTAssertEqual(state.model.inputText, "Note: typed instead")
    }

    @MainActor
    @Observable
    final class Microphone {
        var isRecording = false
        var stops = 0
        var clears = 0
        var cancels = 0
    }

    func testAStartThatArrivesAfterTheComposerLeftIsStopped() async {
        let microphone = Microphone()
        let state = state(on: "a", text: "")
        state.viewAppeared()
        _ = state.beginDictation()
        state.viewDisappeared(
            isRecording: { microphone.isRecording }, stop: { microphone.stops += 1 },
            clearError: { microphone.clears += 1 },
            cancelPendingStart: { microphone.cancels += 1 }
        )
        XCTAssertEqual(microphone.stops, 0)
        microphone.isRecording = true
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(microphone.stops, 1)
        XCTAssertEqual(microphone.clears, 0)
        microphone.isRecording = false
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(microphone.clears, 1, "the empty transcript of a stop nobody asked for says nothing")
    }

    func testAPendingStartIsCancelledWhenTheComposerGoesOrItsChatChanges() {
        let microphone = Microphone()
        let state = state(on: "a", text: "")
        state.viewAppeared()
        _ = state.beginDictation()
        state.viewDisappeared(
            isRecording: { microphone.isRecording }, stop: { microphone.stops += 1 },
            clearError: { microphone.clears += 1 },
            cancelPendingStart: { microphone.cancels += 1 }
        )
        XCTAssertEqual(microphone.cancels, 1)

        state.viewAppeared()
        _ = state.beginDictation()
        _ = state.show("b")
        XCTAssertTrue(state.dictatesElsewhere)
        state.abandonStart { microphone.cancels += 1 }
        XCTAssertEqual(microphone.cancels, 2)
        XCTAssertFalse(state.dictatesElsewhere)
    }

    func testWordsSaidAfterAnEditFollowItLive() {
        let state = state(on: "a", text: "")
        let dictation = state.beginDictation()
        state.showDictation("order the tea")
        state.model.inputText = "Order the green tea."
        state.showDictation("order the tea for")
        XCTAssertEqual(state.model.inputText, "Order the green tea. for")
        state.showDictation("order the tea for Mira")
        XCTAssertEqual(state.model.inputText, "Order the green tea. for Mira")
        state.finishDictation("Order the tea for Mira today.", of: dictation)
        XCTAssertEqual(state.model.inputText, "Order the green tea. for Mira today.")
    }

    private func unanswered(_ text: String) -> (ComposerDraftState, ComposerUnsentInbox) {
        let inbox = ComposerUnsentInbox()
        let state = ComposerDraftState(unsent: inbox)
        _ = state.show("new")
        let notes = StoreAttachment(id: "att-1", label: "notes.pdf", originalPath: nil, kind: "document")
        inbox.leave(for: "new", text: text, uploaded: [notes], mayHaveArrived: true)
        state.takeUnsent()
        return (state, inbox)
    }

    func testAMessageThatMayHaveArrivedSaysSoUntilItIsEdited() {
        let (state, _) = unanswered("summarise this")
        XCTAssertTrue(state.showsMayHaveArrived)
        state.model.inputText = "summarise this please"
        XCTAssertFalse(state.showsMayHaveArrived)
        state.forgetUnconfirmed()
        state.model.inputText = "summarise this"
        XCTAssertFalse(state.showsMayHaveArrived, "sent: nothing waits for an answer any more")
    }

    func testTheReturnedDraftLeavesWhenTheChatShowsTheMessage() {
        let (state, _) = unanswered("summarise this")
        state.confirmArrival()
        XCTAssertEqual(state.model.inputText, "")
        XCTAssertTrue(state.pendingAttachments.isEmpty)
        XCTAssertFalse(state.awaitsConfirmation)

        let (edited, _) = unanswered("summarise this")
        edited.model.inputText = "a new question"
        edited.confirmArrival()
        XCTAssertEqual(edited.model.inputText, "a new question")
        XCTAssertTrue(edited.pendingAttachments.isEmpty)
    }

    private func row(_ role: String, _ text: String, documents: [String] = []) throws -> StoreMessage {
        let files = documents.map { #"{"id":"\#($0)","filename":"notes.pdf"}"# }.joined(separator: ",")
        let json = #"{"id":"m1","order":1,"role":"\#(role)","text":"\#(text)","createdAt":0,"documentAttachments":[\#(files)]}"#
        return try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    func testOnlyTheReturnedMessageCountsAsItsArrival() throws {
        let (state, _) = unanswered("summarise this")
        XCTAssertFalse(state.holdsArrival(in: [try row("user", "a question from the phone")]))
        XCTAssertFalse(state.holdsArrival(in: [try row("assistant", "summarise this")]))
        XCTAssertTrue(state.holdsArrival(in: [try row("user", "summarise this")]))

        let (files, _) = unanswered("")
        XCTAssertFalse(files.holdsArrival(in: [try row("user", "")]))
        XCTAssertTrue(files.holdsArrival(in: [try row("user", "", documents: ["att-1"])]))
    }

    func testDictationWaitsWhileAnInputMethodComposes() {
        let state = state(on: "a", text: "")
        let dictation = state.beginDictation()
        state.showDictation("order")
        state.setComposing(true)
        state.model.inputText = "order に"
        state.showDictation("order the tea")
        XCTAssertEqual(state.model.inputText, "order に", "marked text is not written over")
        state.model.inputText = "order 日本"
        state.setComposing(false)
        XCTAssertEqual(state.model.inputText, "order 日本 the tea")

        state.setComposing(true)
        state.finishDictation("order the tea today", of: dictation)
        state.endDictation()
        XCTAssertEqual(state.model.inputText, "order 日本 the tea")
        state.setComposing(false)
        XCTAssertEqual(state.model.inputText, "order 日本 the tea today")
    }

    func testARangeEditLeavesTheInsertionPointWhereTheTextDidNotChange() {
        let caret = NSRange(location: 3, length: 0)
        let tail = ComposerTextEdit(from: "green tea for", to: "green tea for Mira", selection: caret)
        XCTAssertEqual(tail.range, NSRange(location: 13, length: 0))
        XCTAssertEqual(tail.replacement, " Mira")
        XCTAssertEqual(tail.selection, caret)

        let revised = ComposerTextEdit(from: "green tea four", to: "green tea for Mira", selection: caret)
        XCTAssertEqual(revised.selection, caret)

        let following = ComposerTextEdit(
            from: "green tea", to: "green tea for", selection: NSRange(location: 9, length: 0)
        )
        XCTAssertEqual(following.selection, NSRange(location: 13, length: 0))

        let emoji = ComposerTextEdit(from: "tea \u{1F375}", to: "tea \u{1F376}", selection: caret)
        XCTAssertEqual(emoji.range, NSRange(location: 4, length: 2))
        XCTAssertEqual(emoji.replacement, "\u{1F376}")
    }

    func testAStartThatArrivesAfterTheComposerCameBackRuns() async {
        let microphone = Microphone()
        let state = state(on: "a", text: "")
        state.viewAppeared()
        _ = state.beginDictation()
        state.viewAppeared()
        state.viewDisappeared(
            isRecording: { microphone.isRecording }, stop: { microphone.stops += 1 },
            clearError: { microphone.clears += 1 },
            cancelPendingStart: { microphone.cancels += 1 }
        )
        microphone.isRecording = true
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(microphone.stops, 0)
    }

    func testAnotherComposersDictationIsNotWritten() {
        let chat = state(on: "a", text: "draft of a")
        _ = chat.beginDictation()
        let startPage = ComposerDraftState()
        _ = startPage.beginDictation()
        chat.showDictation("for the start page")
        XCTAssertEqual(chat.model.inputText, "draft of a")
    }
}

@MainActor
final class ChatTextEditorSizingTests: XCTestCase {
    func testResolvedHeightUsesPreferredMinimumForEmptyOrInvalidContent() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 0), 56)
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: .nan), 56)
    }

    func testResolvedHeightPreservesContentBetweenMinimumAndMaximum() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 92), 92)
    }

    func testResolvedHeightCapsLongContentAtMaximum() {
        XCTAssertEqual(AutoSizingScrollView.resolvedHeight(contentHeight: 240), 160)
    }

    func testResolvedHeightKeepsBoundsValidWhenMaximumIsBelowMinimum() {
        XCTAssertEqual(
            AutoSizingScrollView.resolvedHeight(contentHeight: 80, minHeight: 56, maxHeight: 40),
            56
        )
    }

    func testResolvedHeightAllowsUnboundedMaximum() {
        XCTAssertEqual(
            AutoSizingScrollView.resolvedHeight(contentHeight: 92, maxHeight: .infinity),
            92
        )
    }
}

final class ComposerUpdateGateTests: XCTestCase {
    func testFontReappliesOnlyWhenSizeOrFaceChanges() {
        let serif14 = ComposerFont(size: 14, face: .serif)
        XCTAssertFalse(ComposerFontState.needsReapply(applied: serif14, requested: serif14))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: serif14, requested: ComposerFont(size: 15, face: .serif)))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: serif14, requested: ComposerFont(size: 14, face: .sans)))
        XCTAssertTrue(ComposerFontState.needsReapply(applied: nil, requested: serif14))
    }

    func testPlainTypingIsNotAnimated() {
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "hello /world", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "", text: "  \nplain", popupOpen: false))
    }

    func testClearingASlashDraftAnimates() {
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "/review ", text: "", popupOpen: false))
        XCTAssertFalse(ComposerTextChangeMotion.animates(previous: "plain", text: "", popupOpen: false))
    }

    func testSlashLeadAndOpenPopupAnimate() {
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "/rev", popupOpen: false))
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "  /rev", popupOpen: false))
        XCTAssertTrue(ComposerTextChangeMotion.animates(previous: "", text: "see #fi", popupOpen: true))
    }

}

@MainActor
private final class StubFileSource: ComposerFileSource {
    private let answers: [String: [FileSuggestion]]
    private(set) var queries: [String] = []

    init(answers: [String: [FileSuggestion]]) { self.answers = answers }

    func composerFiles(matching query: String) async throws -> [FileSuggestion] {
        queries.append(query)
        return answers[query] ?? []
    }
}
