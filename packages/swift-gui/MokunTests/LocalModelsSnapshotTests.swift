import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in snapshots of Mokun's own engine (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`): the offer card, the
/// reasons, "Find models" and the page in Settings › Providers.
@MainActor
final class LocalModelsSnapshotTests: XCTestCase {
    private typealias Fixtures = LocalModelFixtures

    private func render(_ name: String, size: CGSize, @ViewBuilder content: () -> some View) async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let view = content()
        for scheme in [ColorScheme.light, .dark] {
            let host = NSHostingView(rootView: view
                .environment(MokunAPIService.shared)
                .environment(MokunAppState())
                .environment(\.colorScheme, scheme)
                .frame(width: size.width, height: size.height)
                .background(MokunTheme.windowBackground))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: size)
            let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            window.orderFrontRegardless()
            window.makeFirstResponder(nil)
            try await Task.sleep(for: .milliseconds(700))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:]))
                .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    /// The runtime's answers for one situation; the views read them from the shared service.
    private func local(_ status: LocalEngineStatus, _ library: LocalLibrary) async throws -> LocalModelsViewModel {
        var state = try PreviewFixtures.decodeAgentState()
        state.localEngine = status
        MokunAPIService.shared.currentState = state
        let fake = LocalModelsFake()
        fake.library = library
        let model = LocalModelsViewModel()
        model.load(fake)
        await model.waitUntilIdle()
        return model
    }

    /// An invented mark, as the runtime sends it.
    private static let logo: String = {
        let image = NSImage(size: NSSize(width: 200, height: 200), flipped: false) { rect in
            NSColor.systemTeal.setFill()
            rect.fill()
            NSColor.white.setFill()
            NSBezierPath(ovalIn: rect.insetBy(dx: 50, dy: 50)).fill()
            return true
        }
        let png = image.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:))?.representation(using: .png, properties: [:]) ?? Data()
        return "data:image/png;base64,\(png.base64EncodedString())"
    }()

    override func tearDown() async throws {
        MokunAPIService.shared.currentState = nil
        MokunAPIService.shared.cachedSettings = nil
    }

    func testOfferCards() async throws {
        let suggested = try Fixtures.status(suggestions: Fixtures.ready)
        let failed = #","failure":"disk-full","missingBytes":31000000000"#
        let cases: [(String, LocalEngineStatus, LocalLibrary)] = [
            ("suggested", suggested, try Fixtures.library()),
            ("disk-full", suggested, try Fixtures.library(freeBytes: 21_000_000_000)),
            ("looking", try Fixtures.status(suggestions: #"{"phase":"looking"}"#), try Fixtures.library()),
            ("unreachable", try Fixtures.status(suggestions: #"{"phase":"failed"}"#), try Fixtures.library()),
            ("none", try Fixtures.status(suggestions: #"{"phase":"ready"}"#), try Fixtures.library(totalMiB: 8_192)),
            ("downloading", try Fixtures.status(downloads: [Fixtures.download(extra: #","secondsLeft":1130"#)]), try Fixtures.library()),
            ("failed", try Fixtures.status(downloads: [Fixtures.download("failed", extra: failed)]), try Fixtures.library()),
            ("installed", try Fixtures.status(), try Fixtures.library(models: [Fixtures.model("acme/Heron:Q6_K", name: "Heron 35B")]))
        ]
        for (name, status, library) in cases {
            let model = try await local(status, library)
            for place in [LocalModelOfferCard.Place.onboarding, .settings] {
                try await render("offer-\(name)-\(place)", size: CGSize(width: place == .onboarding ? 760 : 560, height: place == .onboarding ? 250 : 200)) {
                    LocalModelOfferView(local: model, providers: ProvidersViewModel(), place: place).padding(20)
                }
            }
        }
    }

    func testReasons() async throws {
        let library = try Fixtures.library()
        let best: LocalSuggestion = try Fixtures.decode(Fixtures.best)
        try await render("reasons", size: CGSize(width: 420, height: 400)) {
            LocalModelReasons(suggestion: best, isSmaller: false, computer: library.computer)
        }
    }

    func testFindModels() async throws {
        let model = try await local(try Fixtures.status(), try Fixtures.library())
        let fake = LocalModelsFake()
        fake.results = [
            try Fixtures.result("acme/Heron", name: "Heron 35B", fit: "fits", images: true, packers: ["acme", "birds"], about: "Open mixture-of-experts model that reads text and images, made for coding agents and long documents."),
            try Fixtures.result("acme/Wren", name: "Wren 9B", fit: "fits", about: "Small model for everyday chat"),
            try Fixtures.result("acme/Plover", name: "Plover 24B Instruct", fit: "fits", gated: true), try Fixtures.result("acme/Whale", name: "Whale 400B", fit: "tooLarge")
        ]
        let versions = [("Q4_K_M", 4, 30, true, "fits"), ("Q5_K_S", 5, 36, false, "fits"), ("Q5_K_M", 5, 38, true, "fits"), ("Q6_K", 6, 45, true, "fits"), ("Q8_0", 8, 61, true, "tooLarge")]
            .map { Fixtures.version($0.0, bits: $0.1, bytes: $0.2 * 1_000_000_000, main: $0.3, fit: $0.4) }
        fake.quick = try Fixtures.repository("acme/Heron", versions: versions, recommended: "Q6_K")
        fake.measured = fake.quick
        let find = FindModelsViewModel()
        find.onlyFitting = false
        find.search(fake)
        await find.waitUntilIdle()
        fake.makers = [HubMaker(id: "heron-labs", name: "Heron Labs", logo: Self.logo)]
        await model.makers.learn(["heron-labs"], fake)
        try await render("find", size: FindModelsSheet.size) { FindModelsSheet(local: model, model: find) {} }
        find.showsAllVersions = true
        find.choose("Q8_0")
        try await render("find-too-large", size: FindModelsSheet.size) { FindModelsSheet(local: model, model: find) {} }
        fake.results = [try Fixtures.result("acme/Whale", name: "Whale 400B", fit: "tooLarge")]
        find.search(fake)
        await find.waitUntilIdle()
        find.show(onlyFitting: true, fake)
        try await render("find-nothing", size: FindModelsSheet.size) { FindModelsSheet(local: model, model: find) {} }
    }

    func testAgreement() async throws {
        let fake = LocalModelsFake()
        fake.results = [try Fixtures.result("acme/Plover", name: "Plover 24B Instruct", fit: "fits", gated: true)]
        fake.quick = try Fixtures.repository("acme/Plover", versions: [], gated: true)
        let accounts = [
            ("signed-out", #"{"state":"signed-out"}"#), ("signing-in", #"{"state":"signing-in"}"#),
            ("signed-in", #"{"state":"signed-in","name":"alice"}"#), ("declined", #"{"state":"signed-out","failure":"declined"}"#)
        ]
        for (name, account) in accounts {
            let model = try await local(try Fixtures.status(extra: #","account":\#(account)"#), try Fixtures.library())
            let find = FindModelsViewModel()
            find.search(fake)
            await find.waitUntilIdle()
            try await render("agreement-\(name)", size: FindModelsSheet.size) { FindModelsSheet(local: model, model: find) {} }
            try await render("account-\(name)", size: CGSize(width: 600, height: 620)) { LocalEngineDetailView(vm: ProvidersViewModel(), local: model, page: .folders) }
        }
    }

    func testCustomize() async throws {
        let local = try await local(try Fixtures.status(), try Fixtures.library())
        let versions = [("Q4_K_M", 4, 30, "fits"), ("Q6_K", 6, 45, "fits"), ("Q8_0", 8, 54, "tight")]
            .map { Fixtures.version($0.0, bits: $0.1, bytes: $0.2 * 1_000_000_000, fit: $0.3) }
        let cases: [(String, LocalModelSetup, LocalModelChoices?, Bool)] = [
            ("automatic", try Fixtures.setup(), nil, false),
            ("too-much", try Fixtures.setup(conversationMiB: 14_336, tableMiB: 20_900), LocalModelChoices(contextTokens: 262_144, tableOnDisk: false), false),
            ("expert", try Fixtures.setup(refused: "--port"), LocalModelChoices(startOptions: "--port 9000"), true)
        ]
        for (name, setup, choices, showsExpert) in cases {
            let fake = LocalModelsFake()
            fake.setup = setup
            fake.measured = try Fixtures.repository("acme/Heron", versions: versions)
            let model = LocalModelSetupViewModel(id: setup.id)
            model.open(fake)
            await model.waitUntilIdle()
            if let choices { model.choices = choices }
            try await render("customize-\(name)", size: CGSize(width: 600, height: showsExpert ? 980 : 640)) {
                LocalModelSetupPage(id: setup.id, vm: ProvidersViewModel(), local: local, model: model, showsExpert: showsExpert) { _ in }
            }
        }
    }

    func testProviderPage() async throws {
        let size = CGSize(width: 600, height: 960)
        let apps = #"[{"source":"lmstudio","models":4}]"#
        let models = [
            Fixtures.model("acme/Heron:Q6_K", name: "Heron 35B"),
            Fixtures.model("acme/Wren:Q4_K", name: "Wren 9B", bits: 4, bytes: 6_200_000_000),
            Fixtures.model("other/Whale:Q8_K", name: "Whale 120B", source: "lmstudio", fit: "tooLarge", bits: 8, bytes: 118_000_000_000)
        ]
        let folders = [
            Fixtures.folder(downloads: false, models: 2), Fixtures.folder("/Volumes/Archive/Models", standard: false, freeBytes: 1_400_000_000_000, models: 11),
            Fixtures.folder("/Volumes/Travel/gguf", standard: false, downloads: false, connected: false)
        ]
        let status = try Fixtures.status(phase: "ready", downloads: [Fixtures.download(extra: #","secondsLeft":1130"#)], extra: #","model":"acme/Heron:Q6_K","usedMiB":38912"#)
        let full = try await local(status, try Fixtures.library(models: models, otherApps: apps, folders: folders, faster: Fixtures.faster, savedBytes: 1_900_000_000))
        try await render("provider-models", size: size) { LocalEngineDetailView(vm: ProvidersViewModel(), local: full) }
        try await render("provider-folders", size: size) { LocalEngineDetailView(vm: ProvidersViewModel(), local: full, page: .folders) }
        let empty = try await local(try Fixtures.status(suggestions: Fixtures.ready), try Fixtures.library(otherApps: apps))
        try await render("provider-empty", size: size) { LocalEngineDetailView(vm: ProvidersViewModel(), local: empty) }
    }
}
