import MokunGUIKit
import SwiftUI

/// The grid: row numbers, a header that stays on top while rows scroll, and
/// column widths from the longest text in the first rows.
struct CanvasTableGrid: View {
    let table: TablePreview

    private var widths: [CGFloat] {
        table.columns.indices.map { column in
            let sample = table.rows.prefix(80).map { column < $0.count ? $0[column] : "" }
            let longest = ([table.columns[column]] + sample).map(\.count).max() ?? 0
            return min(320, max(64, CGFloat(longest) * 7.2 + 20))
        }
    }

    var body: some View {
        let widths = widths
        ScrollView([.horizontal, .vertical]) {
            LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                Section {
                    ForEach(table.rows.indices, id: \.self) { index in
                        row(number: "\(index + 1)", cells: table.rows[index], widths: widths, isHeader: false)
                            .background(index.isMultiple(of: 2) ? Color.clear : MokunTheme.panelMuted.opacity(MokunOpacity.faint))
                    }
                } header: {
                    row(number: "", cells: table.columns, widths: widths, isHeader: true)
                        .background(MokunTheme.panelBackground)
                        .overlay(alignment: .bottom) { Divider() }
                }
            }
            .textSelection(.enabled)
        }
    }

    private func row(number: String, cells: [String], widths: [CGFloat], isHeader: Bool) -> some View {
        HStack(spacing: 0) {
            Text(number)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 44, alignment: .trailing)
                .padding(.trailing, 8)
            ForEach(widths.indices, id: \.self) { column in
                Text(column < cells.count ? cells[column] : "")
                    .font(MokunType.chrome(MokunType.caption, weight: isHeader ? .semibold : .regular))
                    .foregroundStyle(isHeader ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(width: widths[column], alignment: .leading)
                    .padding(.horizontal, 6)
            }
        }
        .padding(.vertical, 6)
    }
}
