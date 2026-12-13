// Chat/ChatExporter.swift
// Export the current conversation as Markdown or PDF.

import AppKit
import SwiftUI
import UniformTypeIdentifiers
import WebKit

@MainActor
enum ChatExporter {
    static func suggestedTitle(from messages: [StoreMessage]) -> String {
        guard let first = messages.first(where: { $0.isUser })?.text else { return "Mokun Chat" }
        let line = first.split(separator: "\n").first.map(String.init) ?? first
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Mokun Chat" : String(trimmed.prefix(60))
    }

    /// The runtime owns the export format and the whole stored session; when it cannot be
    /// reached the user is told rather than handed a second, partial rendering.
    private static func runtimeExport(
        format: String,
        apiService: MokunAPIService?
    ) async -> MokunAPIService.SessionExportResult? {
        guard let apiService, apiService.isConnected else {
            presentExportError(String(localized: "The runtime is not connected, so the conversation cannot be exported right now."))
            return nil
        }
        do {
            return try await apiService.exportSession(id: apiService.displayedSessionId, format: format)
        } catch {
            presentExportError(String(localized: "The conversation could not be exported: \(error.localizedDescription)"))
            return nil
        }
    }

    static func exportMarkdown(messages: [StoreMessage], apiService: MokunAPIService? = nil) {
        Task { @MainActor in
            guard let exported = await runtimeExport(format: "markdown", apiService: apiService) else { return }
            presentSave(filename: exported.filename, content: exported.content)
        }
    }

    static func exportHTML(messages: [StoreMessage], apiService: MokunAPIService? = nil) {
        Task { @MainActor in
            guard let exported = await runtimeExport(format: "html", apiService: apiService) else { return }
            presentSave(filename: exported.filename, content: exported.content, contentType: .html)
        }
    }

    /// Full-fidelity JSON for analysis — the archive envelope, regenerated server-side from the store.
    static func exportJSON(messages: [StoreMessage], apiService: MokunAPIService? = nil) {
        Task { @MainActor in
            guard let exported = await runtimeExport(format: "json", apiService: apiService) else { return }
            presentSave(filename: exported.filename, content: exported.content, contentType: .json)
        }
    }

    static func exportPDF(messages: [StoreMessage], apiService: MokunAPIService? = nil) {
        Task { @MainActor in
            guard let exported = await runtimeExport(format: "html", apiService: apiService) else { return }
            let title = suggestedTitle(from: messages)
            await presentPDFSave(filename: sanitizeFilename(title) + ".pdf", html: exported.content)
        }
    }

    private static func presentSave(
        filename: String,
        content: String,
        contentType: UTType = .plainText
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        panel.allowedContentTypes = [contentType]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try content.write(to: url, atomically: true, encoding: .utf8)
        } catch {
            presentExportError(String(localized: "Could not save the export: \(error.localizedDescription)"))
        }
    }

    private static func presentPDFSave(filename: String, html: String) async {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = filename
        panel.allowedContentTypes = [.pdf]
        guard panel.runModal() == .OK, let url = panel.url else { return }
        guard let data = await PDFRenderer.render(html: html) else {
            presentExportError(String(localized: "PDF rendering failed — the export was not saved."))
            return
        }
        do {
            try data.write(to: url)
        } catch {
            presentExportError(String(localized: "Could not save the PDF export: \(error.localizedDescription)"))
        }
    }

    private static func presentExportError(_ message: String) {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = String(localized: "Export failed")
        alert.informativeText = message
        alert.runModal()
    }

    private static func sanitizeFilename(_ name: String) -> String {
        name.replacingOccurrences(of: "[/\\\\:?%*|\"<>]", with: "-", options: .regularExpression)
    }
}

/// Off-screen WKWebView that renders HTML to PDF. Every render owns its own
/// web view and resolves exactly once — load success, load failure, web-content
/// crash or deadline — so concurrent exports never share a completion slot.
@MainActor
final class PDFRenderer: NSObject, WKNavigationDelegate {
    private static let deadline: Duration = .seconds(45)

    private var webView: WKWebView?
    private var continuation: CheckedContinuation<Data?, Never>?
    private var deadlineTask: Task<Void, Never>?

    static func render(html: String) async -> Data? {
        let job = PDFRenderer()
        return await job.start(html: html)
    }

    private func start(html: String) async -> Data? {
        await withCheckedContinuation { continuation in
            self.continuation = continuation
            let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 700, height: 900))
            view.navigationDelegate = self
            self.webView = view
            deadlineTask = Task { [weak self] in
                try? await Task.sleep(for: Self.deadline)
                self?.finish(nil)
            }
            view.loadHTMLString(html, baseURL: nil)
        }
    }

    private func finish(_ data: Data?) {
        deadlineTask?.cancel()
        deadlineTask = nil
        webView?.navigationDelegate = nil
        webView?.stopLoading()
        webView = nil
        continuation?.resume(returning: data)
        continuation = nil
    }

    nonisolated func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in
            // Small delay lets layout settle before pagination.
            try? await Task.sleep(nanoseconds: 200_000_000)
            guard self.webView === webView else { return }
            webView.createPDF(configuration: WKPDFConfiguration()) { result in
                Task { @MainActor in self.finish(try? result.get()) }
            }
        }
    }

    nonisolated func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        Task { @MainActor in self.finish(nil) }
    }

    nonisolated func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        Task { @MainActor in self.finish(nil) }
    }

    nonisolated func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Task { @MainActor in self.finish(nil) }
    }
}
