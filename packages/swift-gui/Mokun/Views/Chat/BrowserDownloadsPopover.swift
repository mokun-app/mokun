import AppKit
import SwiftUI

/// The page's downloads: progress, Reveal in Finder, Open (macOS shows its
/// own quarantine check for a file that came from the web), failures with their reason.
struct BrowserDownloadsPopover: View {
    let downloads: [BrowserPaneDownload]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(downloads.reversed()) { download in
                    row(download)
                }
            }
        }
        .frame(width: 320)
        .frame(maxHeight: 320)
        .padding(.vertical, 6)
    }

    private func row(_ download: BrowserPaneDownload) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(download.name)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                status(download)
            }
            Spacer(minLength: 4)
            if download.isRunning {
                MokunSpinner()
            } else if download.isDone, let path = download.path {
                MokunToolbarButton(systemImage: "magnifyingglass", help: "Show in Finder") {
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
                }
                MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open") {
                    NSWorkspace.shared.open(URL(fileURLWithPath: path))
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func status(_ download: BrowserPaneDownload) -> some View {
        if download.isFailed {
            Text(download.error ?? String(localized: "The download failed."))
                .foregroundStyle(MokunTheme.danger)
                .font(MokunType.chrome(MokunType.caption))
                .lineLimit(2)
        } else {
            Text(Self.sizeText(download))
                .foregroundStyle(MokunTheme.inkMuted)
                .font(MokunType.chrome(MokunType.caption))
        }
    }

    nonisolated static func sizeText(_ download: BrowserPaneDownload) -> String {
        let size = download.bytes.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) }
        if download.isRunning { return size.map { String(localized: "Downloading… \($0)") } ?? String(localized: "Downloading…") }
        return size ?? String(localized: "Done")
    }
}
