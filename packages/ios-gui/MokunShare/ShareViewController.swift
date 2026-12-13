import MokunGUIKit
import Social
import UIKit
import UniformTypeIdentifiers

/// Share-sheet target: hands what another app shares to Mokun Companion by opening a
/// `mokun-companion://share` deep link. Text and a web link travel in the link (`text=`); pictures and
/// files are copied into a batch of the app group's container first and travel as its id (`batch=`),
/// which the app attaches to a new chat (`SharedFileHandover`).
final class ShareViewController: SLComposeServiceViewController {

    private var sharedText: String?
    /// The batch being filled, and the copies still in flight.
    private var batch: (id: String, folder: URL)?
    private var copies: [Task<URL?, Never>] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        placeholder = String(localized: "Add a message for Mokun…")
        loadAttachments()
    }

    override func isContentValid() -> Bool { true }

    override func didSelectPost() {
        let pending = copies
        let message = composedText()
        Task { @MainActor in
            var copied = 0
            for copy in pending where await copy.value != nil { copied += 1 }
            if copied == 0, let folder = batch?.folder { try? FileManager.default.removeItem(at: folder) }
            if let url = Self.deepLink(text: message, batch: copied > 0 ? batch?.id : nil) { openHostApp(url) }
            extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
        }
    }

    override func didSelectCancel() {
        copies.forEach { $0.cancel() }
        if let folder = batch?.folder { try? FileManager.default.removeItem(at: folder) }
        super.didSelectCancel()
    }

    override func configurationItems() -> [Any]! { [] }

    /// The typed message, then a shared link or snippet on its own line.
    private func composedText() -> String {
        let typed = contentText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard let shared = sharedText, !shared.isEmpty else { return typed }
        return typed.isEmpty ? shared : "\(typed)\n\(shared)"
    }

    static func deepLink(text: String, batch: String?) -> URL? {
        guard !text.isEmpty || batch != nil, var comps = URLComponents(string: "mokun-companion://share") else { return nil }
        var items: [URLQueryItem] = []
        if !text.isEmpty { items.append(URLQueryItem(name: "text", value: text)) }
        if let batch { items.append(URLQueryItem(name: SharedFileHandover.batchQueryItem, value: batch)) }
        comps.queryItems = items
        return comps.url
    }

    // MARK: - Attachment extraction

    private func loadAttachments() {
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for provider in providers {
            switch SharedFileHandover.payload(of: provider) {
            case .file(let type):
                guard let folder = batchFolder() else { continue }
                copies.append(Task { @MainActor in await SharedFileHandover.copyFile(from: provider, type: type, into: folder) })
            case .webLink:
                provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { [weak self] obj, _ in
                    guard let url = obj as? URL else { return }
                    // Callbacks land on an arbitrary queue; `sharedText` is read on main. A link wins over text.
                    DispatchQueue.main.async { self?.sharedText = url.absoluteString }
                }
            case .text:
                provider.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { [weak self] obj, _ in
                    guard let text = obj as? String else { return }
                    DispatchQueue.main.async {
                        if self?.sharedText == nil { self?.sharedText = text }
                    }
                }
            case nil:
                continue
            }
        }
    }

    /// The batch of this share, made on its first file; nil when the app group is missing.
    private func batchFolder() -> URL? {
        if let batch { return batch.folder }
        guard let inbox = SharedFileHandover.inbox(),
              let made = try? SharedFileHandover.newBatch(in: inbox) else { return nil }
        batch = made
        return made.folder
    }

    // MARK: - Open the host app

    /// Walk the responder chain to the UIApplication and call its `open(_:options:completionHandler:)`.
    /// The SDK marks that method unavailable to extensions, so it is reached by selector; the one-argument
    /// `openURL:` it replaces always answers false on iOS 18 and later.
    private func openHostApp(_ url: URL) {
        typealias OpenURL = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        var responder: UIResponder? = self
        while let current = responder {
            if current is UIApplication, current.responds(to: selector) {
                let open = unsafeBitCast(current.method(for: selector), to: OpenURL.self)
                open(current, selector, url as NSURL, [:] as NSDictionary, nil)
                return
            }
            responder = current.next
        }
    }
}
