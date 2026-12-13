import { describe, expect, it } from "vitest";
import { findModuleScopeUndefinedRefs, stripCommentsAndStrings } from "./module-scope-refs.js";

describe("findModuleScopeUndefinedRefs", () => {
  it("flags SHAPES used without import", () => {
    const content = `
import { PIECE_COLORS } from './pieces.js';
function getShape(type, rotation) {
  return SHAPES[type][rotation];
}
export { getShape };
`;
    const findings = findModuleScopeUndefinedRefs(content, "src/renderer.js");
    expect(findings.some((f) => f.identifier === "SHAPES")).toBe(true);
  });

  it("passes when identifier is imported", () => {
    const content = `
import { SHAPES, PIECE_COLORS } from './pieces.js';
function getShape(type, rotation) {
  return SHAPES[type][rotation];
}
`;
    const findings = findModuleScopeUndefinedRefs(content, "src/renderer.js");
    expect(findings.some((f) => f.identifier === "SHAPES")).toBe(false);
  });

  it("ignores non-module scripts", () => {
    const content = "var Game = { init() { SHAPES.I; } };";
    expect(findModuleScopeUndefinedRefs(content, "game.js")).toEqual([]);
  });

  it("does not treat the word export in a comment as a module", () => {
    const content = `
// export the recording when the user asks
function start() {
  const rec = new MediaRecorder(stream);
  const scene = new Scene();
  return { rec, scene };
}
`;
    expect(findModuleScopeUndefinedRefs(content, "js/main.js")).toEqual([]);
  });

  it("does not flag CapWords inside nested HTML template literals (solar3 Distance)", () => {
    const content = `
import { CAMERA_PRESETS } from './data.js';
export function createInfoPanel() {
  function show(body) {
    const isSun = body.type === 'star';
    panel.innerHTML = \`
      <h2>\${body.name}</h2>
      \${!isSun ? \`
        <tr><td>Distance (semi-major)</td><td>\${body.a} AU</td></tr>
      \` : ''}
    \`;
  }
  return { show };
}
`;
    const findings = findModuleScopeUndefinedRefs(content, "js/ui.js");
    expect(findings.some((f) => f.identifier === "Distance")).toBe(false);
    expect(stripCommentsAndStrings(content)).not.toMatch(/Distance/);
  });

  it("does not flag member access after a dotted receiver (T2)", () => {
    const namespaced = `
import * as THREE from 'three';
export function boot() {
  const scene = new THREE.Scene();
  const t = Date.UTC(2026, 0, 1);
  return { scene, t };
}
`;
    expect(findModuleScopeUndefinedRefs(namespaced, "js/main.js")).toEqual([]);

    const bare = `
import { Camera } from './cam.js';
export function boot() {
  return new Scene();
}
`;
    const findings = findModuleScopeUndefinedRefs(bare, "js/main.js");
    expect(findings.some((f) => f.identifier === "Scene")).toBe(true);
  });
});
