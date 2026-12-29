import Foundation

/// One wording and one icon per user action, the same in every client
/// (`contracts/ui-actions.json`; Tauri mirrors it in `src/ui/actions/`). A
/// call site takes its label and symbol from here instead of spelling them.
struct MokunAction: Sendable {
    /// The pressed state of a toggle.
    struct Pressed: Sendable {
        let label: LocalizedStringResource
        let symbol: String
    }

    let id: String
    let label: LocalizedStringResource
    let symbol: String
    var on: Pressed?

    func label(isOn: Bool) -> LocalizedStringResource {
        isOn ? (on?.label ?? label) : label
    }

    func symbol(isOn: Bool) -> String {
        isOn ? (on?.symbol ?? symbol) : symbol
    }

    /// The label as plain text, for APIs that take a `String`.
    func text(isOn: Bool = false) -> String {
        String(localized: label(isOn: isOn))
    }

    static let paneFill = MokunAction(
        id: "pane.fill", label: "Fill the window", symbol: "arrow.up.left.and.arrow.down.right",
        on: Pressed(label: "Show the chat", symbol: "arrow.down.right.and.arrow.up.left"))
    static let elementSelect = MokunAction(
        id: "element.select", label: "Select an element", symbol: "cursorarrow.rays",
        on: Pressed(label: "Stop selecting", symbol: "cursorarrow.rays"))
    static let designBack = MokunAction(id: "design.back", label: "Back to all designs", symbol: "chevron.left")
    static let designModeEdit = MokunAction(id: "design.mode.edit", label: "Edit page", symbol: "pencil")
    static let designModeComment = MokunAction(id: "design.mode.comment", label: "Comment", symbol: "text.bubble")
    static let designModeOperate = MokunAction(id: "design.mode.operate", label: "Try it", symbol: "play")
    static let designPanel = MokunAction(
        id: "design.panel", label: "Show page panel", symbol: "sidebar.right",
        on: Pressed(label: "Hide page panel", symbol: "sidebar.right"))
    static let designComment = MokunAction(
        id: "design.comment", label: "Comments", symbol: "bubble.left.and.bubble.right")
    static let designControls = MokunAction(id: "design.controls", label: "Controls", symbol: "slider.horizontal.3")
    static let designApplyEdit = MokunAction(id: "design.applyEdit", label: "Apply", symbol: "checkmark")
    static let designSendAgain = MokunAction(id: "design.sendAgain", label: "Send this comment again", symbol: "paperplane")
    static let designPresent = MokunAction(id: "design.present", label: "Present", symbol: "play.rectangle")
    static let designExport = MokunAction(id: "design.export", label: "Export", symbol: "square.and.arrow.down")
    static let designToChat = MokunAction(id: "design.toChat", label: "In a chat project…", symbol: "bubble.left")
    static let designToCode = MokunAction(
        id: "design.toCode", label: "Have it built as an app…", symbol: "chevron.left.forwardslash.chevron.right")
    static let designOpen = MokunAction(id: "design.open", label: "Open in Design", symbol: "paintpalette")
    static let designImproveInDesign = MokunAction(
        id: "design.improveInDesign", label: "Improve in Design", symbol: "wand.and.stars")
    static let designCompareWithApp = MokunAction(
        id: "design.compareWithApp", label: "Compare with the running app", symbol: "rectangle.split.2x1")
    static let pageReload = MokunAction(id: "page.reload", label: "Reload", symbol: "arrow.clockwise")
    static let messageRegenerate = MokunAction(
        id: "message.regenerate", label: "Regenerate response", symbol: "arrow.clockwise")
    static let messageFork = MokunAction(id: "message.fork", label: "Fork from here", symbol: "arrow.triangle.branch")
    static let fileMention = MokunAction(id: "file.mention", label: "Mention a file", symbol: "number")
    static let messageCopy = MokunAction(id: "message.copy", label: "Copy response", symbol: "doc.on.doc")
    static let messageEdit = MokunAction(id: "message.edit", label: "Edit message", symbol: MokunSymbol.edit)
    static let messageRestore = MokunAction(
        id: "message.restore", label: "Restore checkpoint", symbol: "arrow.uturn.backward.circle")

    /// The action of a contract id (a route of `pageKinds` names its action by id).
    static func named(_ id: String) -> MokunAction? { all.first { $0.id == id } }

    static let all: [MokunAction] = [
        paneFill, elementSelect, designBack, designModeEdit, designModeComment, designModeOperate, designPanel,
        designComment, designControls, designApplyEdit, designSendAgain, designPresent, designExport,
        designToChat, designToCode, designOpen, designImproveInDesign, designCompareWithApp,
        pageReload, messageRegenerate, messageFork, fileMention, messageCopy, messageEdit, messageRestore,
    ]

    /// The icon-only concepts (close, more, back): too generic to be labels,
    /// so only the symbol is shared.
    static let glyphs: [String: String] = ["close": "xmark", "more": "ellipsis", "back": "chevron.left"]
}

/// One shared toolbar's order, primary, overflow and fold rules
/// (`bars` in `contracts/ui-actions.json`; `MokunBarsContractTests` pins this
/// table and `resolve` to it, Tauri mirrors it in `ui/actions/ui-bars.ts`). A
/// bar asks `resolve` which of its buttons fit and renders from the answer,
/// never from an order of its own. An entry is an action id or a named slot.
struct MokunBar: Sendable {
    struct FoldStep: Sendable {
        let id: String
        /// The width under which the entry moves into "…"; nil: it never folds (the primary).
        let below: Double?
    }

    struct Resolved: Hashable, Sendable {
        /// The buttons that fit, in bar order.
        let visible: [String]
        /// The buttons that moved into the head of the "…" menu, in bar order.
        let folded: [String]
        /// The buttons show no words.
        let iconsOnly: Bool
        /// The primary and the leading menu show no words.
        let compactPrimary: Bool
        /// The mode switch shows no words.
        let modesIconsOnly: Bool
    }

    let id: String
    /// The group before the leading entries that never folds.
    var start: [String] = []
    let leading: [String]
    /// The leading entry drawn as a field that takes the free width.
    var field: String? = nil
    /// The mode switch: one segmented control that never folds.
    var modes: [String] = []
    let buttons: [String]
    let primary: String
    let overflow: [String]
    let trailing: [String]
    let menus: [String: [String]]
    /// Entries that exist only for some pages; every other entry stays and waits for the first page.
    let optional: [String]
    /// The most buttons shown at once; past it the one that folds first by width goes into "…".
    let maxVisible: Int
    let iconsBelow: Double
    /// Under this width the mode switch shows no words; nil: it always has them.
    var modesIconsBelow: Double? = nil
    let compactBelow: Double
    /// From the entry that stays longest to the one that goes first.
    let fold: [FoldStep]
    /// How a folded button reads in "…": "row" (one row) or "rows" (its own choices as plain rows); absent: "row".
    var foldForm: [String: String] = [:]
    /// A folded button whose choices move into another button's menu while that one shows (`foldInto`).
    var foldInto: [String: String] = [:]

    /// The folded buttons that head the "…" menu: those no shown button's menu took over.
    func overflowFolded(_ layout: Resolved) -> [String] {
        layout.folded.filter { entry in foldInto[entry].map { !layout.visible.contains($0) } ?? true }
    }

    /// Which buttons show at `width` (nil: not measured yet, read as wide). `present` lists the optional
    /// entries this page has.
    func resolve(width: Double?, present: Set<String>) -> Resolved {
        let limits = Dictionary(fold.map { ($0.id, $0.below) }, uniquingKeysWith: { first, _ in first })
        func folds(_ entry: String) -> Bool {
            guard let width, let limit = limits[entry] ?? nil else { return false }
            return width < limit
        }
        func limit(_ entry: String) -> Double { (limits[entry] ?? nil) ?? 0 }
        let shown = buttons.filter { !optional.contains($0) || present.contains($0) }
        let fits = shown.filter { !folds($0) }
        // The entries that fold first by width also yield the places past `maxVisible`.
        let yielded = Set(
            fits.sorted { limit($0) > limit($1) }.prefix(max(0, fits.count - maxVisible)))
        return Resolved(
            visible: fits.filter { !yielded.contains($0) },
            folded: shown.filter { !fits.contains($0) || yielded.contains($0) },
            iconsOnly: width.map { $0 < iconsBelow } ?? false,
            compactPrimary: width.map { $0 < compactBelow } ?? false,
            modesIconsOnly: width.flatMap { width in modesIconsBelow.map { width < $0 } } ?? false)
    }

    /// The width to resolve a bar with a `field` at so the field keeps `fieldMin`. The fold widths are fixed,
    /// but what sits beside the field is not (chips the page has, the words' widths), so each layout's
    /// beside-width (the bar's width minus the field's) is learned once drawn: the widest layout at or below
    /// `width` that leaves the field `fieldMin` wins, and one not drawn yet is tried. Mirrors Tauri
    /// `widthForField`.
    func widthForField(width: Double, present: Set<String>, besides: [Resolved: Double], fieldMin: Double) -> Double {
        let limits = (fold.compactMap(\.below) + [iconsBelow, modesIconsBelow ?? 0, compactBelow])
            .filter { $0 > 0 && $0 <= width }
        let steps = [width] + Set(limits).sorted(by: >).map { $0 - 1 }
        for step in steps {
            guard let beside = besides[resolve(width: step, present: present)] else { return step }
            if width - beside >= fieldMin { return step }
        }
        return steps.last ?? width
    }

    /// The "…" menu's own entries in the bar's order, those the page has.
    func overflowEntries(present: Set<String>) -> [String] {
        overflow.filter { !optional.contains($0) || present.contains($0) }
    }

    static let designPreview = MokunBar(
        id: "design.preview",
        start: ["undo", "redo"],
        leading: ["variant", "drift", "provenance"],
        field: "variant",
        modes: [MokunAction.designModeEdit.id, MokunAction.designModeComment.id, MokunAction.designModeOperate.id],
        buttons: ["device", "zoom", MokunAction.designPresent.id],
        primary: MokunAction.designExport.id,
        overflow: [
            "notes", "addToLibrary", MokunAction.designToChat.id, MokunAction.designToCode.id, MokunAction.pageReload.id,
        ],
        trailing: [MokunAction.paneFill.id, MokunAction.designPanel.id],
        menus: ["variant": ["pages", "board", "blend"], "export": ["file"]],
        optional: ["drift", "provenance", "notes", "addToLibrary", "device"],
        maxVisible: 3,
        iconsBelow: 840,
        modesIconsBelow: 960,
        compactBelow: 560,
        fold: [
            FoldStep(id: MokunAction.designExport.id, below: nil),
            FoldStep(id: "zoom", below: 640),
            FoldStep(id: MokunAction.designPresent.id, below: 700),
            FoldStep(id: "device", below: 800),
        ],
        foldInto: ["device": "zoom"])

    static let canvasPage = MokunBar(
        id: "canvas.page",
        leading: ["source", "provenance"],
        buttons: [MokunAction.elementSelect.id, "device", MokunAction.designExport.id],
        primary: MokunAction.designOpen.id,
        overflow: [
            "changes", MokunAction.designPresent.id, MokunAction.designCompareWithApp.id, "review",
            MokunAction.pageReload.id,
        ],
        trailing: [MokunAction.paneFill.id],
        menus: ["share": ["file"]],
        optional: [
            "source", "provenance", MokunAction.designExport.id, MokunAction.designOpen.id, "changes",
            MokunAction.designPresent.id, MokunAction.designCompareWithApp.id, "review",
        ],
        maxVisible: 6,
        iconsBelow: 0,
        compactBelow: 560,
        fold: [
            FoldStep(id: MokunAction.designOpen.id, below: nil),
            FoldStep(id: MokunAction.elementSelect.id, below: 380),
            FoldStep(id: "device", below: 420),
            FoldStep(id: MokunAction.designExport.id, below: 460),
        ],
        foldForm: [MokunAction.elementSelect.id: "row", "device": "rows", MokunAction.designExport.id: "rows"])

    static let all: [MokunBar] = [designPreview, canvasPage]

    /// The controls of a bar that are not actions.
    static let slots = [
        "variant", "drift", "device", "undo", "notes", "history", "redo", "addToLibrary", "source", "changes",
        "review", "provenance", "zoom",
    ]
}

/// What each kind of page the Canvas shows can do (`pageKinds` in `contracts/ui-actions.json`;
/// `MokunPageKindsContractTests` pins this table to it, Tauri mirrors it in `ui/actions/ui-page-kinds.ts`).
/// The runtime names the kind once (`canvasPageKind`); a surface asks `has` for a tool and `routes` for the
/// actions that lead to the tools its kind lacks, and never derives either from a path.
enum MokunPageKind: String, CaseIterable, Sendable {
    case chatPage = "chat.page"
    case designPage = "design.page"
    case codeMockup = "code.mockup"
    case repoPage = "repo.page"
    case officeFile = "office.file"

    enum Tool: String, CaseIterable, Sendable {
        case select, comment, edit, versions, improve, export, present, device, changes, openInDesign, compare
    }

    /// The tools of the kind, in the contract's order.
    var tools: [Tool] {
        switch self {
        case .chatPage: Tool.allCases.filter { $0 != .compare }
        case .designPage: Tool.allCases.filter { $0 != .openInDesign && $0 != .compare }
        case .codeMockup: Tool.allCases.filter { $0 != .improve }
        case .repoPage: [.select, .export, .present, .device, .changes, .openInDesign]
        case .officeFile: [.openInDesign]
        }
    }

    /// The action that leads to where a tool the kind lacks exists.
    var routes: [Tool: String] {
        switch self {
        case .chatPage, .designPage: [:]
        case .codeMockup: [.improve: MokunAction.designImproveInDesign.id]
        case .repoPage:
            [
                .comment: MokunAction.designOpen.id, .edit: MokunAction.designOpen.id,
                .versions: MokunAction.designOpen.id, .improve: MokunAction.designImproveInDesign.id,
            ]
        case .officeFile:
            // A PowerPoint file has only its way into Design; every other tool is where its deck opens.
            Dictionary(
                Tool.allCases.filter { $0 != .openInDesign && $0 != .compare }.map { ($0, MokunAction.designOpen.id) },
                uniquingKeysWith: { first, _ in first })
        }
    }

    /// Whether pages of `kind` have `tool`; a page whose kind is not named yet has none.
    static func has(_ kind: MokunPageKind?, _ tool: Tool) -> Bool {
        kind?.tools.contains(tool) ?? false
    }

    /// The actions that lead to the tools `kind` lacks, each once, in tool order; `except` (the bar's primary) is never repeated.
    static func routes(_ kind: MokunPageKind?, except: Set<String> = []) -> [String] {
        guard let kind else { return [] }
        var seen = Set<String>()
        return Tool.allCases.compactMap { kind.routes[$0] }.filter { !except.contains($0) && seen.insert($0).inserted }
    }
}

/// What the runtime says the pinned page is (`canvasPageKind`): its kind and write time. The Canvas reads
/// every tool of the page from the kind's row (`MokunPageKind`), and an edit names `modifiedAtMs` as its baseline.
struct CanvasPageFacts: Equatable, Sendable {
    /// The ref the review and the edits address the page by.
    let ref: String
    let kind: MokunPageKind
    let modifiedAtMs: Double

    /// The facts of an answer; nil for a refusal (`page_not_found`) or an answer of a kind this client does not know.
    static func decode(ref: String, _ raw: Any?) -> CanvasPageFacts? {
        guard let result = raw as? [String: Any], result["success"] as? Bool == true,
              let kind = (result["kind"] as? String).flatMap(MokunPageKind.init(rawValue:)),
              let modifiedAtMs = (result["modifiedAtMs"] as? NSNumber)?.doubleValue
        else { return nil }
        return CanvasPageFacts(ref: ref, kind: kind, modifiedAtMs: modifiedAtMs)
    }
}
