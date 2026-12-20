import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of the Skills and Connectors pages beside the sidebar that lists them, light + dark. Skipped
/// unless the runner gets `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`. Every name is invented.
@MainActor
final class AppPagesSnapshotTests: XCTestCase {
    private static let windowSize = CGSize(width: 1280, height: 800)

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func renderWindow(_ name: String, prepare: @escaping (MokunAppState) -> Void) async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: .threeProjects, size: Self.windowSize,
                libraryProvider: FilesRenderStub(projectId: "garden"), prepare: prepare
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: .milliseconds(2500))
            world.close()
        }
    }

    func testRenderSkillsPage() async throws {
        try await renderWindow("app-pages-1-skills") { $0.presentAppPage(.skills) }
    }

    func testRenderConnectorsPage() async throws {
        try await renderWindow("app-pages-2-connectors") { $0.presentAppPage(.connectors) }
    }
}
