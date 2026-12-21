import XCTest
@testable import MokunGUIKit

/// `contracts/run-presentation.json`: the notice after a run, the compaction divider, the plan counter,
/// the context meter and the thinking level the composer marks.
final class RunPresentationContractTests: EnglishUITestCase {
    private typealias Json = [String: Any]

    private func table() throws -> Json {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/run-presentation.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
    }

    private func cases(_ key: String) throws -> [Json] {
        let all = try XCTUnwrap(try table()[key] as? [Json], key)
        XCTAssertFalse(all.isEmpty, key)
        return all
    }

    private func name(_ entry: Json) -> String { entry["name"] as? String ?? entry["text"] as? String ?? "" }

    private func int(_ value: Any?) -> Int? { (value as? NSNumber)?.intValue }

    func testNoticeBounds() throws {
        let t = try table()
        XCTAssertEqual(int(t["minTitleWidth"]), GenerationNoticePresentation.minTitleWidth)
        XCTAssertEqual(int(t["maxTitleWidth"]), GenerationNoticePresentation.maxTitleWidth)
        for entry in try cases("displayWidth") {
            XCTAssertEqual(GenerationNoticePresentation.displayWidth(entry["text"] as? String ?? ""), int(entry["width"]), name(entry))
        }
        for entry in try cases("splitTitle") {
            let split = GenerationNoticePresentation.splitTitle(entry["text"] as? String ?? "")
            XCTAssertEqual(split?.title, entry["title"] as? String, name(entry))
            XCTAssertEqual(split?.detail, entry["detail"] as? String, name(entry))
        }
    }

    func testGenerationNotice() throws {
        for entry in try cases("generationNotice") {
            let notice = GenerationNoticePresentation(
                phase: entry["phase"] as? String, notice: entry["notice"] as? String,
                generating: entry["generating"] as? Bool ?? false)
            guard let want = entry["expect"] as? Json else {
                XCTAssertNil(notice, name(entry))
                continue
            }
            let got = try XCTUnwrap(notice, name(entry))
            XCTAssertEqual(got.kind == .failed ? "failed" : "stopped", want["kind"] as? String, name(entry))
            if let key = want["titleKey"] as? String {
                let stock = key == "responseFailed" ? "Response failed" : "Stopped"
                XCTAssertEqual(got.title, stock, name(entry))
            } else {
                XCTAssertEqual(got.title, want["title"] as? String, name(entry))
            }
            XCTAssertEqual(got.detail, want["detail"] as? String, name(entry))
        }
    }

    func testCompactionDivider() throws {
        let icons = ["settled": "rectangle.compress.vertical", "failed": "exclamationmark.circle"]
        for entry in try cases("compaction") {
            let data = try JSONSerialization.data(withJSONObject: entry["checkpoint"] as Any)
            let checkpoint = try JSONDecoder().decode(CompactionCheckpointPresentation.self, from: data)
            let display = compactionDividerDisplay(for: checkpoint)
            let want = entry["expect"] as? Json ?? [:]
            XCTAssertEqual(display.icon, icons[want["icon"] as? String ?? ""], name(entry))
            XCTAssertEqual(display.isRunning, want["isRunning"] as? Bool, name(entry))
            XCTAssertEqual(display.isFailed, want["isFailed"] as? Bool, name(entry))
            XCTAssertEqual(display.isExpandable, want["isExpandable"] as? Bool, name(entry))
            XCTAssertEqual(display.summary, want["summary"] as? String, name(entry))
            let sections = (want["sections"] as? [Json] ?? []).map {
                CompactionDigestSection(
                    heading: $0["heading"] as? String ?? "", items: $0["items"] as? [String] ?? [],
                    code: $0["code"] as? Bool ?? false)
            }
            XCTAssertEqual(display.sections, sections, name(entry))
        }
    }

    func testTodoProgress() throws {
        for entry in try cases("todo") {
            let progress = TodoProgressPresentation(
                statuses: entry["statuses"] as? [String] ?? [], current: entry["current"] as? [Bool])
            let want = entry["expect"] as? Json ?? [:]
            XCTAssertEqual(progress.statuses, want["statuses"] as? [String], name(entry))
            XCTAssertEqual(progress.completedCount, int(want["completedCount"]), name(entry))
            XCTAssertEqual(progress.totalCount, int(want["totalCount"]), name(entry))
            XCTAssertEqual(progress.activeIndex, int(want["activeIndex"]), name(entry))
            XCTAssertEqual(progress.allDone, want["allDone"] as? Bool, name(entry))
            XCTAssertEqual(progress.progressLabel, want["progressLabel"] as? String, name(entry))
        }
    }

    func testContextMeter() throws {
        for entry in try cases("contextUsage") {
            let usage = ContextUsagePresentation(
                usedTokens: int(entry["used"]), limitTokens: int(entry["limit"]),
                windowSource: entry["windowSource"] as? String, usageLevel: entry["usageLevel"] as? String)
            guard let want = entry["expect"] as? Json else {
                XCTAssertNil(usage, name(entry))
                continue
            }
            let got = try XCTUnwrap(usage, name(entry))
            XCTAssertEqual(got.usedTokens, int(want["usedTokens"]), name(entry))
            XCTAssertEqual(got.limitTokens, int(want["limitTokens"]), name(entry))
            XCTAssertEqual(got.windowAssumed, want["windowAssumed"] as? Bool, name(entry))
            XCTAssertEqual("\(got.level)", want["level"] as? String, name(entry))
            XCTAssertEqual(got.fraction, (want["fraction"] as? NSNumber)?.doubleValue ?? -1, accuracy: 1e-9, name(entry))
            XCTAssertEqual(got.percent, int(want["percent"]), name(entry))
            XCTAssertEqual(got.compactLabel, want["compactLabel"] as? String, name(entry))
        }
        for entry in try cases("compactTokens") {
            XCTAssertEqual(
                ContextUsagePresentation.compactTokens(int(entry["tokens"]) ?? -1), entry["label"] as? String,
                "\(entry["tokens"] ?? "")")
        }
    }

    func testThinkingLevel() throws {
        for entry in try cases("thinkingLevel") {
            let c = entry["catalog"] as? Json ?? [:]
            let catalog = ThinkingLevelCatalog(
                controllable: c["controllable"] as? Bool ?? false, levelIds: c["levelIds"] as? [String] ?? [],
                defaultLevelId: c["defaultLevelId"] as? String ?? "")
            XCTAssertEqual(
                ThinkingLevelClamp.clamp(entry["stored"] as? String ?? "", to: catalog), entry["expect"] as? String, name(entry))
        }
    }
}
