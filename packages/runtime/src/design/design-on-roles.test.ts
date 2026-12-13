import { describe, expect, it } from "vitest";

import {
  contrastOn,
  ON_ROLE_OF_GROUND,
  STATUS_ON_ROLES,
  withStatusOnRoles,
  withStatusOnRolesInFiles
} from "./design-on-roles.js";
import { DESIGN_THEME_COLOR_ROLES } from "./design-system-theme.js";

describe("status on-roles", () => {
  it("are theme roles, and every ground names an on-role", () => {
    for (const on of Object.values(STATUS_ON_ROLES)) expect(DESIGN_THEME_COLOR_ROLES).toContain(on);
    for (const on of Object.values(ON_ROLE_OF_GROUND))
      expect(DESIGN_THEME_COLOR_ROLES).toContain(on);
    expect(ON_ROLE_OF_GROUND.warn).toBe(STATUS_ON_ROLES.warn);
    expect(ON_ROLE_OF_GROUND["accent-hover"]).toBe("accent-on");
  });

  it("picks the text color from the ground it is given", () => {
    const pick = contrastOn("var(--warn)");
    expect(pick).toMatch(/^color\(from var\(--warn\) srgb-linear /);
    expect(pick.match(/clamp\(0, \(0\.179 - /g)).toHaveLength(3);
  });
});

describe("withStatusOnRoles", () => {
  const css = `/* tokens { with braces } */
:root {
  --bg: #fff;
  --success: #24a148;
  --warn: #f1c21b;
  --danger: #da1e28;
}

[data-theme="dark"] {
  --success: #42be65;
  --bg: #161616;
}
`;

  it("derives each status on-role in the block that declares the ground", () => {
    const out = withStatusOnRoles(css);
    const base = out.slice(0, out.indexOf('[data-theme="dark"]'));
    const dark = out.slice(out.indexOf('[data-theme="dark"]'));
    for (const role of ["success", "warn", "danger"]) {
      expect(base).toContain(`--${role}-on: ${contrastOn(`var(--${role})`)};`);
    }
    expect(dark).toContain(`--success-on: ${contrastOn("var(--success)")};`);
    expect(dark).not.toContain("--warn-on");
    expect(dark).not.toContain("--danger-on");
  });

  it("keeps the block's indentation and adds a missing semicolon", () => {
    const out = withStatusOnRoles(":root {\n  --warn: #fc0\n}\n");
    expect(out).toBe(`:root {\n  --warn: #fc0;\n  --warn-on: ${contrastOn("var(--warn)")};\n}\n`);
    expect(withStatusOnRoles(":root{--warn:#fc0}")).toBe(
      `:root{--warn:#fc0; --warn-on: ${contrastOn("var(--warn)")};}`
    );
  });

  it("leaves a declared on-role, a stylesheet without status roles and a second pass alone", () => {
    const own = ":root { --warn: #fc0; --warn-on: #123; }";
    expect(withStatusOnRoles(own)).toBe(own);
    const plain =
      ":root { --bg: #fff; --accent: #06f; }\n@font-face{font-family:x;src:url(x.woff)}";
    expect(withStatusOnRoles(plain)).toBe(plain);
    const once = withStatusOnRoles(css);
    expect(withStatusOnRoles(once)).toBe(once);
  });

  it("reaches into conditional group rules", () => {
    const out = withStatusOnRoles(
      "@media (prefers-color-scheme: dark) { :root { --danger: #fa4d56; } }"
    );
    expect(out).toContain(`--danger-on: ${contrastOn("var(--danger)")}`);
  });

  it("does not read a property whose name merely ends in a status role", () => {
    const css2 = ":root { --my-warn: #fc0; }";
    expect(withStatusOnRoles(css2)).toBe(css2);
  });
});

describe("withStatusOnRolesInFiles", () => {
  const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

  it("derives the on-roles in stylesheets only and keeps the bytes of everything else", () => {
    const font = new Uint8Array([0, 1, 2, 255]);
    const sheet = encode(":root { --warn: #fc0; }");
    const complete = encode(":root { --warn: #fc0; --warn-on: #123; }");
    const out = withStatusOnRolesInFiles(
      new Map([
        ["TOKENS.CSS", sheet],
        ["done.css", complete],
        ["fonts/a.woff2", font],
        ["notes.md", encode("--warn: #fc0")]
      ])
    );
    expect(new TextDecoder().decode(out.get("TOKENS.CSS"))).toBe(
      `:root { --warn: #fc0; --warn-on: ${contrastOn("var(--warn)")}; }`
    );
    expect(out.get("done.css")).toBe(complete);
    expect(out.get("fonts/a.woff2")).toBe(font);
    expect(new TextDecoder().decode(out.get("notes.md"))).toBe("--warn: #fc0");
  });
});
