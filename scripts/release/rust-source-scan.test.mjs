import { describe, expect, it } from "vitest";
import { maskRustSource, measureRustFunctions } from "./rust-source-scan.mjs";

const rows = (source) => measureRustFunctions(source).map((fn) => `${fn.key}:${fn.length}`);
/** A two-statement function whose body holds `line`, followed by a sibling. */
const around = (line) => `fn a() {\n    ${line}\n}\nfn b() {}\n`;

describe("Rust function scanner", () => {
  it.each([
    ["line comment", "// } fn ghost() {"],
    ["nested block comment", "/* { /* } */ fn ghost() { */"],
    ["string with escapes", 'let s = "} \\" { // fn ghost() {";'],
    ["byte and C strings", 'let s = (b"{", c"}");'],
    ["raw string", 'let s = r#"} " fn ghost() { "#;'],
    ["raw byte string", 'let s = br##"{ "# }"##;'],
    ["char literals", "let c = ['{', '}', '\"', '\\'', '\\u{7d}', b'{', 'é'];"],
    ["lifetimes and labels", "let f: fn(&'a str, &'static u8) = x; 'outer: loop { break 'outer }"],
    ["raw identifier", 'let r#type = r#fn("x");'],
    ["closures", "let f = |x| { let g = move || { x }; g() };"]
  ])("counts no braces inside: %s", (_, line) => {
    expect(rows(around(line))).toEqual(["a:3", "b:1"]);
  });

  it("keeps line numbers through multi-line literals and comments", () => {
    const source = 'fn a() {\n  let s = r"\n}\n";\n  /*\n  }\n  */\n  let t = "\n{";\n}\n';
    expect(rows(source)).toEqual(["a:10"]);
    expect(maskRustSource(source).split("\n")).toHaveLength(source.split("\n").length);
  });

  it("names impl, trait, module and nested functions by path and numbers repeats", () => {
    const source = `
      impl<'a, T: Into<Vec<u8>>> fmt::Display for wrap::Store<'a, T> where T: Send {
          pub(crate) async fn put(&self) -> impl Future<Output = [u8; 4]> {
              fn inner(x: fn(u8)) {}
          }
      }
      impl Store {
          fn put(&self) {}
      }
      mod os {
          #[cfg(unix)]
          fn open() {}
          #[cfg(windows)]
          fn open() {}
      }
    `;
    expect(rows(source)).toEqual([
      "Store.put>inner:1",
      "Store.put:3",
      "Store.put#2:1",
      "os.open:1",
      "os.open#2:1"
    ]);
  });

  it("skips trait declarations without a body but measures default bodies", () => {
    const source =
      "trait Host {\n    fn name(&self) -> [u8; 2];\n    fn run(&self) {\n    }\n}\nfn after() {}\n";
    expect(rows(source)).toEqual(["Host.run:2", "after:1"]);
  });

  it("starts at the fn line, not at its attributes or doc comment", () => {
    const source = "/// doc\n#[tauri::command]\npub fn cmd(\n    a: u8,\n) {\n}\n";
    expect(rows(source)).toEqual(["cmd:4"]);
  });

  it("leaves test items out and measures what follows them", () => {
    const source = `
      #[cfg(test)]
      mod first_test;
      #[cfg(not(test))]
      fn kept() {}
      #[cfg(test)]
      mod tests {
          fn helper() {}
          #[test]
          fn case() {}
      }
      #[cfg(test)]
      impl Store {
          fn adopt() {}
      }
      #[tokio::test]
      async fn probe() {}
      fn last() {}
    `;
    expect(rows(source)).toEqual(["kept:1", "last:1"]);
  });

  it("applies the minimum length", () => {
    expect(measureRustFunctions("fn a() {}\nfn b() {\n}\n", 2)).toEqual([{ key: "b", length: 2 }]);
  });
});
