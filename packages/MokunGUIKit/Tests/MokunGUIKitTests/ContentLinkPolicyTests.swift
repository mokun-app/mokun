import WebKit
import XCTest
@testable import MokunGUIKit

/// Which links and images content may open or load, run over `contracts/content-link-policy.json`, the
/// table the Android client's tests read too (ChatFileLink's cases run in the iPhone tests).
final class ContentLinkPolicyTests: XCTestCase {
    private struct Contract: Decodable {
        struct External: Decodable {
            let name: String
            let url: String?
            let navType: String
            let trusted: Bool
            let expected: String?
        }
        struct ClickStep: Decodable {
            let op: String
            let href: String?
            let url: String?
            let at: Double?
            let expect: Expect?
        }
        enum Expect: Decodable, Equatable {
            case flag(Bool)
            case count(Int)
            init(from decoder: Decoder) throws {
                let c = try decoder.singleValueContainer()
                if let b = try? c.decode(Bool.self) { self = .flag(b) } else { self = .count(try c.decode(Int.self)) }
            }
        }
        struct Script: Decodable { let name: String; let steps: [ClickStep] }
        struct Clicks: Decodable { let lifetime: Double; let capacity: Int; let scripts: [Script] }
        struct Activation: Decodable { let lifetime: Double; let scripts: [Script] }
        struct PageOpen: Decodable { let name: String; let url: String; let activated: Bool; let expected: String }
        struct Embedded: Decodable {
            let name: String
            let document: String?
            let url: String?
            let navType: String
            let trusted: Bool
            let isMainFrame: Bool
            let expected: String
        }
        struct Remote: Decodable {
            let name: String
            let raw: String
            let isRemote: Bool
            let autoModel: Bool
            let autoPerson: Bool
            let hostLabel: String
        }
        struct Mcp: Decodable { let name: String; let url: String; let activated: Bool; let expected: String }
        struct Route: Decodable { let name: String; let url: String; let externalSchemes: [String]; let expected: String }
        let externalTarget: [External]
        let clicks: Clicks
        let activation: Activation
        let pageOpen: [PageOpen]
        let embeddedNavigation: [Embedded]
        let remoteImage: [Remote]
        let openRoute: [Route]
        let mcpOpenLink: [Mcp]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/content-link-policy.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private func navigationType(_ name: String) throws -> WKNavigationType {
        switch name {
        case "linkActivated": return .linkActivated
        case "formSubmitted": return .formSubmitted
        case "formResubmitted": return .formResubmitted
        case "backForward": return .backForward
        case "reload": return .reload
        case "other": return .other
        default: throw XCTSkip("unknown navigation type \(name)")
        }
    }

    func testEveryExternalTargetOfTheContract() throws {
        for item in try loadContract().externalTarget {
            let url = item.url.flatMap { URL(string: $0) }
            let target = ArtifactLinkRule.externalTarget(url, navigationType: try navigationType(item.navType), trusted: item.trusted)
            XCTAssertEqual(target?.absoluteString, item.expected, item.name)
        }
    }

    func testEveryClickScriptOfTheContract() throws {
        let clicks = try loadContract().clicks
        XCTAssertEqual(ArtifactLinkClicks.lifetime, clicks.lifetime)
        for script in clicks.scripts {
            var state = ArtifactLinkClicks()
            for (index, step) in script.steps.enumerated() {
                let label = "\(script.name), step \(index + 1)"
                switch step.op {
                case "record": state.record(try XCTUnwrap(step.href), at: try XCTUnwrap(step.at))
                case "consume":
                    let url = try XCTUnwrap(URL(string: try XCTUnwrap(step.url)), label)
                    XCTAssertEqual(.flag(state.consume(url, at: try XCTUnwrap(step.at))), step.expect, label)
                case "count": XCTAssertEqual(.count(state.count), step.expect, label)
                default: XCTFail("unknown op \(step.op)")
                }
            }
        }
        var burst = ArtifactLinkClicks()
        for index in 0..<(clicks.capacity + 6) { burst.record("https://example.com/\(index)", at: 1) }
        XCTAssertEqual(burst.count, clicks.capacity)
    }

    func testEveryActivationScriptOfTheContract() throws {
        let activation = try loadContract().activation
        XCTAssertEqual(ArtifactUserActivation.lifetime, activation.lifetime)
        for script in activation.scripts {
            var state = ArtifactUserActivation()
            for (index, step) in script.steps.enumerated() {
                let label = "\(script.name), step \(index + 1)"
                switch step.op {
                case "record": state.record(at: try XCTUnwrap(step.at))
                case "consume": XCTAssertEqual(.flag(state.consume(at: try XCTUnwrap(step.at))), step.expect, label)
                default: XCTFail("unknown op \(step.op)")
                }
            }
        }
    }

    func testEveryPageOpenOfTheContract() throws {
        for item in try loadContract().pageOpen {
            let url = try XCTUnwrap(URL(string: item.url))
            let want: ArtifactPageOpen = item.expected == "open" ? .open(url) : .confirm(url)
            XCTAssertEqual(ArtifactLinkRule.pageRequestedOpen(url, activated: item.activated), want, item.name)
        }
    }

    func testEveryEmbeddedNavigationOfTheContract() throws {
        for item in try loadContract().embeddedNavigation {
            let url = item.url.flatMap { URL(string: $0) }
            let document = item.document.flatMap { URL(string: $0) }
            let got = ArtifactEmbeddedNavigation.decide(
                url: url, navigationType: try navigationType(item.navType), document: document,
                trusted: item.trusted, isMainFrame: item.isMainFrame)
            let want: ArtifactEmbeddedNavigation.Decision
            switch item.expected {
            case "allow": want = .allow
            case "cancel": want = .cancel
            case "openExternally": want = .openExternally(try XCTUnwrap(url, item.name))
            case "loadAuthorized": want = .loadAuthorized(try XCTUnwrap(url, item.name))
            default: return XCTFail("unknown decision \(item.expected)")
            }
            XCTAssertEqual(got, want, item.name)
        }
    }

    func testEveryRemoteImageOfTheContract() throws {
        for item in try loadContract().remoteImage {
            XCTAssertEqual(RemoteImagePolicy.isRemote(item.raw), item.isRemote, item.name)
            XCTAssertEqual(RemoteImagePolicy.autoLoad(item.raw, origin: .modelText), item.autoModel, item.name)
            XCTAssertEqual(RemoteImagePolicy.autoLoad(item.raw, origin: .person), item.autoPerson, item.name)
            XCTAssertEqual(RemoteImagePolicy.hostLabel(item.raw), item.hostLabel, item.name)
        }
    }

    func testEveryOpenRouteOfTheContract() throws {
        for item in try loadContract().openRoute {
            let url = try XCTUnwrap(URL(string: item.url), item.name)
            XCTAssertEqual("\(AppOpenURLRoute.decide(url, externalSchemes: Set(item.externalSchemes)))", item.expected, item.name)
        }
    }

    func testEveryMcpOpenLinkEdgeOfTheContract() throws {
        for item in try loadContract().mcpOpenLink {
            let got: String
            switch McpAppOpenLink.decide(item.url, activated: item.activated) {
            case .refuse: got = "refuse"
            case .open: got = "open"
            case .confirm: got = "confirm"
            }
            XCTAssertEqual(got, item.expected, item.name)
        }
    }
}
