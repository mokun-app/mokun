import { describe, expect, it } from "vitest";

import { workspaceEntryRemovals } from "./shell-workspace-removal.js";

const proven = (command: string) => [...workspaceEntryRemovals(command, "/work/project")];

describe("a removal that names its target through a variable", () => {
  it("is proven where the line gave the variable one literal value below the root", () => {
    expect(proven('out=build/tmp; rm -rf "$out"; mkdir -p "$out"; cp a.txt "$out"/')).toEqual([
      'rm -rf "$out"'
    ]);
    expect(proven('BIN=bin/rooms\nDATA=bin/rooms.json\nrm -f "${DATA}"\nid=$($BIN list)')).toEqual([
      'rm -f "${DATA}"'
    ]);
  });

  it("is proven under strict mode, and without quotes where the value has nothing to split", () => {
    for (const command of [
      'set -e\ns=.cache/site\nrm -rf "$s"; mkdir -p "$s"\nphp -S 127.0.0.1:8100 > log 2>&1 &\nsleep 1',
      'set -euo pipefail; s=dist; rm -rf "$s"',
      "s=dist/old; rm -rf $s"
    ]) {
      expect(proven(command), command).toHaveLength(1);
    }
    for (const command of [
      "s='dist ..'; rm -rf $s",
      "s='*'; rm -rf $s",
      's=dist; set -- ..; rm -rf "$s"',
      's=dist; set -o chaselinks; rm -rf "$s"',
      's=dist; set +e -k; rm -rf "$s"'
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("is proven for a path into the folder a variable names", () => {
    for (const command of [
      "set -e\nD=.cache/tmp/check\nrm -rf $D/mig && mkdir -p $D/mig",
      'd=build; rm -rf "$d/out"',
      'd=build; rm -rf "$d"/out',
      "d=build; rm -f ${d}/a.db $d/b-1.db",
      "f=build/app; rm -f $f.db",
      "d='my build'; rm -rf \"$d/out\""
    ]) {
      expect(proven(command), command).toHaveLength(1);
    }
  });

  it("proves nothing where the path behind the variable leaves the root or is not spelled out", () => {
    for (const command of [
      "d=build; rm -rf $d/..",
      'd=build; rm -rf "$d/../.."',
      "d=build; rm -rf $d/../../x",
      "d=.; rm -rf $d/.git",
      "d=build; rm -rf $d/*",
      "d=build; rm -rf $d/$x",
      "d=build; rm -rf $d:h",
      "d=build; rm -rf $dir/out",
      "d='my build'; rm -rf $d/out",
      "d=..; rm -rf $d/project",
      "d=/; rm -rf $d/etc",
      "d=~; rm -rf $d/x",
      'tmp=$(mktemp -d); rm -rf "$tmp/a"',
      "d=build; mkdir -p $d/out; rm -rf $d/out"
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("is proven whatever the line does after its last rm", () => {
    expect(proven('bin=out/app; f=out/a.json; rm -f "$f"; $bin add; f=..; $bin list "$f"')).toEqual(
      ['rm -f "$f"']
    );
    expect(proven('tmp=.cache/tmp/check; rm -rf "$tmp"; cp a.txt .cache/tmp/')).toEqual([
      'rm -rf "$tmp"'
    ]);
  });

  it("is proven for a folder the line made with mktemp, whatever ran in between", () => {
    for (const command of [
      'tmp=$(mktemp -d); cat > "$tmp/a.txt" <<\'EOF\'\none\nEOF\n./bin/app "$tmp/a.txt"; rm -rf "$tmp"',
      'tmp="$(mktemp -d)" && npm test > "$tmp/log"; echo "exit=$?"; rm -rf "$tmp"',
      'dir=$(mktemp -d /tmp/sample.XXXXXX); make; rm -rf "$dir"',
      'dir=$(mktemp -d -t sample); cd "$dir"; make; rm -rf "${dir}"'
    ]) {
      expect(proven(command), command).toHaveLength(1);
    }
  });

  it("proves nothing where the value lies at the root or outside", () => {
    for (const value of [".", "..", "/", "/work", "~", "$HOME", ".git", "src/../..", "-rf"]) {
      const command = `d=${value}; rm -rf "$d"`;
      expect(proven(command), command).toEqual([]);
    }
  });

  it("proves nothing once the name may hold something else", () => {
    for (const command of [
      'd=dist; d=..; rm -rf "$d"',
      'd=dist; d+=/..; rm -rf "$d"',
      'd=dist; read d; rm -rf "$d"',
      'd=dist; unset d; rm -rf "$d"',
      'd=dist; printf -v d ..; rm -rf "$d"',
      'd=$(mktemp -d); printf -vd ..; rm -rf "$d"',
      'd=dist; for d in ..; do rm -rf "$d"; done',
      'd=$(mktemp -d); d=..; rm -rf "$d"',
      'd=$(mktemp -d); eval "d=.."; rm -rf "$d"',
      'd=$(mktemp -d); source env.sh; rm -rf "$d"',
      'd=$(mktemp -d); : $((d=5)); rm -rf "$d"',
      'd=$(mktemp -d); : ${d:=..}; rm -rf "$d"',
      'false && d=dist; rm -rf "$d"',
      'd=dist | cat; rm -rf "$d"',
      'd=dist & rm -rf "$d"',
      'if false; then d=dist; fi; rm -rf "$d"',
      'd=dist rm -rf "$d"',
      'rm -rf "$d"'
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("proves nothing where mktemp or rm may be another program", () => {
    for (const command of [
      'mktemp() { echo ..; }; d=$(mktemp -d); rm -rf "$d"',
      'alias mktemp="echo .."; d=$(mktemp -d); rm -rf "$d"',
      'PATH=tools; d=$(mktemp -d); rm -rf "$d"',
      "PATH=tools; rm -rf dist",
      "path=tools; rm -rf dist",
      'd=$(mktemp -d ..); rm -rf "$d"',
      'd=$(mktemp -d; echo ..); rm -rf "$d"',
      'd=$(mktemp -d)/..; rm -rf "$d"'
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("reads every operand, and a mktemp folder only whole and quoted", () => {
    for (const command of [
      'd=$(mktemp -d); rm -rf "$d/.."',
      "d=$(mktemp -d); rm -rf $d/*",
      "d=$(mktemp -d); rm -rf $d",
      'd=$(mktemp -d); rm -rf "$d" ..',
      'd=$(mktemp -d); rm -rf "$d" "$OTHER"',
      'd=dist; rm -rf "$d/.."',
      'd=dist; cd ..; rm -rf "$d"',
      'd=dist; ln -s .. dist; rm -rf "$d"/'
    ]) {
      expect(proven(command), command).toEqual([]);
    }
  });

  it("does not cover the same words inside what runs later", () => {
    expect(proven('d=dist; rm -rf "$d"; echo $(cd .. && rm -rf "$d")')).toEqual([]);
    expect(proven('d=dist; rm -rf "$d"; (cd ..; rm -rf "$d")')).toEqual([]);
    expect(proven("rm -rf dist; while sleep 1; do cd ..; rm -rf dist; done")).toEqual([]);
  });
});
