import Foundation

/// What `SyntaxHighlighter` knows of each language: its keywords, comments and strings.
extension SyntaxHighlighter {
    static let keywords: [String: [String]] = [
        "swift": [
            "associatedtype","class","deinit","enum","extension","func","import","init","inout",
            "let","operator","precedencegroup","protocol","struct","subscript","typealias","var",
            "fileprivate","internal","open","private","public",
            "break","case","catch","continue","default","defer","do","else","fallthrough","for",
            "guard","if","in","repeat","return","throw","switch","where","while",
            "as","Any","false","is","nil","rethrows","self","Self","super","throws","true","try",
            "final","override","static","dynamic","lazy","optional","required","weak","unowned",
            "mutating","nonmutating","convenience","indirect","nonisolated",
            "async","await","actor","some","any",
        ],
        "python": [
            "False","None","True","and","as","assert","async","await","break","class","continue",
            "def","del","elif","else","except","finally","for","from","global","if","import",
            "in","is","lambda","nonlocal","not","or","pass","raise","return","try","while",
            "with","yield","self","cls","super","print","range","len","type","isinstance",
        ],
        "javascript": [
            "async","await","break","case","catch","class","const","continue","debugger",
            "default","delete","do","else","export","extends","false","finally","for","from",
            "function","if","import","in","instanceof","let","new","null","of","return",
            "static","super","switch","this","throw","true","try","typeof","undefined",
            "var","void","while","with","yield",
        ],
        "typescript": [
            "abstract","any","as","async","await","boolean","break","case","catch","class",
            "const","continue","declare","default","delete","do","else","enum","export",
            "extends","false","finally","for","from","function","if","implements","import",
            "in","instanceof","interface","keyof","let","namespace","never","new","null",
            "number","of","private","protected","public","readonly","return","static","string",
            "super","switch","this","throw","true","try","type","typeof","undefined","var",
            "void","while","yield","infer","satisfies","override",
        ],
        "rust": [
            "as","break","const","continue","crate","dyn","else","enum","extern","false","fn",
            "for","if","impl","in","let","loop","match","mod","move","mut","pub","ref","return",
            "self","Self","static","struct","super","trait","true","type","unsafe","use",
            "where","while","async","await",
        ],
        "go": [
            "break","case","chan","const","continue","default","defer","else","fallthrough",
            "for","func","go","goto","if","import","interface","map","package","range","return",
            "select","struct","switch","type","var","nil","true","false","iota","error",
            "make","new","len","cap","append","copy","delete","close","panic","recover",
        ],
        "java": [
            "abstract","assert","boolean","break","byte","case","catch","char","class","const",
            "continue","default","do","double","else","enum","extends","false","final","finally",
            "float","for","if","implements","import","instanceof","int","interface","long",
            "native","new","null","package","private","protected","public","return","short",
            "static","super","switch","synchronized","this","throw","throws","transient","true",
            "try","void","volatile","while","sealed","permits","record","var",
        ],
        "c": [
            "auto","break","case","char","const","continue","default","do","double","else",
            "enum","extern","float","for","goto","if","int","long","register","return","short",
            "signed","sizeof","static","struct","switch","typedef","union","unsigned","void",
            "volatile","while","NULL","true","false",
        ],
        "cpp": [
            "alignas","alignof","auto","bool","break","case","catch","char","class","const",
            "constexpr","consteval","constinit","continue","co_await","co_return","co_yield",
            "decltype","default","delete","do","double","else","enum","explicit","export",
            "extern","false","float","for","friend","if","inline","int","long","mutable",
            "namespace","new","noexcept","nullptr","operator","private","protected","public",
            "return","short","signed","sizeof","static","struct","switch","template","this",
            "throw","true","try","typedef","typename","union","unsigned","using","virtual",
            "void","volatile","while","override","final",
        ],
        "bash": [
            "if","then","else","elif","fi","for","while","do","done","case","esac",
            "function","return","in","select","until","break","continue","exit",
            "export","local","readonly","shift","echo","printf","read","source","true","false",
        ],
        "sql": [
            "SELECT","FROM","WHERE","AND","OR","NOT","INSERT","INTO","VALUES","UPDATE","SET",
            "DELETE","CREATE","TABLE","DROP","ALTER","INDEX","VIEW","JOIN","LEFT","RIGHT",
            "INNER","OUTER","FULL","CROSS","ON","GROUP","BY","ORDER","HAVING","LIMIT","OFFSET",
            "DISTINCT","AS","IN","BETWEEN","LIKE","IS","NULL","TRUE","FALSE","CASE","WHEN",
            "THEN","ELSE","END","WITH","UNION","ALL","EXISTS","PRIMARY","KEY","FOREIGN",
            "REFERENCES","DEFAULT","UNIQUE","CASCADE","BEGIN","COMMIT","ROLLBACK","TRANSACTION",
        ],
        "kotlin": [
            "abstract","actual","as","break","by","catch","class","companion","const",
            "constructor","continue","crossinline","data","do","else","enum","expect","external",
            "false","final","finally","for","fun","if","import","in","infix","init","inline",
            "inner","interface","internal","is","it","lateinit","noinline","null","object",
            "open","operator","out","override","package","private","protected","public",
            "reified","return","sealed","super","suspend","tailrec","this","throw","true","try",
            "typealias","val","var","vararg","when","where","while",
        ],
        "ruby": [
            "BEGIN","END","alias","and","begin","break","case","class","def","defined?","do",
            "else","elsif","end","ensure","false","for","if","in","module","next","nil","not",
            "or","redo","rescue","retry","return","self","super","then","true","undef",
            "unless","until","when","while","yield",
        ],
        "php": [
            "abstract","array","as","break","callable","case","catch","class","clone","const",
            "continue","declare","default","do","echo","else","elseif","empty","enddeclare",
            "endfor","endforeach","endif","endswitch","endwhile","enum","extends","false","final",
            "finally","fn","for","foreach","function","global","goto","if","implements","include",
            "include_once","instanceof","insteadof","interface","isset","list","match","namespace",
            "new","null","or","print","private","protected","public","readonly","require",
            "require_once","return","self","static","switch","throw","trait","true","try",
            "unset","use","var","while","yield","xor","parent",
        ],
        "csharp": [
            "abstract","as","base","bool","break","byte","case","catch","char","checked","class",
            "const","continue","decimal","default","delegate","do","double","else","enum","event",
            "explicit","extern","false","finally","fixed","float","for","foreach","goto","if",
            "implicit","in","int","interface","internal","is","lock","long","namespace","new",
            "null","object","operator","out","override","params","private","protected","public",
            "readonly","ref","return","sbyte","sealed","short","sizeof","stackalloc","static",
            "string","struct","switch","this","throw","true","try","typeof","uint","ulong",
            "unchecked","unsafe","ushort","using","virtual","void","volatile","while",
            "async","await","var","dynamic","record","init","with","required","file","nint","nuint",
        ],
        "r": [
            "if","else","for","while","repeat","break","next","return","function","in",
            "TRUE","FALSE","NULL","NA","NaN","Inf","NA_integer_","NA_real_","NA_character_",
            "library","require","source","print","cat","paste","paste0","c","list","data.frame",
            "vector","matrix","array","class","inherits","is","as","try","tryCatch","stop",
            "warning","message","invisible","lapply","sapply","vapply","Map","Reduce","Filter",
        ],
        "dockerfile": [
            "FROM","RUN","CMD","LABEL","EXPOSE","ENV","ADD","COPY","ENTRYPOINT","VOLUME",
            "USER","WORKDIR","ARG","ONBUILD","STOPSIGNAL","HEALTHCHECK","SHELL","MAINTAINER","AS",
        ],
        "toml": [
            "true","false","inf","nan",
        ],
        "scala": [
            "abstract","case","catch","class","def","do","else","extends","false","final",
            "finally","for","forSome","if","implicit","import","lazy","match","new","null",
            "object","override","package","private","protected","return","sealed","super",
            "this","throw","trait","try","true","type","val","var","while","with","yield",
            "given","using","enum","export","opaque","inline","transparent","derives",
        ],
        "lua": [
            "and","break","do","else","elseif","end","false","for","function","goto","if",
            "in","local","nil","not","or","repeat","return","then","true","until","while",
        ],
        "elixir": [
            "def","defp","defmodule","defmacro","defmacrop","defprotocol","defimpl","defstruct",
            "defexception","defoverridable","defdelegate","do","end","fn","when","and","or","not",
            "in","true","false","nil","if","unless","cond","case","receive","try","rescue",
            "catch","after","raise","throw","for","with","import","use","require","alias","quote",
            "unquote","super","else","__MODULE__","__DIR__","__FILE__","__ENV__",
        ],
        "dart": [
            "abstract","as","assert","async","await","break","case","catch","class","const",
            "continue","covariant","default","deferred","do","dynamic","else","enum","export",
            "extends","extension","external","factory","false","final","finally","for","get",
            "hide","if","implements","import","in","interface","is","late","library","mixin",
            "new","null","on","operator","part","required","rethrow","return","sealed","set",
            "show","static","super","switch","sync","this","throw","true","try","typedef",
            "var","void","while","with","yield",
        ],
        "powershell": [
            "begin","break","catch","class","continue","data","define","do","dynamicparam",
            "else","elseif","end","enum","exit","filter","finally","for","foreach","from",
            "function","hidden","if","in","param","process","return","static","switch","throw",
            "trap","try","until","using","var","while","True","False","Null",
            "Write-Host","Write-Output","Write-Error","Write-Warning","Write-Verbose",
            "Get-Item","Set-Item","New-Item","Remove-Item","Get-Content","Set-Content",
            "Invoke-Command","Start-Process","Stop-Process","Get-Process",
        ],
        "graphql": [
            "type","query","mutation","subscription","fragment","on","schema","scalar",
            "interface","union","enum","input","directive","extend","implements","repeatable",
            "true","false","null","String","Int","Float","Boolean","ID",
        ],
        "scss": [
            "true","false","null","not","and","or","from","through","to","in",
            "if","else","each","while","for","return","mixin","include","extend","use",
            "forward","import","warn","error","debug","at-root","content","default","global",
        ],
        "hcl": [
            "resource","data","variable","output","module","provider","terraform","locals",
            "true","false","null","for","in","if","for_each","count","depends_on","lifecycle",
            "create_before_destroy","prevent_destroy","ignore_changes","source","version",
            "required_providers","required_version","backend",
        ],
        "haskell": [
            "case","class","data","default","deriving","do","else","foreign","if","import",
            "in","infix","infixl","infixr","instance","let","module","newtype","of","then",
            "type","where","qualified","hiding","as","True","False","Nothing","Just",
            "Left","Right","IO","Maybe","Either","String","Int","Integer","Float","Double",
            "Bool","Char","Show","Read","Eq","Ord","Num","Enum","Bounded","Functor","Monad",
        ],
        "ocaml": [
            "and","as","assert","asr","begin","class","constraint","do","done","downto","else",
            "end","exception","external","false","for","fun","function","functor","if","in",
            "include","inherit","initializer","land","lazy","let","lor","lsl","lsr","lxor",
            "match","method","mod","module","mutable","new","nonrec","object","of","open","or",
            "private","rec","sig","struct","then","to","true","try","type","val","virtual",
            "when","while","with",
        ],
        "zig": [
            "addrspace","align","allowzero","and","anyframe","anytype","asm","async","await",
            "break","callconv","catch","comptime","const","continue","defer","else","enum",
            "errdefer","error","export","extern","fn","for","if","inline","linksection",
            "noalias","noinline","nosuspend","opaque","or","orelse","packed","pub","resume",
            "return","struct","suspend","switch","test","threadlocal","try","union",
            "unreachable","usingnamespace","var","volatile","while","true","false","null","undefined",
        ],
        "erlang": [
            "after","and","andalso","band","begin","bnot","bor","bsl","bsr","bxor","case",
            "catch","cond","div","end","fun","if","let","not","of","or","orelse","receive",
            "rem","try","when","xor","true","false",
        ],
        "clojure": [
            "def","defn","defn-","defmacro","defmulti","defmethod","defprotocol","defrecord",
            "deftype","defstruct","let","letfn","do","if","if-not","when","when-not","cond",
            "condp","case","loop","recur","for","doseq","dotimes","and","or","not","nil",
            "true","false","fn","ns","require","use","import","refer","quote","var","throw",
            "try","catch","finally","new","->","->>","some->","some->>",
        ],
    ]

    // ── Comment patterns ─────────────────────────────────────────────

    static func commentPatterns(for lang: String) -> [String] {
        switch lang {
        case "python","ruby","bash","yaml","r","dockerfile","toml","elixir","graphql":
            return [#"#[^\n]*"#]
        case "php":
            return [#"/\*[\s\S]*?\*/"#, #"//[^\n]*"#, #"#[^\n]*"#]
        case "hcl":
            return [#"/\*[\s\S]*?\*/"#, #"//[^\n]*"#, #"#[^\n]*"#]
        case "powershell":
            return [#"<#[\s\S]*?#>"#, #"#[^\n]*"#]
        case "sql","haskell":
            return [#"--[^\n]*"#, #"/\*[\s\S]*?\*/"#]
        case "lua":
            return [#"--\[\[[\s\S]*?\]\]"#, #"--[^\n]*"#]
        case "css":
            return [#"/\*[\s\S]*?\*/"#]
        case "scss":
            return [#"//[^\n]*"#, #"/\*[\s\S]*?\*/"#]
        case "html","xml":
            return [#"<!--[\s\S]*?-->"#]
        case "ocaml":
            return [#"\(\*[\s\S]*?\*\)"#]
        case "erlang":
            return [#"%[^\n]*"#]
        case "clojure":
            return [#";[^\n]*"#]
        default:
            return [#"//[^\n]*"#, #"/\*[\s\S]*?\*/"#]
        }
    }

    static func stringPattern(for lang: String) -> String {
        switch lang {
        case "python","elixir":
            return #""""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'"#
        case "bash":
            return #""(?:[^"\\]|\\.)*"|'[^']*'"#
        case "sql","erlang","clojure","json":
            return #""(?:[^"\\]|\\.)*""#
        case "haskell","ocaml":
            return #""(?:[^"\\]|\\.)*"|'(?:[^\\']|\\.)'?"#
        case "php","ruby":
            return #""(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`"#
        case "go":
            // Nothing is escaped between backticks, and a backslash may be the last thing before one closes.
            return #""(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`"#
        default:
            // A single quote closes on its own line: one in plain text (JSX, a regular expression) opens nothing.
            return #""(?:[^"\\]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`"#
        }
    }
}
