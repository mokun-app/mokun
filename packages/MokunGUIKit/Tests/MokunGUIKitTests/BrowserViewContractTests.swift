import CoreGraphics
import XCTest
@testable import MokunGUIKit

/// The client half of `contracts/browser-view.json`, which the Android Companion's kit reads as well.
final class BrowserViewContractTests: XCTestCase {
    private typealias Row = [String: Any]

    private func load() throws -> Row {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/browser-view.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Row)
    }

    private func rows(_ table: Row, _ key: String) -> [Row] { table[key] as? [Row] ?? [] }
    private func numbers(_ value: Any?) -> [Double] { (value as? [NSNumber])?.map(\.doubleValue) ?? [] }
    private func size(_ value: Any?) -> CGSize { let n = numbers(value); return CGSize(width: n[0], height: n[1]) }
    private func rect(_ value: Any?) -> CGRect { let n = numbers(value); return CGRect(x: n[0], y: n[1], width: n[2], height: n[3]) }
    private func name(_ row: Row) -> String { row["name"] as? String ?? "" }

    private func input(_ row: Row) throws -> BrowserPageInput {
        func num(_ key: String) -> Double { (row[key] as? NSNumber)?.doubleValue ?? 0 }
        switch row["kind"] as? String {
        case "click": return .click(x: num("x"), y: num("y"), button: row["button"] as? String ?? "")
        case "wheel": return .wheel(x: num("x"), y: num("y"), deltaX: num("deltaX"), deltaY: num("deltaY"))
        case "key": return .key(row["key"] as? String ?? "")
        case "text": return .text(row["text"] as? String ?? "")
        default: throw XCTSkip("unknown input kind")
        }
    }

    func testConstantsMatchTheTable() throws {
        let table = try load()
        XCTAssertEqual(BrowserViewportMapping.tapSlop, CGFloat(try XCTUnwrap(table["tapSlop"] as? Double)))
        XCTAssertEqual(BrowserViewportMapping.longPressDelay, try XCTUnwrap(table["longPressDelaySeconds"] as? Double))
        XCTAssertEqual(BrowserViewportMapping.minViewportSide, CGFloat(try XCTUnwrap(table["minViewportSide"] as? Double)))
        XCTAssertEqual(BrowserViewportMapping.maxDeviceScale, CGFloat(try XCTUnwrap(table["maxDeviceScale"] as? Double)))
        let pacing = try XCTUnwrap(table["pacing"] as? Row)
        XCTAssertEqual(BrowserFramePacing.backgroundPause, .milliseconds(try XCTUnwrap(pacing["backgroundPauseMs"] as? Int)))
        XCTAssertEqual(BrowserFramePacing.failurePause, .milliseconds(try XCTUnwrap(pacing["failurePauseMs"] as? Int)))
        XCTAssertEqual(BrowserFramePacing.maxFailurePause, .milliseconds(try XCTUnwrap(pacing["maxFailurePauseMs"] as? Int)))
    }

    func testFramePacing() throws {
        let pacing = try XCTUnwrap(try load()["pacing"] as? Row)
        for row in rows(pacing, "cases") {
            let got = BrowserFramePacing.pause(
                afterRead: row["answered"] as? Bool ?? false, appActive: row["appActive"] as? Bool ?? false,
                failures: row["failures"] as? Int ?? 0)
            let want = (row["expectMs"] as? Int).map { Duration.milliseconds($0) }
            XCTAssertEqual(got, want, name(row))
        }
    }

    func testMapping() throws {
        let table = try load()
        for row in rows(table, "imageRect") {
            XCTAssertEqual(
                BrowserViewportMapping.imageRect(container: size(row["container"]), imageSize: size(row["image"])),
                rect(row["expect"]), name(row))
        }
        for row in rows(table, "viewportPoint") {
            let local = numbers(row["local"])
            let got = BrowserViewportMapping.viewportPoint(
                local: CGPoint(x: local[0], y: local[1]), imageRect: rect(row["rect"]), viewport: size(row["viewport"]))
            if let want = row["expect"] as? [NSNumber] {
                XCTAssertEqual(got, CGPoint(x: want[0].doubleValue, y: want[1].doubleValue), name(row))
            } else {
                XCTAssertNil(got, name(row))
            }
        }
        for row in rows(table, "wheelDelta") {
            let got = BrowserViewportMapping.wheelDelta(
                travel: size(row["travel"]), imageRect: rect(row["rect"]), viewport: size(row["viewport"]))
            let want = numbers(row["expect"])
            XCTAssertEqual(got.width, want[0], accuracy: 1e-9, name(row))
            XCTAssertEqual(got.height, want[1], accuracy: 1e-9, name(row))
        }
        for row in rows(table, "classify") {
            let got = BrowserViewportMapping.classify(
                travel: CGFloat((row["travel"] as? NSNumber)?.doubleValue ?? 0),
                duration: (row["durationSeconds"] as? NSNumber)?.doubleValue ?? 0)
            XCTAssertEqual("\(got)", row["expect"] as? String, name(row))
        }
        for row in rows(table, "resizeTarget") {
            let got = BrowserViewportMapping.resizeTarget(for: size(row["size"]))
            if let want = row["expect"] as? [Int] {
                XCTAssertEqual([got?.width, got?.height], want, "\(row["size"] ?? "")")
            } else {
                XCTAssertNil(got, "\(row["size"] ?? "")")
            }
        }
        for row in rows(table, "deviceScale") {
            let scale = CGFloat((row["screenScale"] as? NSNumber)?.doubleValue ?? 0)
            XCTAssertEqual(BrowserViewportMapping.deviceScaleFactor(screenScale: scale), (row["expect"] as? NSNumber)?.doubleValue)
        }
    }

    func testQueueAndEditing() throws {
        let table = try load()
        for row in rows(table, "queue") {
            var queue = BrowserPageInputQueue()
            for item in rows(row, "inputs") { queue.enqueue(try input(item)) }
            XCTAssertEqual(queue.pending, try rows(row, "expect").map(input), name(row))
        }
        for row in rows(table, "editing") {
            let old = row["old"] as? String ?? ""
            let new = row["new"] as? String ?? ""
            XCTAssertEqual(BrowserPageInput.inputs(editing: old, to: new), try rows(row, "expect").map(input), "\(old) > \(new)")
        }
    }
}
