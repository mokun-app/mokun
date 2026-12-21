package app.mokun.companion.chat.markdown

/** What a stretch of code is, as far as its punctuation says: comments, quoted text and numbers. */
internal enum class CodeTone { Plain, Comment, Text, Number }

internal data class CodeSpan(val start: Int, val end: Int, val tone: CodeTone)

/**
 * Tints a code block from its punctuation alone: comment openers of the block's language, quote marks
 * and digit runs. No keyword lists, so every language reads the same way and none is guessed at.
 */
internal object CodeTint {
    private val hashComment = setOf("python", "py", "sh", "bash", "zsh", "shell", "yaml", "yml", "toml", "ruby", "rb", "perl", "r", "makefile", "dockerfile", "conf", "ini", "properties", "powershell", "ps1")
    private val dashComment = setOf("sql", "lua", "haskell", "hs", "elm")
    private val noComment = setOf("json", "text", "txt", "markdown", "md", "diff", "log", "csv")
    private val blockComment = setOf("c", "cpp", "c++", "h", "hpp", "java", "kotlin", "kt", "swift", "js", "javascript", "ts", "typescript", "tsx", "jsx", "go", "rust", "rs", "css", "scss", "php", "cs", "csharp", "dart", "scala", "sql", "")

    fun spans(code: String, language: String): List<CodeSpan> {
        val lang = language.lowercase()
        val out = ArrayList<CodeSpan>()
        var i = 0
        while (i < code.length) {
            val c = code[i]
            val end = when {
                lineCommentAt(code, i, lang) -> code.indexOf('\n', i).let { if (it < 0) code.length else it }
                blockCommentAt(code, i, lang) -> code.indexOf("*/", i + 2).let { if (it < 0) code.length else it + 2 }
                c == '"' || c == '`' || (c == '\'' && lang !in noComment) -> quoteEnd(code, i)
                c.isDigit() && (i == 0 || !(code[i - 1].isLetterOrDigit() || code[i - 1] == '_')) -> numberEnd(code, i)
                else -> -1
            }
            if (end < 0) {
                i++
                continue
            }
            val tone = when {
                c.isDigit() -> CodeTone.Number
                c == '"' || c == '`' || c == '\'' -> CodeTone.Text
                else -> CodeTone.Comment
            }
            out += CodeSpan(i, end, tone)
            i = end
        }
        return out
    }

    private fun lineCommentAt(code: String, i: Int, lang: String): Boolean = when {
        lang in noComment -> false
        lang in hashComment -> code[i] == '#'
        lang in dashComment -> code.startsWith("--", i)
        else -> code.startsWith("//", i)
    }

    private fun blockCommentAt(code: String, i: Int, lang: String): Boolean =
        lang in blockComment && code.startsWith("/*", i)

    /** The index after the closing quote on the same line; an unclosed quote reaches the line's end. */
    private fun quoteEnd(code: String, start: Int): Int {
        val quote = code[start]
        var i = start + 1
        while (i < code.length) {
            val c = code[i]
            if (c == '\\') {
                i += 2
                continue
            }
            if (c == quote) return i + 1
            if (c == '\n' && quote != '`') return i
            i++
        }
        return code.length
    }

    private fun numberEnd(code: String, start: Int): Int {
        var i = start
        while (i < code.length && (code[i].isLetterOrDigit() || code[i] == '.' || code[i] == '_')) i++
        return i
    }
}
