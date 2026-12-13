// Chat/WebViewAutoHeight.swift
// Auto-height mechanism for WKWebView-hosted markdown/diagram previews.
//
// One owner for "the frame tracks the content": an injected reporter posts the
// rendered document height over the `mokunWebViewContentHeight` channel, the
// coordinator clamps it against the host's [min, max] bounds, and the SwiftUI
// frame clamps again at render. Extracted from MarkdownWebPreview.swift (650+
// line refactor trigger). View code must not hand-roll a second channel —
// opt in via `MarkdownWebView(autoHeight:)`.

import AppKit
import SwiftUI
import WebKit

/// JS → native channel: injected and page scripts post the rendered document
/// height; the coordinator clamps it and forwards to the SwiftUI frame.
let webKitAutoHeightChannel = "mokunWebViewContentHeight"

enum WebViewAutoHeight {
    /// Clamping policy — pure, testable. Unseen content pins `minHeight`.
    static func resolvedHeight(
        contentHeight: CGFloat,
        minHeight: CGFloat,
        maxHeight: CGFloat
    ) -> CGFloat {
        guard contentHeight > 0 else { return minHeight }
        return min(max(contentHeight, minHeight), maxHeight)
    }

    /// Generic document-height reporter for pages whose `<body>` is
    /// content-sized (math, HTML previews). Pages with fixed-height bodies
    /// (mermaid) post their own measurement to the same channel.
    @MainActor
    static func installHeightReporting(into configuration: WKWebViewConfiguration) {
        let source = """
        (function () {
          var channel = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers['\(webKitAutoHeightChannel)'];
          if (!channel) return;
          var doc = document.documentElement;
          var body = document.body;
          var last = -1;
          var report = function () {
            var height = Math.max(doc ? doc.scrollHeight : 0, body ? body.scrollHeight : 0);
            if (height > 0 && height !== last) { last = height; channel.postMessage(height); }
          };
          if (window.ResizeObserver) {
            var observer = new ResizeObserver(report);
            if (doc) observer.observe(doc);
            if (body) observer.observe(body);
          }
          window.addEventListener('load', report);
          report();
        })();
        """
        configuration.userContentController.addUserScript(
            WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }
}

extension MarkdownWebView.Coordinator: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == webKitAutoHeightChannel,
              let number = message.body as? NSNumber else { return }
        deliverContentHeight(CGFloat(number.doubleValue))
    }
}
