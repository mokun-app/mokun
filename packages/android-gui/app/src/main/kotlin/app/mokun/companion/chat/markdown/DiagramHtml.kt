package app.mokun.companion.chat.markdown

/** The colours a diagram page draws in, as CSS hex. */
internal data class DiagramPalette(val ink: String, val inkSecondary: String, val fill: String, val border: String, val accent: String, val dark: Boolean)

/**
 * The pages the diagram web views load. Model text reaches a page only as an escaped data literal or as
 * inert escaped text, never as script or markup. The pages' content-security policy allows nothing but
 * the app's own asset origin, so even a script a diagram smuggled in cannot reach a network.
 */
internal object DiagramHtml {
    /** The origin the app's assets are served from inside the page; everything else is refused. */
    const val ASSET_ORIGIN = "https://appassets.androidplatform.net"

    private fun csp(scripts: Boolean): String =
        "default-src 'none'; style-src 'unsafe-inline' $ASSET_ORIGIN; font-src $ASSET_ORIGIN; img-src data:; " +
            (if (scripts) "script-src 'unsafe-inline' $ASSET_ORIGIN" else "script-src 'none'")

    /** A JSON string literal that is safe inside an inline script: `</script>` cannot close the tag. */
    fun scriptLiteral(text: String): String = buildString {
        append('"')
        for (c in text) {
            when (c) {
                '"' -> append("\\\"")
                '\\' -> append("\\\\")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                '<' -> append("\\u003c")
                '>' -> append("\\u003e")
                '&' -> append("\\u0026")
                '\u2028' -> append("\\u2028")
                '\u2029' -> append("\\u2029")
                else -> if (c < ' ') append("\\u%04x".format(c.code)) else append(c)
            }
        }
        append('"')
    }

    fun escapeText(text: String): String = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    private fun head(p: DiagramPalette, scripts: Boolean) = """
        <meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="${csp(scripts)}">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
          html,body{margin:0;padding:0;background:transparent;-webkit-text-size-adjust:100%;}
          body{padding:2px 0;color:${p.ink};font:16px sans-serif;}
          .src{white-space:pre-wrap;font:13px monospace;opacity:.75;}
          svg{max-width:100%;height:auto;}
          .katex-display{margin:0;overflow-x:auto;overflow-y:hidden;}
        </style>
    """.trimIndent()

    private const val REPORT = "function report(){mokun.height(document.body.scrollHeight);}"

    /** The raw source on a muted page, for when the library cannot be used. No script runs. */
    fun source(text: String, p: DiagramPalette): String =
        "<!doctype html><html><head>${head(p, false)}</head><body><div class=\"src\">${escapeText(text)}</div></body></html>"

    fun math(latex: String, p: DiagramPalette): String = """
        <!doctype html><html><head>${head(p, true)}
        <link rel="stylesheet" href="$ASSET_ORIGIN/assets/web/katex.min.css">
        <script src="$ASSET_ORIGIN/assets/web/katex.min.js"></script>
        </head><body><div id="m"></div>
        <script>
        $REPORT
        var source = ${scriptLiteral(latex)};
        window.addEventListener('load', function(){
          try { katex.render(source, document.getElementById('m'), {displayMode:true, throwOnError:false}); }
          catch(e){ var b=document.createElement('div'); b.className='src'; b.textContent=source; document.getElementById('m').appendChild(b); }
          setTimeout(report, 60); setTimeout(report, 400);
        });
        </script></body></html>
    """.trimIndent()

    /** A finished diagram: its SVG, inline, with no script. */
    fun svg(svg: String, p: DiagramPalette): String =
        "<!doctype html><html><head>${head(p, false)}</head><body>$svg</body></html>"

    /** The hidden engine page: it holds mermaid and draws on request. */
    fun engine(p: DiagramPalette): String = """
        <!doctype html><html><head>${head(p, true)}
        <script src="$ASSET_ORIGIN/assets/web/mermaid.min.js"></script>
        </head><body><div id="m"></div>
        <script>
        function draw(id, source, theme){
          try {
            mermaid.initialize({startOnLoad:false, securityLevel:'strict', theme:'base', themeVariables:theme});
            mermaid.render('d' + id, source).then(function(r){ mokun.svg(id, r.svg); },
              function(e){ mokun.invalid(id, String(e && e.message || e)); });
          } catch(e){ mokun.invalid(id, String(e && e.message || e)); }
        }
        window.addEventListener('load', function(){ mokun.ready(); });
        </script></body></html>
    """.trimIndent()

    /** The theme variables Mermaid draws with: the app's own roles. */
    fun themeJson(p: DiagramPalette): String =
        """{"background":"transparent","primaryColor":"${p.fill}","primaryTextColor":"${p.ink}","primaryBorderColor":"${p.border}",""" +
            """"lineColor":"${p.inkSecondary}","secondaryColor":"${p.fill}","tertiaryColor":"${p.fill}","textColor":"${p.ink}",""" +
            """"noteBkgColor":"${p.fill}","noteTextColor":"${p.ink}","darkMode":${p.dark}}"""
}
