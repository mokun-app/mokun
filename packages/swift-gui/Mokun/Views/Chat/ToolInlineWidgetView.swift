import SwiftUI

struct InlineWidgetView: View {
    let widget: InlineWidget
    /// The tool message carrying the widget — the runtime answers by its id.
    var messageId: String? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatTranscriptHydrator) private var hydrator
    @State private var artifactQAExpanded = false
    /// A reply in flight (the stored `widget.chosen` wins once it arrives).
    @State private var pendingChoice: InlineWidgetChoice?
    @State private var replyError: String?

    private var answered: InlineWidgetChoice? { widget.chosen ?? pendingChoice }

    /// Nil when this widget cannot answer now (read-only host, or answered).
    private var answer: ((InlineWidgetChoice) -> Void)? {
        guard answered == nil,
              let messageId,
              let sessionId = hydrator.sessionId,
              let choose = hydrator.chooseInlineWidgetReply
        else { return nil }
        return { target in
            pendingChoice = target
            replyError = nil
            Task { @MainActor in
                guard let failure = await choose(sessionId, messageId, target) else { return }
                pendingChoice = nil
                replyError = failure
            }
        }
    }

    private var isArtifactQA: Bool { widget.isArtifactQuality }

    private var artifactQAStatusColor: Color {
        artifactQAIssueCount > 0 ? MokunTheme.warning : MokunTheme.success
    }

    var body: some View {
        if isArtifactQA {
            artifactQAContent
        } else {
            standardContent
        }
    }

    private var standardContent: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: iconName)
                    .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -2), weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .frame(width: 28, height: 28)
                    .background(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous).fill(MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid)))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(widget.title)
                        .font(MokunType.chatChrome(fontSize, offset: -1, min: MokunType.label, max: MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                    if let subtitle = widget.subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }
            content
            if let replies = widget.replies, !replies.isEmpty {
                InlineWidgetRepliesRow(replies: replies, answered: answered, answer: answer)
            }
            if let replyError {
                Text(replyError)
                    .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.strong))
                .overlay(RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
    }

    private var artifactQAContent: some View {
        VStack(alignment: .leading, spacing: artifactQAExpanded ? 7 : 0) {
            Button {
                withAnimation(MokunMotion.standard) {
                    artifactQAExpanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: artifactQAIssueCount > 0 ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .semibold))
                        .foregroundStyle(artifactQAStatusColor)
                        .frame(width: 13, height: 13)
                        .accessibilityLabel(artifactQAIssueCount > 0 ? MokunStatusKind.warning.label : MokunStatusKind.done.label)

                    Text("File QA")
                        .font(MokunType.chatChrome(fontSize, offset: -3, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)

                    if let subtitle = widget.subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }

                    Spacer(minLength: 0)

                    Text(artifactQAIssueCount == 0 ? String(localized: "clean", comment: "File QA badge: no issues") : String(localized: "\(artifactQAIssueCount) issues"))
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .foregroundStyle(artifactQAStatusColor)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Capsule().fill(artifactQAStatusColor.opacity(MokunOpacity.tint)))

                    Image(systemName: "chevron.right")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .rotationEffect(.degrees(artifactQAExpanded ? 90 : 0))
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if artifactQAExpanded {
                artifactQAChecks
                    .padding(.horizontal, 10)
                    .padding(.bottom, 8)
                    .transition(RailReveal())
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.faint))
                .overlay(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 0.8))
        )
    }

    private var artifactQAIssueCount: Int {
        (widget.items ?? []).filter { item in
            item.status == "fail" || item.status == "warn" || item.tone == "danger" || item.tone == "warning"
        }.count
    }

    private var artifactQAChecks: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array((widget.items ?? []).prefix(8))) { item in
                HStack(alignment: .top, spacing: 8) {
                    Circle()
                        .fill(toneColor(item.tone).opacity(MokunOpacity.strong))
                        .frame(width: 6, height: 6)
                        .padding(.top, 6)

                    VStack(alignment: .leading, spacing: 1) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(item.title)
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .semibold))
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .lineLimit(1)
                            if let status = item.status, !status.isEmpty {
                                Text(status)
                                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                                    .foregroundStyle(toneColor(item.tone))
                                    .lineLimit(1)
                            }
                        }

                        if let detail = item.detail, !detail.isEmpty {
                            Text(detail)
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(2)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private var iconName: String {
        switch widget.kind {
        case "table": return "tablecells"
        case "metric-strip": return "chart.bar"
        case "checklist": return "checklist"
        case "timeline": return "point.topleft.down.curvedto.point.bottomright.up"
        case "image-gallery": return "photo.on.rectangle.angled"
        case "chart": return "chart.xyaxis.line"
        default: return "rectangle.grid.2x2"
        }
    }

    @ViewBuilder private var content: some View {
        switch widget.kind {
        case "table": tableContent
        case "metric-strip": metricContent
        case "image-gallery": galleryContent
        case "chart": InlineWidgetChartView(svg: widget.chartSvg, title: widget.title)
        default: itemContent
        }
    }

    /// Drawable gallery items with their index in `items` (the reply target).
    private var galleryItems: [(index: Int, item: InlineWidgetItem)] {
        (widget.items ?? []).enumerated().compactMap { index, item in
            guard let raw = item.imageUrl, let url = URL(string: raw),
                  url.scheme == "https", !isTruncatedSignedImageURL(url)
            else { return nil }
            return (index, item)
        }
    }

    private func isTruncatedSignedImageURL(_ url: URL) -> Bool {
        guard
            let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
            let token = components.queryItems?.first(where: { $0.name == "token" })?.value,
            token.hasPrefix("eyJ")
        else {
            return false
        }
        return token.split(separator: ".").count < 3
    }

    private var galleryContent: some View {
        LazyVGrid(columns: galleryColumns, alignment: .leading, spacing: 8) {
            ForEach(Array(galleryItems.prefix(12)), id: \.index) { entry in
                galleryCell(entry.item, index: entry.index)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var galleryColumns: [GridItem] {
        [
            GridItem(.flexible(minimum: 0), spacing: 8),
            GridItem(.flexible(minimum: 0), spacing: 8)
        ]
    }

    @ViewBuilder private func galleryCell(_ item: InlineWidgetItem, index: Int) -> some View {
        let imageURL = item.imageUrl.flatMap(URL.init(string:))
        let openTarget = (item.linkUrl.flatMap(URL.init(string:))) ?? imageURL
        let target = InlineWidgetChoice(item: index)
        Button {
            // An item with a reply answers the widget; without one it opens its page.
            if item.reply != nil {
                answer?(target)
            } else if let openTarget {
                ChatLinkOpenPolicy.open(openTarget)
            }
        } label: {
            VStack(alignment: .leading, spacing: 0) {
                AsyncImage(url: imageURL) { phase in
                    switch phase {
                    case .success(let image):
                        image
                            .resizable()
                            .aspectRatio(contentMode: .fill)
                    case .failure:
                        VStack(spacing: 4) {
                            Image(systemName: "photo.badge.exclamationmark")
                                .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: 2)))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .mokunStatus(.warning)
                            Text("Image unavailable")
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                    default:
                        MokunSpinner()
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                    }
                }
                .frame(height: 132)
                .frame(maxWidth: .infinity)
                .clipped()

                if !item.title.isEmpty {
                    Text(item.title)
                        .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(item.reply != nil && answer == nil)
        .inlineWidgetChoiceMark(chosen: answered == target, dimmed: answered != nil && item.reply != nil && answered != target)
        .help(item.reply ?? item.subtitle ?? item.title)
        .frame(minWidth: 0, maxWidth: .infinity)
    }

    private var columns: [InlineWidgetColumn] {
        if let columns = widget.columns, !columns.isEmpty { return Array(columns.prefix(6)) }
        let first = widget.rows?.first ?? [:]
        return first.keys.sorted().prefix(6).map {
            InlineWidgetColumn(key: $0, label: $0.replacingOccurrences(of: "_", with: " ").capitalized, numeric: false)
        }
    }

    private var tableContent: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                ForEach(columns) { column in
                        Text(column.label)
                        .mokunSectionLabel()
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: column.numeric == true ? .trailing : .leading)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 8)
                }
            }
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.strong))
            ForEach(Array((widget.rows ?? []).prefix(12)).indices, id: \.self) { index in
                let row = Array((widget.rows ?? []).prefix(12))[index]
                HStack(spacing: 0) {
                    ForEach(columns) { column in
                        Text(row[column.key]?.text ?? "")
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: column.numeric == true ? .trailing : .leading)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 8)
                    }
                }
                .overlay(alignment: .top) { MokunDivider(strength: .hairline) }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }

    private var metricContent: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 8)], alignment: .leading, spacing: 8) {
            ForEach(Array((widget.metrics ?? []).prefix(6))) { metric in
                VStack(alignment: .leading, spacing: 6) {
                    Text(metric.label)
                        .mokunSectionLabel()
                        .lineLimit(1)
                    Text(metric.value)
                        .font(MokunType.chrome(MokunType.chatSize(fontSize, offset: 4, min: 18, max: 24), weight: .bold))
                        .foregroundStyle(toneColor(metric.tone))
                        .lineLimit(1)
                        .minimumScaleFactor(0.72)
                    if let detail = metric.detail, !detail.isEmpty {
                        Text(detail)
                            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
            }
        }
    }

    private var itemContent: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array((widget.items ?? []).prefix(12).enumerated()), id: \.offset) { index, item in
                itemRow(item, index: index)
            }
        }
    }

    /// An item with a reply is a button that answers the widget (its reply is the tooltip).
    @ViewBuilder private func itemRow(_ item: InlineWidgetItem, index: Int) -> some View {
        let target = InlineWidgetChoice(item: index)
        if let reply = item.reply, answer != nil || answered != nil {
            Button { answer?(target) } label: { itemCard(item) }
                .buttonStyle(.plain)
                .disabled(answer == nil)
                .inlineWidgetChoiceMark(chosen: answered == target, dimmed: answered != nil && answered != target)
                .help(reply)
        } else {
            itemCard(item)
        }
    }

    private func itemCard(_ item: InlineWidgetItem) -> some View {
        HStack(alignment: .top, spacing: 10) {
            if widget.kind == "cards",
               let raw = item.imageUrl,
               let imageURL = URL(string: raw),
               imageURL.scheme == "https" {
                AsyncImage(url: imageURL) { phase in
                    if case .success(let image) = phase {
                        image.resizable().aspectRatio(contentMode: .fill)
                    } else {
                        MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)
                    }
                }
                .frame(width: 44, height: 44)
                .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
            } else {
                itemMarker(item)
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(item.title)
                        .font(MokunType.chatChrome(fontSize, offset: -2, min: MokunType.caption, max: MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                    if let status = item.status, !status.isEmpty {
                        Text(status)
                            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                            .foregroundStyle(toneColor(item.tone))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(toneColor(item.tone).opacity(MokunOpacity.tint)))
                    }
                }
                if let subtitle = item.subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(2)
                }
                if let detail = item.detail, !detail.isEmpty {
                    Text(detail)
                        .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(3)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(10)
        .background(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).fill(MokunTheme.panelMuted.opacity(MokunOpacity.faint)))
        .contentShape(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
    }

    private func itemMarker(_ item: InlineWidgetItem) -> some View {
        let color = toneColor(item.tone)
        let symbol = widget.kind == "checklist" ? "checkmark" : widget.kind == "timeline" ? "circle.fill" : "sparkle"
        return Image(systemName: symbol)
            .font(MokunType.glyph(widget.kind == "timeline" ? MokunIconSize.tiny : MokunIconSize.inline, weight: .semibold))
            .foregroundStyle(widget.kind == "checklist" ? Color.white : color)
            .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
            .background(Circle().fill(widget.kind == "checklist" ? color : MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid)))
            .overlay(Circle().stroke(color.opacity(MokunOpacity.faint), lineWidth: 1))
    }

    private func toneColor(_ tone: String?) -> Color {
        switch tone {
        case "success": return MokunTheme.success
        case "warning": return MokunTheme.warning
        case "danger": return MokunTheme.danger
        default: return MokunTheme.accent
        }
    }
}
