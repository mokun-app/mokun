import CoreGraphics
import Foundation
import ImageIO

/// The browser pane state the frame long poll carries (runtime
/// `BrowserPaneState`). Every optional part decodes leniently: a reshaped
/// field reads as absent instead of dropping the frame.
struct BrowserPaneState: Decodable, Equatable, Sendable {
    struct Viewport: Decodable, Equatable, Sendable {
        let width: Double
        let height: Double
    }

    struct Tab: Decodable, Equatable, Sendable {
        let id: String
        let active: Bool
        let crashed: Bool
        /// A `data:` URL of the tab's icon; absent from older runtimes.
        let favicon: String?

        private enum CodingKeys: String, CodingKey { case id, active, crashed, favicon }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            active = try c.decode(Bool.self, forKey: .active)
            crashed = try c.decode(Bool.self, forKey: .crashed)
            favicon = try? c.decodeIfPresent(String.self, forKey: .favicon)
        }
    }

    struct LoadError: Decodable, Equatable, Sendable {
        let url: String
        let message: String
        /// The dev-server task of this chat behind the address; read-only here.
        let task: DevTask?

        private enum CodingKeys: String, CodingKey { case url, message, task }

        init(url: String, message: String, task: DevTask? = nil) {
            self.url = url
            self.message = message
            self.task = task
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            url = try c.decode(String.self, forKey: .url)
            message = try c.decode(String.self, forKey: .message)
            task = try? c.decodeIfPresent(DevTask.self, forKey: .task)
        }
    }

    /// `loadError.task` of the runtime: command, state and the last output lines.
    struct DevTask: Decodable, Equatable, Sendable {
        let taskId: String
        let command: String
        let running: Bool
        let exitCode: Int?
        let signal: String?
        let log: [String]

        private enum CodingKeys: String, CodingKey { case taskId, command, status, exitCode, signal, log }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            taskId = try c.decode(String.self, forKey: .taskId)
            command = try c.decode(String.self, forKey: .command)
            running = (try? c.decode(String.self, forKey: .status)) == "running"
            exitCode = try? c.decodeIfPresent(Int.self, forKey: .exitCode)
            signal = try? c.decodeIfPresent(String.self, forKey: .signal)
            log = (try? c.decodeIfPresent([String].self, forKey: .log)) ?? []
        }
    }

    struct LastAction: Decodable, Equatable, Sendable {
        let actor: String
        let label: String
    }

    let url: String
    let title: String
    let loading: Bool
    let canGoBack: Bool
    let canGoForward: Bool
    let viewport: Viewport?
    let tabs: [Tab]
    let prompt: Prompt?
    let lastAction: LastAction?
    let agentActing: Bool
    let loadError: LoadError?
    /// The active tab stopped at an untrusted certificate; the warning covers the page.
    let certificate: Certificate?
    /// Rises when the active tab's console or network log changes; nil while it is empty.
    let logRevision: Int?
    /// What the agent is about to do and where; absent once it is stale.
    let agentIntent: AgentIntent?
    /// The user drives the page: the agent's next page call waits.
    let userDriving: Bool

    private enum CodingKeys: String, CodingKey {
        case url, title, loading, canGoBack, canGoForward, viewport, tabs, prompt, lastAction, agentActing, loadError, certificate, logRevision
        case agentIntent, userDriving
    }

    struct Certificate: Decodable, Equatable {
        let host: String
        /// `untrusted`, `hostname`, `expired` or `other`.
        let kind: String
        /// Chromium's error name, e.g. `ERR_CERT_AUTHORITY_INVALID`.
        let code: String
        /// False for a certificate no one may accept (a revoked one).
        let canProceed: Bool

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            host = try c.decode(String.self, forKey: .host)
            kind = (try? c.decode(String.self, forKey: .kind)) ?? "other"
            code = (try? c.decode(String.self, forKey: .code)) ?? ""
            canProceed = (try? c.decode(Bool.self, forKey: .canProceed)) ?? false
        }

        private enum CodingKeys: String, CodingKey { case host, kind, code, canProceed }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        url = (try? c.decode(String.self, forKey: .url)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        loading = (try? c.decode(Bool.self, forKey: .loading)) ?? false
        canGoBack = (try? c.decode(Bool.self, forKey: .canGoBack)) ?? false
        canGoForward = (try? c.decode(Bool.self, forKey: .canGoForward)) ?? false
        viewport = try? c.decodeIfPresent(Viewport.self, forKey: .viewport)
        tabs = (try? c.decodeIfPresent([Tab].self, forKey: .tabs)) ?? []
        prompt = try? c.decodeIfPresent(Prompt.self, forKey: .prompt)
        lastAction = try? c.decodeIfPresent(LastAction.self, forKey: .lastAction)
        agentActing = (try? c.decodeIfPresent(Bool.self, forKey: .agentActing)) ?? false
        loadError = try? c.decodeIfPresent(LoadError.self, forKey: .loadError)
        logRevision = try? c.decodeIfPresent(Int.self, forKey: .logRevision)
        agentIntent = try? c.decodeIfPresent(AgentIntent.self, forKey: .agentIntent)
        userDriving = (try? c.decodeIfPresent(Bool.self, forKey: .userDriving)) ?? false
        certificate = try? c.decodeIfPresent(Certificate.self, forKey: .certificate)
    }

    /// A new tab without a page: the pane shows its start page, as with no page at all.
    var isBlankPage: Bool {
        let address = url.trimmingCharacters(in: .whitespaces)
        return (address.isEmpty || address == "about:blank") && !loading && loadError == nil
    }

    var activeTabCrashed: Bool { tabs.first(where: \.active)?.crashed == true }
    var activeTabId: String? { tabs.first(where: \.active)?.id }
}

extension BrowserPaneState {
    /// `agentIntent` of the runtime: a target in viewport CSS px, published before the action runs.
    struct AgentIntent: Decodable, Equatable, Sendable {
        struct Region: Decodable, Equatable, Sendable {
            let x: Double
            let y: Double
            let width: Double
            let height: Double

            var cgRect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
        }

        struct Step: Decodable, Equatable, Sendable {
            let index: Int
            let total: Int
        }

        enum Verb: String, Sendable { case click, type, hover, drag, scroll, select }

        let seq: Int
        let verb: Verb
        let rect: Region
        let to: Region?
        let step: Step?
        let ageMs: Double
        let tabId: String?

        private enum CodingKeys: String, CodingKey { case seq, verb, rect, to, step, ageMs, tabId }

        /// A reshaped intent reads as absent: the throw drops the intent, never the frame.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            seq = try c.decode(Int.self, forKey: .seq)
            verb = Verb(rawValue: (try? c.decode(String.self, forKey: .verb)) ?? "") ?? .hover
            rect = try c.decode(Region.self, forKey: .rect)
            to = try? c.decodeIfPresent(Region.self, forKey: .to)
            step = try? c.decodeIfPresent(Step.self, forKey: .step)
            ageMs = (try? c.decodeIfPresent(Double.self, forKey: .ageMs)) ?? 0
            tabId = try? c.decodeIfPresent(String.self, forKey: .tabId)
        }
    }

    /// A page prompt (runtime `browser-pane-prompts.ts`).
    struct Prompt: Decodable, Equatable, Sendable, Identifiable {
        enum Kind: Equatable, Sendable {
            case dialog(type: String, message: String, defaultValue: String)
            case select(options: [Option], selected: Int)
            case auth(realm: String)
            /// Passkey and file chooser: only the Mac can answer.
            case macOnly(file: Bool)
        }

        struct Option: Decodable, Equatable, Sendable {
            let label: String
            let disabled: Bool
        }

        let id: String
        let site: String
        let kind: Kind

        private enum CodingKeys: String, CodingKey {
            case id, site, kind, dialog, message, defaultValue, options, selected, realm
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            site = (try? c.decode(String.self, forKey: .site)) ?? ""
            switch try c.decode(String.self, forKey: .kind) {
            case "dialog":
                kind = .dialog(
                    type: (try? c.decode(String.self, forKey: .dialog)) ?? "alert",
                    message: (try? c.decode(String.self, forKey: .message)) ?? "",
                    defaultValue: (try? c.decode(String.self, forKey: .defaultValue)) ?? "")
            case "select":
                kind = .select(
                    options: (try? c.decode([Option].self, forKey: .options)) ?? [],
                    selected: (try? c.decode(Int.self, forKey: .selected)) ?? 0)
            case "auth":
                kind = .auth(realm: (try? c.decode(String.self, forKey: .realm)) ?? "")
            case let other:
                kind = .macOnly(file: other == "file")
            }
        }
    }
}

struct BrowserPaneFrame: Decodable, Equatable, Sendable {
    let seq: Int
    let width: Double
    let height: Double
}

/// One answer of the frame long poll: body = UInt32 big-endian N · N bytes of
/// JSON `{ frame, state }` · image bytes (runtime `browser-pane-frame-route.ts`).
struct BrowserPaneFrameRead: @unchecked Sendable {
    let frame: BrowserPaneFrame?
    let image: CGImage?
    let state: BrowserPaneState?

    private struct Head: Decodable {
        let frame: BrowserPaneFrame?
        let state: BrowserPaneState?
    }

    nonisolated static func decode(body: Data) -> BrowserPaneFrameRead? {
        let bytes = [UInt8](body.prefix(4))
        guard bytes.count == 4 else { return nil }
        let headLength = bytes.reduce(0) { ($0 << 8) | Int($1) }
        let headStart = body.startIndex + 4
        guard body.count >= 4 + headLength,
              let head = try? JSONDecoder().decode(Head.self, from: body[headStart..<headStart + headLength])
        else { return nil }
        var image: CGImage?
        if head.frame != nil {
            let data = Data(body[(headStart + headLength)...])
            if !data.isEmpty, let source = CGImageSourceCreateWithData(data as CFData, nil) {
                let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
                image = CGImageSourceCreateImageAtIndex(source, 0, options)
            }
        }
        return BrowserPaneFrameRead(frame: head.frame, image: image, state: head.state)
    }
}
