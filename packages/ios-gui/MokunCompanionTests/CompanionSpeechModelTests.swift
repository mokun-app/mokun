import CryptoKit
import SwiftUI
import XCTest
@testable import MokunCompanion

/// The speech model store: the plan a manifest makes, the paths it may write to, and the installer's
/// download / resume / verify / swap against a fake Mac.
final class CompanionSpeechModelTests: XCTestCase {
    // MARK: - Fixtures (invented bytes)

    private static func file(_ name: String, _ body: String) -> (SpeechModelFile, Data) {
        let data = Data(body.utf8)
        return (SpeechModelFile(name: name, size: Int64(data.count), sha256: sha(data)), data)
    }

    private static func sha(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// A Supertonic folder: the seven required files, an extra licence and the dictionary folder nobody reads.
    private static func supertonic(version: String, tweak: [String: String] = [:]) -> (SpeechModelEngineEntry, [String: Data]) {
        var bodies: [String: Data] = [:]
        var files: [SpeechModelFile] = []
        for name in SpeechEngineFiles.required(.supertonic) + ["LICENSE", "dict/words.txt"] {
            let (file, data) = Self.file(name, tweak[name] ?? "body of \(name)")
            files.append(file)
            bodies[name] = data
        }
        return (SpeechModelEngineEntry(id: "supertonic", version: version, files: files), bodies)
    }

    private func tempRoot() throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("speech-tests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    /// The Mac's side of a download: serves `bodies`, honours the range, counts what it was asked for.
    private final class FakeMac: SpeechModelTransport, @unchecked Sendable {
        var manifestEntry: SpeechModelEngineEntry
        var bodies: [String: Data]
        var ignoreRange = false
        /// Held before each file until the test lets it go.
        var hold: (@Sendable () async -> Void)?
        private(set) var requests: [(name: String, offset: Int64)] = []

        init(_ entry: SpeechModelEngineEntry, _ bodies: [String: Data]) {
            manifestEntry = entry
            self.bodies = bodies
        }

        func manifest() async throws -> SpeechModelManifest {
            try JSONDecoder().decode(
                SpeechModelManifest.self, from: JSONEncoder().encode(["engines": [manifestEntry]]))
        }

        func download(
            _ file: SpeechModelFile, of engine: SpeechEngine, into destination: URL, resumingAt offset: Int64,
            progress: @Sendable (Int64) -> Void
        ) async throws {
            requests.append((file.name, offset))
            await hold?()
            let body = bodies[file.name] ?? Data()
            let start = ignoreRange ? 0 : Int(offset)
            var existing = (start > 0) ? ((try? Data(contentsOf: destination)) ?? Data()).prefix(start) : Data().prefix(0)
            existing.append(body.suffix(from: start))
            try Data(existing).write(to: destination)
            progress(Int64(body.count))
        }
    }

    // MARK: - Plan

    func testAFirstInstallDownloadsTheNeededFilesAndSkipsTheDictionary() throws {
        let (entry, _) = Self.supertonic(version: "v1")
        let plan = try SpeechModelPlan.make(
            engine: .supertonic, manifest: SpeechModelManifest(engines: [entry]), installed: nil)
        XCTAssertFalse(plan.files.contains { $0.name.hasPrefix("dict/") })
        XCTAssertEqual(plan.toDownload.count, 8, "seven model files and the licence")
        XCTAssertFalse(plan.isUpToDate)
        XCTAssertEqual(plan.downloadBytes, plan.files.reduce(0) { $0 + $1.size })
    }

    func testAnInstalledEngineOfTheSameVersionNeedsNothingAndAChangedFileNeedsOnlyItself() throws {
        let (v1, _) = Self.supertonic(version: "v1")
        let wanted = v1.files.filter { SpeechEngineFiles.isNeeded($0.name) }
        let installed = SpeechInstalledRecord(version: "v1", files: wanted)
        XCTAssertTrue(try SpeechModelPlan.make(
            engine: .supertonic, manifest: SpeechModelManifest(engines: [v1]), installed: installed).isUpToDate)

        let (v2, _) = Self.supertonic(version: "v2", tweak: ["voice.bin": "a new voice file"])
        let plan = try SpeechModelPlan.make(
            engine: .supertonic, manifest: SpeechModelManifest(engines: [v2]), installed: installed)
        XCTAssertEqual(plan.toDownload.map(\.name), ["voice.bin"])
        XCTAssertEqual(plan.reusable.count, wanted.count - 1)
        XCTAssertFalse(plan.isUpToDate)
    }

    func testAManifestThatCannotSpeakOrReachesOutsideIsRefused() throws {
        let (entry, _) = Self.supertonic(version: "v1")
        let other = SpeechModelManifest(engines: [SpeechModelEngineEntry(id: "kokoro-zh", version: "k", files: [])])
        XCTAssertThrowsError(try SpeechModelPlan.make(engine: .supertonic, manifest: other, installed: nil)) {
            XCTAssertEqual($0 as? SpeechModelPlan.Failure, .engineNotOnComputer)
        }
        let partial = SpeechModelEngineEntry(id: "supertonic", version: "v1", files: Array(entry.files.prefix(3)))
        XCTAssertThrowsError(try SpeechModelPlan.make(
            engine: .supertonic, manifest: SpeechModelManifest(engines: [partial]), installed: nil)) {
            XCTAssertEqual($0 as? SpeechModelPlan.Failure, .incompleteEngine)
        }
        let escaping = SpeechModelEngineEntry(
            id: "supertonic", version: "v1", files: entry.files + [SpeechModelFile(name: "../../escape", size: 1, sha256: "00")])
        XCTAssertThrowsError(try SpeechModelPlan.make(
            engine: .supertonic, manifest: SpeechModelManifest(engines: [escaping]), installed: nil)) {
            XCTAssertEqual($0 as? SpeechModelPlan.Failure, .unsafeFileName("../../escape"))
        }
    }

    func testTheKokoroModelMayBeQuantizedOrNot() {
        let base = Set(SpeechEngineFiles.required(.kokoroChinese))
        XCTAssertFalse(SpeechEngineFiles.isComplete(.kokoroChinese, names: base))
        XCTAssertTrue(SpeechEngineFiles.isComplete(.kokoroChinese, names: base.union(["model.int8.onnx"])))
        XCTAssertTrue(SpeechEngineFiles.isComplete(.kokoroChinese, names: base.union(["model.onnx"])))
    }

    // MARK: - Paths

    func testOnlyPlainRelativeNamesStayInsideTheEngineFolder() {
        let folder = URL(fileURLWithPath: "/tmp/store/supertonic", isDirectory: true)
        XCTAssertEqual(SpeechModelPath.url(of: "dict/user.dict", in: folder)?.path, "/tmp/store/supertonic/dict/user.dict")
        for bad in ["", "/etc/passwd", "../x", "a/../../x", "a//b", "a/./b", "a\\b", "ok\0.bin", "a/"] {
            XCTAssertNil(SpeechModelPath.url(of: bad, in: folder), "\(bad.debugDescription) must not resolve")
        }
    }

    func testRoutePathsEncodeEachComponent() {
        XCTAssertEqual(SpeechModelPath.routePath(engine: .kokoroChinese, name: "dict/a b.txt"), "kokoro-zh/dict/a%20b.txt")
        XCTAssertNil(SpeechModelPath.routePath(engine: .supertonic, name: "../x"))
    }

    // MARK: - Installer

    func testInstallWritesVerifiedFilesAndARecordAndLeavesNoStaging() async throws {
        let root = try tempRoot()
        let (entry, bodies) = Self.supertonic(version: "v1")
        let mac = FakeMac(entry, bodies)
        let installer = SpeechModelInstaller(root: root)
        let plan = try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil)
        try await installer.install(plan, using: mac) { _ in }

        let record = try XCTUnwrap(installer.installed(.supertonic))
        XCTAssertEqual(record.version, "v1")
        let folder = installer.folder(of: .supertonic)
        XCTAssertEqual(try Data(contentsOf: folder.appendingPathComponent("voice.bin")), bodies["voice.bin"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("dict").path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent(".staging/supertonic").path))
    }

    func testADownloadResumesFromThePartialFile() async throws {
        let root = try tempRoot()
        let (entry, bodies) = Self.supertonic(version: "v1")
        let mac = FakeMac(entry, bodies)
        let installer = SpeechModelInstaller(root: root)
        let plan = try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil)

        // A previous attempt left half of one file behind.
        let staging = root.appendingPathComponent(".staging/supertonic", isDirectory: true)
        try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        try "v1".write(to: staging.appendingPathComponent(".version"), atomically: true, encoding: .utf8)
        let half = try XCTUnwrap(bodies["tts.json"]).prefix(5)
        try Data(half).write(to: staging.appendingPathComponent("tts.json.part"))

        try await installer.install(plan, using: mac) { _ in }
        XCTAssertEqual(mac.requests.first { $0.name == "tts.json" }?.offset, 5)
        XCTAssertEqual(try Data(contentsOf: installer.folder(of: .supertonic).appendingPathComponent("tts.json")), bodies["tts.json"])
    }

    func testACorruptDownloadFailsAndKeepsTheInstalledVersion() async throws {
        let root = try tempRoot()
        let installer = SpeechModelInstaller(root: root)
        let (v1, bodies1) = Self.supertonic(version: "v1")
        let mac = FakeMac(v1, bodies1)
        try await installer.install(
            try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil),
            using: mac) { _ in }

        let (v2, _) = Self.supertonic(version: "v2", tweak: ["voice.bin": "the real new voice"])
        var broken = bodies1
        broken["voice.bin"] = Data("corrupted in transit".utf8)
        mac.manifestEntry = v2
        mac.bodies = broken
        let plan = try SpeechModelPlan.make(
            engine: .supertonic, manifest: try await mac.manifest(), installed: installer.installed(.supertonic))
        do {
            try await installer.install(plan, using: mac) { _ in }
            XCTFail("the digest must not match")
        } catch {
            XCTAssertEqual(error as? SpeechModelInstaller.Failure, .digestMismatch("voice.bin"))
        }
        XCTAssertEqual(installer.installed(.supertonic)?.version, "v1")
        XCTAssertEqual(try Data(contentsOf: installer.folder(of: .supertonic).appendingPathComponent("voice.bin")), bodies1["voice.bin"])
    }

    func testAnUpdateFetchesOnlyWhatChangedAndReplacesTheOldVersion() async throws {
        let root = try tempRoot()
        let installer = SpeechModelInstaller(root: root)
        let (v1, bodies1) = Self.supertonic(version: "v1")
        let mac = FakeMac(v1, bodies1)
        try await installer.install(
            try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil),
            using: mac) { _ in }

        let (v2, bodies2) = Self.supertonic(version: "v2", tweak: ["voice.bin": "a new voice file"])
        let second = FakeMac(v2, bodies2)
        let plan = try SpeechModelPlan.make(
            engine: .supertonic, manifest: try await second.manifest(), installed: installer.installed(.supertonic))
        try await installer.install(plan, using: second) { _ in }

        XCTAssertEqual(second.requests.map(\.name), ["voice.bin"])
        XCTAssertEqual(installer.installed(.supertonic)?.version, "v2")
        XCTAssertEqual(try Data(contentsOf: installer.folder(of: .supertonic).appendingPathComponent("voice.bin")), bodies2["voice.bin"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent(".trash").path))
    }

    func testAServerThatIgnoresTheRangeRestartsTheFile() async throws {
        let root = try tempRoot()
        let (entry, bodies) = Self.supertonic(version: "v1")
        let mac = FakeMac(entry, bodies)
        mac.ignoreRange = true
        let staging = root.appendingPathComponent(".staging/supertonic", isDirectory: true)
        try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        try "v1".write(to: staging.appendingPathComponent(".version"), atomically: true, encoding: .utf8)
        try Data("garbage".utf8).write(to: staging.appendingPathComponent("voice.bin.part"))
        let installer = SpeechModelInstaller(root: root)
        let plan = try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil)
        try await installer.install(plan, using: mac) { _ in }
        XCTAssertNotNil(installer.installed(.supertonic))
    }

    func testRemoveDeletesTheEngine() async throws {
        let root = try tempRoot()
        let (entry, bodies) = Self.supertonic(version: "v1")
        let mac = FakeMac(entry, bodies)
        let installer = SpeechModelInstaller(root: root)
        try await installer.install(
            try SpeechModelPlan.make(engine: .supertonic, manifest: try await mac.manifest(), installed: nil),
            using: mac) { _ in }
        XCTAssertGreaterThan(installer.diskBytes(), 0)
        installer.removeAll()
        XCTAssertNil(installer.installed(.supertonic))
        XCTAssertEqual(installer.diskBytes(), 0)
    }

    // MARK: - Store

    @MainActor
    func testTheStoreAsksBeforeABigDownloadAndKeepsNothingWhenDeclined() async throws {
        let root = try tempRoot()
        let big = SpeechModelFile(name: "voice.bin", size: SpeechModelStore.confirmationThreshold, sha256: "00")
        var files = Self.supertonic(version: "v1").0.files.filter { $0.name != "voice.bin" }
        files.append(big)
        let mac = FakeMac(SpeechModelEngineEntry(id: "supertonic", version: "v1", files: files), [:])
        let store = SpeechModelStore(root: root)
        var asked: Int64?
        do {
            _ = try await store.ensureReady(.supertonic, using: mac) { _, bytes in
                asked = bytes
                return false
            }
            XCTFail("declining must stop the download")
        } catch {
            XCTAssertEqual(error as? SpeechModelStore.Failure, .declined)
        }
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(asked), SpeechModelStore.confirmationThreshold)
        XCTAssertTrue(mac.requests.isEmpty)
        XCTAssertNil(store.folder(of: .supertonic))
        XCTAssertNil(store.activity)
    }

    /// The chat's download line is told by the store itself: it leaves when the download is over.
    @MainActor
    func testTheDownloadLineLeavesWithTheDownload() async throws {
        let (entry, bodies) = Self.supertonic(version: "v1")
        let mac = FakeMac(entry, bodies)
        let (gate, open) = AsyncStream<Void>.makeStream()
        mac.hold = { for await _ in gate { return } }
        let speech = CompanionSpeech(models: SpeechModelStore(root: try tempRoot()))
        let host = UIHostingController(
            rootView: SpeechDownloadRow().environmentObject(speech).environmentObject(speech.models))
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 400))
        window.rootViewController = host
        window.isHidden = false
        func height() -> CGFloat { host.sizeThatFits(in: CGSize(width: 390, height: 400)).height }
        func settle(_ done: () -> Bool) async throws {
            for _ in 0..<100 where !done() { try await Task.sleep(for: .milliseconds(20)) }
        }
        let empty = height()
        let download = Task { try await speech.models.ensureReady(.supertonic, using: mac) { _, _ in true } }
        try await settle { height() > empty }
        XCTAssertGreaterThan(height(), empty)
        open.finish()
        _ = try await download.value
        try await settle { height() == empty }
        XCTAssertEqual(height(), empty)
    }
}
