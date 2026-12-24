import XCTest
@testable import Mokun

final class ProjectScopeRowsTests: XCTestCase {
    private func server(scope: String?, enabled: Bool, projectEnabled: Bool?) throws -> McpServerInfo {
        var payload: [String: Any] = ["name": "files", "transport": "stdio", "enabled": enabled]
        if let scope { payload["scope"] = scope }
        if let projectEnabled { payload["projectEnabled"] = projectEnabled }
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(McpServerInfo.self, from: data)
    }

    func testAppServerSwitchFollowsTheProjectOffList() throws {
        XCTAssertTrue(try server(scope: "global", enabled: true, projectEnabled: nil).projectSwitchOn)
        XCTAssertTrue(try server(scope: "global", enabled: true, projectEnabled: true).projectSwitchOn)
        XCTAssertFalse(try server(scope: "global", enabled: true, projectEnabled: false).projectSwitchOn)
    }

    func testAppServerOffInTheAppIsInactiveAndNotSwitchable() throws {
        let row = try server(scope: "global", enabled: false, projectEnabled: true)
        XCTAssertTrue(row.isOffInApp)
        XCTAssertFalse(row.projectSwitchOn)
        XCTAssertFalse(row.isActive(inProject: true))
    }

    func testProjectServerSwitchIsItsOwnFlag() throws {
        let on = try server(scope: "project", enabled: true, projectEnabled: nil)
        XCTAssertEqual(on.origin, .project)
        XCTAssertFalse(on.isOffInApp)
        XCTAssertTrue(on.projectSwitchOn)
        XCTAssertFalse(try server(scope: "project", enabled: false, projectEnabled: nil).projectSwitchOn)
    }

    func testAProjectServerHeldOffByTheAppReadsAsOffThere() throws {
        let data = try JSONSerialization.data(withJSONObject: [
            "name": "files", "transport": "stdio", "enabled": false, "scope": "project", "offInApp": true
        ] as [String: Any])
        let row = try JSONDecoder().decode(McpServerInfo.self, from: data)

        XCTAssertTrue(row.isOffInApp)
        XCTAssertFalse(row.projectSwitchOn)
        XCTAssertEqual(row.origin, .project)
    }

    func testOptimisticSwitchTouchesTheFieldTheRuntimeWillChange() throws {
        let app = try server(scope: "global", enabled: true, projectEnabled: true).settingProjectSwitch(false)
        XCTAssertTrue(app.enabled)
        XCTAssertEqual(app.projectEnabled, false)
        let own = try server(scope: "project", enabled: true, projectEnabled: nil).settingProjectSwitch(false)
        XCTAssertFalse(own.enabled)
        XCTAssertNil(own.projectEnabled)
    }

    func testReadOnlyProjectServerSwitchesThroughTheOffList() throws {
        let data = try JSONSerialization.data(withJSONObject: [
            "name": "x", "transport": "stdio", "enabled": true, "scope": "project",
            "readOnly": true, "sourcePath": ".cursor/mcp.json", "projectEnabled": false
        ] as [String: Any])
        let row = try JSONDecoder().decode(McpServerInfo.self, from: data)
        XCTAssertEqual(row.origin, .project)
        XCTAssertTrue(row.isReadOnly)
        XCTAssertFalse(row.projectSwitchOn)
        XCTAssertTrue(row.settingProjectSwitch(true).enabled)
        XCTAssertEqual(row.settingProjectSwitch(true).projectEnabled, true)
    }

    func testAppScopeIgnoresTheProjectSwitch() throws {
        let row = try server(scope: "global", enabled: true, projectEnabled: false)
        XCTAssertTrue(row.isActive(inProject: false))
        XCTAssertFalse(row.isActive(inProject: true))
    }

    func testSkillReadsAbsentProjectSwitchAsOn() throws {
        func skill(_ extra: [String: Any]) throws -> SkillState {
            var payload: [String: Any] = ["id": "s", "name": "S", "description": ""]
            payload.merge(extra) { $1 }
            return try JSONDecoder().decode(SkillState.self, from: JSONSerialization.data(withJSONObject: payload))
        }
        XCTAssertTrue(try skill([:]).projectSwitchOn)
        XCTAssertFalse(try skill(["projectEnabled": false, "scope": "project"]).projectSwitchOn)
        XCTAssertEqual(try skill(["scope": "project"]).origin, .project)
        XCTAssertEqual(try skill(["scope": "global"]).origin, .app)
    }
}
