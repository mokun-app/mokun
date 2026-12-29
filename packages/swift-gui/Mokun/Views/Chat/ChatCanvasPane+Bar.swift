import SwiftUI

// The Canvas header's controls: the `canvas.page` bar of `contracts/ui-actions.json` (`MokunBar.canvasPage`)
// drawn for the pinned page, and the line that says what they came to. `ChatCanvasPane` owns the state they read.
extension ChatCanvasPane {
    /// Export's progress, confirmation or failure (the Design preview's strip).
    var exportStatus: some View {
        DesignStatusStrip(
            error: exporter.error ?? design.shownError,
            onDismissError: {
                exporter.dismissError()
                design.clearError()
            },
            progress: exporter.progressText,
            canCancel: exporter.format != nil,
            onCancel: { exporter.cancel() },
            notice: exporter.notice ?? design.notice,
            onDismissNotice: {
                exporter.dismissNotice()
                design.dismissNotice()
            },
            onReveal: {
                if let url = exporter.notice?.reveal { DesignExportRun.reveal(url) }
            },
            onUndo: { design.stepHistory(.undo) }
        )
        .passing(exporter.notice ?? design.stepNotice) {
            exporter.dismissNotice()
            design.dismissNotice()
        }
    }

    /// The controls of the page on screen as the `canvas.page` bar of `contracts/ui-actions.json` places
    /// them (`MokunBar.canvasPage`): Preview / Source, the buttons that fit (the one element tool, device
    /// and zoom, Export), Open in Design as the primary and "…" with what folded or does not show.
    var headerToolbar: some View {
        HStack(spacing: 2) {
            if let artifact = pinnedArtifact {
                let controls = showsPage && !showingSource && !showingChanges
                let layout = MokunBar.canvasPage.resolve(
                    width: headerWidth, present: [MokunAction.designExport.id])
                if offersSource && !showingChanges { sourceToggle }
                if controls {
                    ProvenanceLink(
                        lineage: artifact.lineage, facts: artifact.lineageFacts, sessionId: sessionId, ref: artifact.ref,
                        openPage: { canvasStore.open(path: $0, sessionId: sessionId) })
                }
                if controls {
                    ForEach(layout.visible, id: \.self) { barButton($0, for: artifact) }
                    if let request = designRequest(for: artifact) {
                        openInDesignButton(request, showsTitle: !layout.compactPrimary)
                    }
                } else if pageKind == .officeFile, !showingChanges, let request = designRequest(for: artifact) {
                    // A PowerPoint file has no page tools: its way into Design is the whole bar.
                    openInDesignButton(request, showsTitle: !layout.compactPrimary)
                }
                moreMenu(for: artifact, folded: controls ? layout.folded : [])
                MokunToolbarSeparator()
            }
            if allowsSplit {
                MokunToolbarButton(
                    systemImage: MokunAction.paneFill.symbol(isOn: isEffectivelyExpanded),
                    help: MokunAction.paneFill.label(isOn: isEffectivelyExpanded)
                ) {
                    canvasStore.toggleExpanded(sessionId: sessionId)
                }
            }
            MokunToolbarButton(systemImage: "xmark", help: "Close canvas") {
                canvasStore.close(sessionId: sessionId)
            }
        }
    }

    var sourceToggle: some View {
        MokunSegmentedControl(
            segments: [
                .init(value: false, systemImage: "eye", help: "Preview"),
                .init(value: true, systemImage: "chevron.left.forwardslash.chevron.right", help: "Source")
            ],
            selection: showingSource
        ) { wantsSource in
            if wantsSource != showingSource { canvasStore.toggleSource(sessionId: sessionId) }
        }
        .padding(.trailing, 6)
    }

    /// One of the bar's buttons by contract id.
    @ViewBuilder
    func barButton(_ id: String, for artifact: InspectorArtifact) -> some View {
        switch id {
        case MokunAction.elementSelect.id:
            elementTool
        case "device":
            DesignDeviceMenu(
                device: canvasStore.device(for: sessionId),
                zoom: canvasStore.zoom(for: sessionId),
                shownZoom: pageHost.shownZoom,
                showsTitle: false,
                onDevice: { canvasStore.setDevice($0, sessionId: sessionId) },
                onZoom: { canvasStore.setZoom($0, sessionId: sessionId) }
            )
        case MokunAction.designExport.id:
            ChatCanvasExportButton(
                page: actionTarget,
                formats: exportFormats(for: artifact),
                lock: actionLock,
                device: canvasStore.device(for: sessionId),
                exporter: exporter
            )
        default:
            EmptyView()
        }
    }

    /// The route into Design for the pinned page, for a kind that has `openInDesign`: a chat page the runtime
    /// flags (`canOpenInDesign`, the rule file cards share), or a page of the code workspace, a mockup included.
    func designRequest(for artifact: InspectorArtifact) -> OpenInDesignRequest? {
        guard designStore != nil, MokunPageKind.has(pageKind, .openInDesign) else { return nil }
        if pageKind == .chatPage || (pageKind == .officeFile && artifact.canOpenInDesign) {
            guard artifact.canOpenInDesign, let sessionId, let ref = artifact.ref else { return nil }
            return OpenInDesignRequest(name: artifact.displayName, source: .chatPage(sessionId: sessionId, ref: ref))
        }
        guard appState.surfaceMode == .code,
              let page = CodeDesignSeed.page(forAbsolutePath: artifact.path, workspaceRoot: apiService.scope?.workspaceRoot)
        else { return nil }
        return OpenInDesignRequest(name: artifact.displayName, source: .workspace(seedPage: page))
    }

    /// The bar's primary: the one dialog every "Open in Design" asks.
    func openInDesignButton(_ request: OpenInDesignRequest, showsTitle: Bool) -> some View {
        Button { designStore?.openInDesignRequest = request } label: {
            HStack(spacing: 6) {
                MokunSymbolImage(name: MokunAction.designOpen.symbol, pointSize: MokunIconSize.control, weight: .semibold)
                if showsTitle { Text(MokunAction.designOpen.label) }
            }
        }
        .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
        .help(MokunAction.designOpen.label)
        .accessibilityLabel(MokunAction.designOpen.label)
        .padding(.leading, 4)
    }

    /// One way to pick an element: Comment where the page keeps comments (its card also adds the
    /// element to the message), else Select, which adds it to the message at once. Until the runtime
    /// named the page's kind the tool waits, disabled, instead of showing one that then changes.
    @ViewBuilder
    var elementTool: some View {
        switch ChatCanvasDesign.elementTool(kind: pageKind, offersComments: design.offersComments) {
        case .waiting:
            MokunToolbarButton(systemImage: MokunAction.elementSelect.symbol, help: MokunAction.elementSelect.label) {}
                .disabled(true)
        case .comment:
            DesignCommentsToggle(
                count: design.comments.pins.openPins.count,
                isActive: design.isCommenting,
                showsTitle: false,
                help: "Comment on an element; this page's comments show beside it"
            ) {
                pickError = nil
                design.toggle(.comment)
            }
            .disabled(design.lock() != nil)
        case .select:
            let isOn = design.isPicking && design.purpose == .ask
            MokunToolbarButton(
                systemImage: MokunAction.elementSelect.symbol(isOn: isOn),
                help: MokunAction.elementSelect.label(isOn: isOn),
                isActive: isOn
            ) {
                pickError = nil
                design.toggle(.ask)
            }
        }
    }

    /// "…": the rows of the buttons the bar folded away, then the contract's overflow in its order —
    /// What changed, Present, Compare with the running app, the page's review group, Reload (and Open in Window, which only this client has).
    func moreMenu(for artifact: InspectorArtifact, folded: [String]) -> some View {
        MokunToolbarMenu(help: "More") {
            if !folded.isEmpty {
                Section { ForEach(folded, id: \.self) { foldedRow($0, for: artifact) } }
            }
            Button {
                showingChanges.toggle()
            } label: {
                Label(showingChanges ? String(localized: "Show the file") : String(localized: "What changed"), systemImage: "clock.arrow.circlepath")
            }
            if showsPage {
                Button {
                    if let pageContext {
                        // A deck starts at the slide on screen.
                        ArtifactWindowManager.presentFullScreen(
                            url: artifact.url, title: artifact.displayName, context: pageContext,
                            slide: pageHost.deckPosition.map { $0.index + 1 }
                        )
                    }
                } label: {
                    Label(MokunAction.designPresent.label, systemImage: MokunAction.designPresent.symbol)
                }
                .help(actionLock ?? "")
                .disabled(actionLock != nil)
            }
            if offersCompare { compareRow(for: artifact) }
            if showsPage && !showingSource && !showingChanges && design.offersComments {
                ChatCanvasDesignItems(design: design, isRunning: state?.generating == true)
            }
            if showsPage && !showingSource && !showingChanges, let request = designRequest(for: artifact) {
                // What the kind cannot do shows the way to where it can; the primary is not repeated.
                ForEach(MokunPageKind.routes(pageKind, except: [MokunAction.designOpen.id]), id: \.self) { id in
                    if let action = MokunAction.named(id) {
                        Button { designStore?.openInDesignRequest = request } label: {
                            Label(action.label, systemImage: action.symbol)
                        }
                    }
                }
            }
            Section {
                Button(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol, action: reload)
                Button("Open in window", systemImage: "arrow.up.forward.app") {
                    ArtifactWindowManager.open(artifact: artifact, context: pageContext)
                }
            }
        }
    }

    /// The row of a button that folded into "…": the same action, as a menu row.
    @ViewBuilder
    func foldedRow(_ id: String, for artifact: InspectorArtifact) -> some View {
        switch id {
        case MokunAction.elementSelect.id:
            switch ChatCanvasDesign.elementTool(kind: pageKind, offersComments: design.offersComments) {
            case .waiting:
                Label(MokunAction.elementSelect.label, systemImage: MokunAction.elementSelect.symbol)
                    .disabled(true)
            case .comment:
                Button {
                    pickError = nil
                    design.toggle(.comment)
                } label: {
                    Label(MokunAction.designComment.label, systemImage: MokunAction.designComment.symbol)
                }
                .disabled(design.lock() != nil)
            case .select:
                let isOn = design.isPicking && design.purpose == .ask
                Button {
                    pickError = nil
                    design.toggle(.ask)
                } label: {
                    Label(MokunAction.elementSelect.label(isOn: isOn), systemImage: MokunAction.elementSelect.symbol(isOn: isOn))
                }
            }
        case "device":
            DesignDeviceRows(
                device: canvasStore.device(for: sessionId),
                zoom: canvasStore.zoom(for: sessionId),
                onDevice: { canvasStore.setDevice($0, sessionId: sessionId) },
                onZoom: { canvasStore.setZoom($0, sessionId: sessionId) }
            )
        case MokunAction.designExport.id:
            if let page = actionTarget {
                let formats = exportFormats(for: artifact) ?? []
                // `foldForm` of the canvas.page bar: Export folds into its formats as plain rows.
                ForEach(formats) { format in
                    Button(format.label, systemImage: format.systemImage) {
                        exporter.export(format, of: page, device: canvasStore.device(for: sessionId), using: apiService)
                    }
                    .disabled(exporter.isExporting || actionLock != nil)
                }
            }
        default:
            EmptyView()
        }
    }
}
