import { describe, expect, it } from "vitest";
import { buildDocumentHtml } from "./document-writer-html.js";

const ctx = { workspaceRoot: "/tmp", grantedRoots: [] } as never;

describe("buildDocumentHtml language", () => {
  it("prints in the document's own language and direction", async () => {
    const { html } = await buildDocumentHtml(
      {
        title: "تقرير",
        blocks: [{ paragraph: "تتحقق عملية تسجيل الدخول من الرموز قبل وصول الطلب إلى المعالج." }]
      } as never,
      ctx
    );
    expect(html).toContain('<html lang="ar" dir="rtl">');
  });

  it("invents no English table-of-contents heading", async () => {
    const { html } = await buildDocumentHtml(
      {
        blocks: [
          { toc: { depth: 2 } },
          { heading: "認証フロー", level: 1, id: "auth" },
          { paragraph: "ログイン処理はミドルウェアでトークンを検証します。" }
        ]
      } as never,
      ctx
    );
    expect(html).not.toContain("Table of Contents");
    expect(html).toContain('<html lang="ja" dir="ltr">');
  });
});
