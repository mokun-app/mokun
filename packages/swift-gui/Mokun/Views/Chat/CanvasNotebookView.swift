// CanvasNotebookView.swift
// A Jupyter notebook as the runtime reads it (`readNotebookPreview`): cells, printed output, errors, pictures.

import MokunGUIKit
import SwiftUI

enum NotebookBlock: Equatable {
    case markdown(String)
    case output(String)
    case error(String)
    case image(Data)

    /// A block of a kind this app does not know is left out.
    init?(from raw: [String: Any]) {
        if let base64 = raw["base64"] as? String {
            guard let data = Data(base64Encoded: base64) else { return nil }
            self = .image(data)
            return
        }
        guard let text = raw["text"] as? String else { return nil }
        switch raw["kind"] as? String {
        case "markdown": self = .markdown(text)
        case "output": self = .output(text)
        case "error": self = .error(text)
        default: return nil
        }
    }
}

extension MokunAPIService {
    func readNotebookPreview(path: String) async throws -> [NotebookBlock] {
        var params: [String: Any] = ["path": path]
        if let sessionId = displayedSessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "readNotebookPreview", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let blocks = result["blocks"] as? [[String: Any]] else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "This notebook cannot be shown."))
        }
        return blocks.compactMap(NotebookBlock.init)
    }
}

struct CanvasNotebookView: View {
    let path: String
    let revision: Int

    @Environment(MokunAPIService.self) private var api
    @State private var blocks: [NotebookBlock]?
    @State private var failure: String?

    var body: some View {
        Group {
            if let blocks {
                NotebookBlockList(blocks: blocks)
            } else if let failure {
                MokunEmptyState(systemImage: "book.closed", title: "No preview", text: .verbatim(failure))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                CanvasLoadingState(text: String(localized: "Loading"))
            }
        }
        .task(id: "\(path)#\(revision)") {
            let loaded: Result<[NotebookBlock], Error>
            do { loaded = .success(try await api.readNotebookPreview(path: path)) } catch { loaded = .failure(error) }
            guard !Task.isCancelled else { return }
            switch loaded {
            case .success(let read): (blocks, failure) = (read, nil)
            case .failure(APIError.serverError(let message)): (blocks, failure) = (nil, message)
            case .failure(let error): (blocks, failure) = (nil, error.localizedDescription)
            }
        }
    }
}

struct NotebookBlockList: View {
    let blocks: [NotebookBlock]

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(blocks.indices, id: \.self) { row(blocks[$0]) }
            }
            .frame(maxWidth: 760, alignment: .leading)
            .padding(.horizontal, 24)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
    }

    @ViewBuilder
    private func row(_ block: NotebookBlock) -> some View {
        switch block {
        case .markdown(let text):
            MarkdownText(text, cachesParse: false).textSelection(.enabled)
        case .output(let text):
            printed(text, color: MokunTheme.inkSecondary)
        case .error(let text):
            printed(text, color: MokunTheme.danger)
        case .image(let data):
            if let image = NSImage(data: data) {
                Image(nsImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: image.size.width, alignment: .leading)
                    // Plots are drawn for a white page, often with a clear ground.
                    .background(Color.white)
                    .accessibilityLabel("Image")
            }
        }
    }

    private func printed(_ text: String, color: Color) -> some View {
        Text(verbatim: text)
            .font(MokunType.mono(MokunType.monoCaption))
            .foregroundStyle(color)
            .textSelection(.enabled)
            .padding(.leading, 12)
            .overlay(alignment: .leading) { Rectangle().fill(MokunTheme.inkMuted.opacity(MokunOpacity.tint)).frame(width: 2) }
    }
}
