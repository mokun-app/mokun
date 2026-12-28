/// What a permission card draws as the thing that will happen: one choice for every client.
public enum PermissionCardContent: Equatable, Sendable {
    /// A dry run's question about a tool.
    case dryRun
    /// The call's arguments as a read-only form.
    case fields
    /// A file edit, one preview per file. Its headers name the paths, so the text preview is not drawn.
    case diff([ToolDiffPreviewData])
    /// The runtime's text preview.
    case preview

    /// `diff` is `presentation.diff`; one that yields no file falls back to the text preview, so a card
    /// never asks about nothing. `parse` lets a client put its parse cache in front of the parser.
    public static func choose(
        isDryRun: Bool,
        hasFields: Bool,
        diff: String?,
        parse: (String) -> [ToolDiffPreviewData] = PermissionCardContent.parse
    ) -> PermissionCardContent {
        if isDryRun { return .dryRun }
        if hasFields { return .fields }
        guard let diff, !diff.isEmpty else { return .preview }
        let files = parse(diff)
        return files.isEmpty ? .preview : .diff(files)
    }

    public static func parse(_ diff: String) -> [ToolDiffPreviewData] {
        ToolDiffPreviewData.parseAll(toolName: nil, text: "", structuredDiff: diff)
    }
}
