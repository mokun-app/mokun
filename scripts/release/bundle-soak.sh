#!/usr/bin/env bash
# bundle-soak.sh — regression slice for bundled dependency updates.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
QUICK=false
SIMULATE_EXCELJS=false

for arg in "$@"; do
  case "$arg" in
    --quick) QUICK=true ;;
    --simulate-exceljs-break)
      SIMULATE_EXCELJS=true
      ;;
  esac
done

cd "$ROOT"

echo "▸ bundle soak matrix"

if [[ "$SIMULATE_EXCELJS" == "true" ]]; then
  EXCEL_PKG="$ROOT/packages/swift-gui/Mokun/Resources/runtime/node_modules/exceljs/package.json"
  if [[ -f "$EXCEL_PKG" ]]; then
    node -e "
const fs=require('fs');
const p=process.argv[1];
const j=JSON.parse(fs.readFileSync(p,'utf8'));
j.version='0.0.0-broken';
fs.writeFileSync(p, JSON.stringify(j,null,2)+'\n');
" "$EXCEL_PKG"
  fi
fi

run_node_smoke() {
  node --input-type=module -e "
import { jsonrepair } from 'jsonrepair';
import gptTokenizer from 'gpt-tokenizer';
const repaired = jsonrepair('{ \"a\": 1, }');
if (!repaired.includes('\"a\"')) throw new Error('jsonrepair smoke failed');
if (gptTokenizer.encode('hello').length < 1) throw new Error('gpt-tokenizer smoke failed');
console.log('  ✓ tokenizer/json smoke');
"
}

run_office_tests() {
  npm test -- packages/runtime/src/agent/dialect/json-repair.test.ts packages/runtime/src/tools/document-writer.test.ts packages/runtime/src/tools/document-extractor.test.ts packages/runtime/src/tools/document/extract-artifact.test.ts
}

run_mcp_eval() {
  npm run eval:suite:mcp
}

run_documents_eval() {
  npm run eval:suite:documents
}

run_presentations_eval() {
  npm run eval:suite:presentations
}

run_local_model_eval() {
  npm run eval:local-model
}

run_pin_verify() {
  if [[ ! -f "$ROOT/scripts/bundle-dep-pin.json" || ! -d "$ROOT/packages/swift-gui/Mokun/Resources/runtime/node_modules" ]]; then
    echo "  ⚠ skipping pin verify — bundle output or pin manifest missing"
    return 0
  fi
  if ! node "$ROOT/scripts/write-dependency-digests.mjs" \
    "$ROOT/packages/swift-gui/Mokun/Resources/runtime/node_modules" \
    "$ROOT/scripts/bundle-dep-pin.json" \
    /tmp/mokun-soak-digests.json; then
    echo "  ✗ pin verify failed"
    exit 1
  fi
  echo "  ✓ pin verify against staged node_modules"
}

run_node_smoke
run_office_tests

if [[ "$QUICK" == "false" ]]; then
  run_documents_eval
  run_presentations_eval
  run_mcp_eval
  run_local_model_eval
fi

run_pin_verify

echo "✓ bundle soak matrix passed"
