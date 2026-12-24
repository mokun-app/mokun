// Views/LocalModels/FindModelsSheet.swift
// "Find models": good picks for this Mac or the results of a search on Hugging Face on the left, the
// versions of the selected model with what each takes here on the right.

import SwiftUI

struct FindModelsSheet: View {
    let local: LocalModelsViewModel
    @State var model = FindModelsViewModel()
    let onClose: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    static let size = CGSize(width: 940, height: 640)
    private static let listWidth: CGFloat = 360
    /// Long enough not to ask for every letter.
    private static let typingPause: Duration = .milliseconds(400)

    var body: some View {
        VStack(spacing: 0) {
            header
            MokunDivider()
            if model.shown.isEmpty, !model.isSearching {
                nothing.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                HStack(spacing: 0) {
                    list.frame(width: Self.listWidth)
                    Rectangle().fill(MokunTheme.borderSoft).frame(width: 1).accessibilityHidden(true)
                    FindModelsDetail(model: model, local: local, onDownload: download)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
        .frame(width: Self.size.width, height: Self.size.height)
        .background(MokunTheme.windowBackground)
        .task(id: model.needsSearch) {
            if model.needsSearch > 0 {
                try? await Task.sleep(for: Self.typingPause)
                if Task.isCancelled { return }
            } else if !model.results.isEmpty {
                return
            }
            model.search(apiService)
        }
        .task { if local.library == nil { local.load(apiService) } }
        .task(id: model.results.map(\.maker)) { await local.makers.learn(model.results.map(\.maker), apiService) }
        .onChange(of: apiService.chromeState?.localEngine?.account?.state) { _, state in
            if state == .signedIn { model.lookAgain(apiService) }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in model.lookAgain(apiService) }
        .onDisappear { model.cancelPendingWork() }
    }

    private func download(_ repo: String, _ version: String) {
        Task { if await local.download(repo: repo, version: version, apiService) { onClose() } }
    }

    // MARK: - Header

    private var header: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Find models").mokunText(.modalTitle).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                Spacer()
                Button("Close", action: onClose).buttonStyle(MokunSecondaryButtonStyle(size: .compact)).keyboardShortcut(.cancelAction)
            }
            HStack(spacing: 12) {
                SettingsSearchField(
                    prompt: String(localized: "Search Hugging Face or paste a link"),
                    text: Binding(get: { model.query }, set: { model.query = $0 }),
                    accessibilityLabel: String(localized: "Search Hugging Face"),
                    focusesOnAppear: true
                )
                MokunSegmentedControl(
                    segments: [
                        MokunSegmentedControl<Bool>.Segment(value: true, title: "Fits this Mac", help: "Fits this Mac"),
                        MokunSegmentedControl<Bool>.Segment(value: false, title: "All", help: "All")
                    ],
                    selection: model.onlyFitting,
                    scale: .settings
                ) { model.show(onlyFitting: $0, apiService) }
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 20)
        .padding(.bottom, 16)
    }

    // MARK: - List

    private var list: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(model.isAnswer ? String(localized: "Results") : String(localized: "Good picks for this Mac"))
                        .mokunTier(.group)
                        .accessibilityAddTraits(.isHeader)
                    Spacer()
                    if model.isSearching { MokunSpinner() }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                ForEach(model.shown) { result in
                    FindModelsRow(result: result, makers: local.makers, isSelected: result.repo == model.selectedRepo) {
                        model.select(result.repo, apiService)
                    }
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 10)
        }
    }

    private var nothing: some View {
        VStack(spacing: 8) {
            MokunSymbolImage(name: model.searchError == nil ? "magnifyingglass" : "exclamationmark.triangle", pointSize: MokunIconSize.display, weight: .regular)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text(nothingTitle).font(MokunType.chrome(MokunType.body, weight: .semibold)).foregroundStyle(MokunTheme.ink)
            if model.searchError != nil {
                Button("Try again") { model.search(apiService) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            } else if model.results.isEmpty {
                Text("Try a shorter name, or paste a Hugging Face link.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            } else {
                Button("Show all") { model.show(onlyFitting: false, apiService) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }

    private var nothingTitle: String {
        if let error = model.searchError { return error }
        return model.results.isEmpty ? String(localized: "No models found") : String(localized: "Nothing here fits this Mac")
    }
}

/// "Fits well", "Tight" or "Too large", with its colour.
struct LocalModelFitLabel: View {
    let fit: LocalModelFit

    var body: some View {
        HStack(spacing: 6) {
            MokunStatusDot(kind: fit == .fits ? .done : fit == .tight ? .warning : .failed, tint: tint)
            Text(LocalModelText.fit(fit))
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize()
        }
        .accessibilityElement(children: .combine)
    }

    private var tint: Color {
        switch fit {
        case .fits: MokunTheme.success
        case .tight: MokunTheme.warning
        case .tooLarge: MokunTheme.danger
        }
    }
}
