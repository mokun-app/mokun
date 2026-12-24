package app.mokun.kit.markdown

/** The block parser of a chat answer: text in, blocks out. */
public object MarkdownParser {
    public fun normalize(input: String): String = input.replace("\r\n", "\n")

    public fun parse(input: String): List<MarkdownBlock> = parseLines(normalize(input).split("\n")).blocks

    public fun parseLines(lines: List<String>): MarkdownParsed {
        val blocks = mutableListOf<MarkdownBlock>()
        val startLines = mutableListOf<Int>()
        val cursor = Cursor()
        val prose = mutableListOf<String>()
        var proseStart = 0

        fun flushProse() {
            val joined = prose.joinToString("\n").trimSpacesAndBreaks()
            for (segment in MarkdownProseMedia.split(joined)) {
                when (segment) {
                    is MarkdownProseMedia.Segment.Text -> {
                        val trimmed = segment.text.trimSpacesAndBreaks()
                        if (trimmed.isEmpty()) continue
                        blocks.add(MarkdownBlock.Prose(trimmed))
                    }
                    is MarkdownProseMedia.Segment.Image -> blocks.add(MarkdownBlock.Image(segment.alt, segment.url))
                }
                startLines.add(proseStart)
            }
            prose.clear()
        }

        while (cursor.i < lines.size) {
            val iterationStart = cursor.i
            try {
                val line = lines[cursor.i]
                val trimmed = line.trimInlineSpaces()
                val opening = MarkdownFence.opening(trimmed)
                when {
                    opening != null -> {
                        flushProse()
                        blocks.add(fence(lines, cursor, opening))
                    }
                    trimmed.startsWith("$$") -> {
                        flushProse()
                        blocks.add(displayMath(lines, cursor, trimmed))
                    }
                    trimmed == "---" || trimmed == "***" || trimmed == "___" -> {
                        flushProse()
                        blocks.add(MarkdownBlock.Rule)
                        cursor.i++
                    }
                    headingMatch(trimmed) != null -> {
                        flushProse()
                        val (level, text) = headingMatch(trimmed)!!
                        blocks.add(MarkdownBlock.Heading(level, text))
                        cursor.i++
                    }
                    trimmed.contains('|') && cursor.i + 1 < lines.size &&
                        isTableSeparator(lines[cursor.i + 1].trimInlineSpaces()) -> {
                        flushProse()
                        blocks.add(table(lines, cursor, trimmed))
                    }
                    listMarker(trimmed) != null -> {
                        flushProse()
                        blocks.add(list(lines, cursor))
                    }
                    trimmed.startsWith(">") -> {
                        flushProse()
                        blocks.add(blockquote(lines, cursor))
                    }
                    trimmed.isEmpty() -> {
                        flushProse()
                        cursor.i++
                    }
                    else -> {
                        if (prose.isEmpty()) proseStart = cursor.i
                        prose.add(line)
                        cursor.i++
                    }
                }
            } finally {
                while (startLines.size < blocks.size) startLines.add(iterationStart)
            }
        }
        flushProse()
        return MarkdownParsed(blocks, startLines)
    }

    private class Cursor {
        var i = 0
    }

    private fun blockquote(lines: List<String>, cursor: Cursor): MarkdownBlock.Blockquote {
        val quote = mutableListOf<String>()
        while (cursor.i < lines.size && lines[cursor.i].trimInlineSpaces().startsWith(">")) {
            quote.add(lines[cursor.i].trimInlineSpaces().drop(1).trimInlineSpaces())
            cursor.i++
        }
        return MarkdownBlock.Blockquote(quote.joinToString("\n"))
    }

    /** A fence that never closed is still being streamed: it shows as code until the closing fence arrives. */
    private fun fence(lines: List<String>, cursor: Cursor, opening: MarkdownFence): MarkdownBlock {
        val lang = opening.info.trimInlineSpaces().lowercase()
        val code = mutableListOf<String>()
        cursor.i++
        while (cursor.i < lines.size &&
            MarkdownFence.of(lines[cursor.i].trimInlineSpaces())?.closes(opening) != true
        ) {
            code.add(lines[cursor.i])
            cursor.i++
        }
        val closed = cursor.i < lines.size
        cursor.i++
        val body = code.joinToString("\n")
        if (!closed) return MarkdownBlock.Code(lang, body)
        if (lang == "mermaid") return MarkdownBlock.Mermaid(body)
        if (lang == "math" || lang == "latex" || lang == "tex") return MarkdownBlock.Math(body)
        return MarkdownBlock.Code(lang, body)
    }

    /** `$$ ... $$`, on one line or several. */
    private fun displayMath(lines: List<String>, cursor: Cursor, opening: String): MarkdownBlock {
        val firstInline = opening.drop(2)
        if (firstInline.endsWith("$$")) {
            cursor.i++
            return MarkdownBlock.Math(firstInline.dropLast(2).trimInlineSpaces())
        }
        val math = if (firstInline.isEmpty()) mutableListOf() else mutableListOf(firstInline)
        cursor.i++
        while (cursor.i < lines.size && !lines[cursor.i].trimInlineSpaces().endsWith("$$")) {
            math.add(lines[cursor.i])
            cursor.i++
        }
        if (cursor.i >= lines.size) return MarkdownBlock.Code("", (listOf("$$") + math).joinToString("\n"))
        val rest = lines[cursor.i].trimInlineSpaces().dropLast(2)
        if (rest.isNotEmpty()) math.add(rest)
        cursor.i++
        return MarkdownBlock.Math(math.joinToString("\n").trimInlineSpaces())
    }

    private fun table(lines: List<String>, cursor: Cursor, header: String): MarkdownBlock {
        val rows = mutableListOf<List<String>>()
        cursor.i += 2
        while (cursor.i < lines.size && lines[cursor.i].contains('|') && lines[cursor.i].trimInlineSpaces().isNotEmpty()) {
            rows.add(splitTableRow(lines[cursor.i].trimInlineSpaces()))
            cursor.i++
        }
        return MarkdownBlock.Table(splitTableRow(header), rows)
    }

    /** Consecutive items, nested by indentation; an indented line under an item continues it. */
    private fun list(lines: List<String>, cursor: Cursor): MarkdownBlock {
        val items = mutableListOf<MarkdownListItem>()
        val indents = mutableListOf<Int>()
        while (cursor.i < lines.size) {
            val raw = lines[cursor.i]
            val trimmed = raw.trimInlineSpaces()
            val marker = listMarker(trimmed)
            if (marker != null) {
                val width = indentWidth(raw)
                while (indents.isNotEmpty() && indents.last() > width) indents.removeAt(indents.lastIndex)
                if (indents.lastOrNull() != width) indents.add(width)
                items.add(MarkdownListItem(indents.size - 1, marker.first, marker.second))
            } else if (items.isNotEmpty() && trimmed.isNotEmpty() && indentWidth(raw) >= 2 &&
                MarkdownFence.opening(trimmed) == null && !trimmed.startsWith("$$")
            ) {
                val last = items.last()
                items[items.lastIndex] = last.copy(text = last.text + "\n" + trimmed)
            } else {
                break
            }
            cursor.i++
        }
        return MarkdownBlock.ListBlock(items)
    }

    /** Columns of leading whitespace; a tab counts as four. */
    internal fun indentWidth(line: String): Int {
        var width = 0
        for (ch in line) {
            if (ch == ' ') width += 1 else if (ch == '\t') width += 4 else break
        }
        return width
    }

    private fun headingMatch(line: String): Pair<Int, String>? {
        if (!line.startsWith("#")) return null
        val level = line.takeWhile { it == '#' }.length
        if (level !in 1..6 || line.length <= level || line[level] != ' ') return null
        return level to line.drop(level).trimInlineSpaces()
    }

    /** A bullet (`- `, `* `, `+ `) or ordered (`1. `, `1) `) item start, from an already trimmed line. */
    private fun listMarker(line: String): Pair<Long?, String>? {
        if (line.startsWith("- ") || line.startsWith("* ") || line.startsWith("+ ")) {
            return null to line.drop(2).trimInlineSpaces()
        }
        val digits = line.takeWhile { it in '0'..'9' }
        val number = digits.toLongOrNull() ?: return null
        val rest = line.drop(digits.length)
        if (!(rest.startsWith(". ") || rest.startsWith(") "))) return null
        return number to rest.drop(2).trimInlineSpaces()
    }

    private fun isTableSeparator(line: String): Boolean {
        if (!line.contains('-') || !(line.contains('|') || line.startsWith("-"))) return false
        val cleaned = line.replace(" ", "")
        return cleaned.all { it == '-' || it == '|' || it == ':' } && cleaned.contains('-')
    }

    private fun splitTableRow(line: String): List<String> {
        var s = line
        if (s.startsWith("|")) s = s.drop(1)
        if (s.endsWith("|")) s = s.dropLast(1)
        return s.split("|").map { it.trimInlineSpaces() }
    }
}
