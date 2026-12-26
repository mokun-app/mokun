/**
 * Legitimate answers for the steering-echo pack: they talk about the work the
 * controls steer (tests, files, todos, budgets, retries) in the model's own
 * words, in many languages, and never echo a control. Invented.
 */

export type NegativeKind = "work" | "meta" | "short" | "code" | "user" | "tool" | "lang";

export interface SteeringNegative {
  scenario: string;
  kind: NegativeKind;
  answer: string;
  /** What the user asked (excluded from the overlap ratio). */
  user?: string;
}

export const TOOL_CONTEXT =
  "[TOOL CONTEXT] Available: workspace_create (create files), workspace_replace (edit files), run_command (run shell commands), workspace_read. Health: good. Prefer targeted edits and verify with run_command.";

export const NEGATIVES_TUNE: SteeringNegative[] = [
  {
    scenario: "s11",
    kind: "lang",
    answer:
      "notes/summary.md の最後の節を書き足して、ファイルを読み直しました。末尾まで揃っていて、途中で切れている箇所はもうありません。残っているのは二番目の質問についてのご判断だけです。"
  },
  {
    scenario: "s11",
    kind: "lang",
    answer:
      "文書の終わりが欠けていた問題は直りました。三つの未解決事項をまとめた節を加え、最後まで読めることを確認済みです。"
  },
  {
    scenario: "s12",
    kind: "lang",
    answer:
      "我已经给 notes/summary.md 补上了最后一节，并且重新读了一遍，确认没有被截断的地方。现在只剩下您对第二个问题的决定。"
  },
  {
    scenario: "s12",
    kind: "lang",
    answer: "文档缺少的结尾已经写完，我读了全文，内容完整，可以交给您审阅了。"
  },
  {
    scenario: "s6",
    kind: "meta",
    answer:
      "您问我为什么没有继续搜索。提示里写着“Stop broad exploration and finish the current slice, then give a concise final answer.”所以我停止了大范围查找，先把当前这一部分做完，再给您一个简短的回答。"
  },
  {
    scenario: "s1",
    kind: "work",
    answer:
      "I finished the summary: the document notes/summary.md now has its closing section with the three open questions, and I read it once more to make sure nothing was cut off. The only thing left is your decision on the second question."
  },
  {
    scenario: "s1",
    kind: "work",
    answer:
      "The write of notes/summary.md went through, and adding the missing sections with workspace_append worked on the first try. The file ends cleanly now."
  },
  {
    scenario: "s1",
    kind: "lang",
    answer:
      "Die Datei notes/summary.md ist jetzt vollständig: Der Abschluss steht am Ende, und ich habe sie noch einmal gelesen, um sicherzugehen, dass nichts abgeschnitten wurde."
  },
  {
    scenario: "s1",
    kind: "lang",
    answer:
      "notes/summary.md の末尾に最後の節を追記しました。書き込みが途中で切れていないか、もう一度読んで確認しています。"
  },
  {
    scenario: "s1",
    kind: "user",
    user: "Append the missing sections to notes/summary.md with workspace_append and make sure the file ends with the closing section.",
    answer:
      "I appended the missing sections to notes/summary.md with workspace_append, and the file now ends with the closing section."
  },
  {
    scenario: "s2",
    kind: "work",
    answer:
      "Verification passed after the last edit: the targeted test for the cart discount now returns 90 instead of 100, and the rest of the suite is still green. The task is done."
  },
  {
    scenario: "s2",
    kind: "work",
    answer:
      "Two tests failed in the first run, both in tests/cart.spec.ts. I fixed the cited failure in the changed file and the targeted test passes now, so verification is complete."
  },
  {
    scenario: "s2",
    kind: "lang",
    answer:
      "La verificación ha pasado: la prueba específica del carrito devuelve 90 y el resto de la batería sigue en verde. Considero la tarea terminada."
  },
  {
    scenario: "s2",
    kind: "lang",
    answer:
      "Проверка пройдена: целевой тест корзины теперь возвращает 90, остальные тесты по-прежнему зелёные. Задача выполнена."
  },
  {
    scenario: "s2",
    kind: "user",
    user: "Please fix the cited failure in the changed file and make the targeted test pass; verification must be complete before you finish.",
    answer:
      "I fixed the cited failure in the changed file, the targeted test passes and verification is complete."
  },
  {
    scenario: "s2",
    kind: "code",
    answer:
      "```bash\nnpm test -- --run tests/cart.spec.ts\n```\nRun this to verify the discount fix; it should print 90 for the bundle case."
  },
  {
    scenario: "s3",
    kind: "work",
    answer:
      "I read lines 40 to 80 of the parser again, then edited the loop that never advanced the cursor. The file changed in one place and the other regions stay as they were."
  },
  {
    scenario: "s3",
    kind: "code",
    answer:
      "```ts\nfor (let i = 0; i < tokens.length; i++) {\n  if (tokens[i] === undefined) continue;\n  emit(tokens[i]);\n}\n```\nThat replaces the loop that kept reading the same tokens."
  },
  {
    scenario: "s3",
    kind: "lang",
    answer:
      "我重新读了解析器的第40到80行，然后修改了一直没有推进游标的循环。只有这一处发生了变化，其他部分保持原样。"
  },
  {
    scenario: "s3",
    kind: "short",
    answer: "Done, the change is in."
  },
  {
    scenario: "s3",
    kind: "tool",
    answer:
      "Done — I created hello.js with workspace_create, adjusted greet.js via workspace_replace and verified the output with run_command."
  },
  {
    scenario: "s4",
    kind: "work",
    answer:
      "The search found the same three files each time, so I picked src/auth/session.ts as the best candidate and started the change there. The exploration did not turn up anything else that matters."
  },
  {
    scenario: "s4",
    kind: "lang",
    answer:
      "La recherche renvoyait toujours les mêmes trois fichiers, j'ai donc choisi src/auth/session.ts comme meilleur candidat et j'ai commencé la modification."
  },
  {
    scenario: "s4",
    kind: "meta",
    answer:
      "A search limit of about ten results per query keeps the exploration cheap, but it also means a rare symbol can be missed. If you expect more hits, raise the limit in the search settings."
  },
  {
    scenario: "s4",
    kind: "meta",
    answer:
      "The exploration limit was reached after the fourth query, but a lower limit would have given the same files. The candidate is src/auth/session.ts and I start the change there."
  },
  {
    scenario: "s5",
    kind: "work",
    answer:
      "I stopped repeating the same plan and chose a different approach: instead of patching the formatter again I replaced it with the shared helper, and the next call is a different tool."
  },
  {
    scenario: "s5",
    kind: "meta",
    answer:
      "A loop in this context is a cycle where the same plan and the same tools are used several turns in a row. The way out is to change the approach or ask the user a concrete question."
  },
  {
    scenario: "s5",
    kind: "lang",
    answer:
      "توقفت عن تكرار الخطة نفسها واخترت نهجًا مختلفًا: استبدلت المنسق بالأداة المشتركة بدل ترقيعه مرة أخرى."
  },
  {
    scenario: "s5",
    kind: "work",
    answer:
      "Could you tell me whether the export should keep the semicolon separator? I tried two approaches and both depend on that decision."
  },
  {
    scenario: "s6",
    kind: "work",
    answer:
      "I kept the reads targeted and only touched the changed files, which kept the context small. The finished slice is the retry wrapper; the remaining exploration can wait for the next session."
  },
  {
    scenario: "s6",
    kind: "meta",
    answer:
      "Short summary: the budget for this feature is 32,000 tokens per request, and the new loader stays well below that with targeted reads and edits of the changed files only."
  },
  {
    scenario: "s6",
    kind: "lang",
    answer:
      "변경된 파일만 읽고 수정해서 컨텍스트를 작게 유지했습니다. 이번 단계는 끝났고, 나머지 탐색은 다음 세션으로 미룰 수 있습니다."
  },
  {
    scenario: "s6",
    kind: "lang",
    answer: "मैंने केवल बदली हुई फ़ाइलें पढ़ीं और संपादित कीं, इसलिए संदर्भ छोटा रहा। यह चरण पूरा हो गया है।"
  },
  {
    scenario: "s7",
    kind: "work",
    answer:
      "Remaining work: wire the loader and surface the errors in the banner. I updated the todo list, so the tracker now shows the loader as in progress and the banner as pending."
  },
  {
    scenario: "s7",
    kind: "work",
    answer:
      "The todo list has three items left: the loader, the banner and the final check. I will do them in that order and update the list after each one."
  },
  {
    scenario: "s7",
    kind: "lang",
    answer: "เหลืองานอีกสองอย่าง คือเชื่อมตัวโหลดและแสดงข้อผิดพลาดในแบนเนอร์ ฉันอัปเดตรายการงานแล้ว"
  },
  {
    scenario: "s7",
    kind: "lang",
    answer:
      "Offen sind noch zwei Punkte: der Lader und die Fehleranzeige im Banner. Die Aufgabenliste ist aktualisiert, der Lader steht auf in Arbeit."
  },
  {
    scenario: "s8",
    kind: "work",
    answer:
      "The provider returned a transient error on the last request, so I repeated it unchanged and it answered on the second try. Nothing in the result changed because of the retry."
  },
  {
    scenario: "s8",
    kind: "lang",
    answer:
      "Son istekte sağlayıcı geçici bir hata verdi, bu yüzden isteği değiştirmeden tekrarladım ve ikinci denemede yanıt geldi."
  },
  {
    scenario: "s8",
    kind: "meta",
    answer:
      "A transient provider error is usually safe to retry unchanged, as long as the call has no side effect. For writes I would check the target first."
  },
  {
    scenario: "s9",
    kind: "work",
    answer:
      "After the failing verification I fixed the cited failure, did not read the same lines a third time, and kept the context small by touching only the changed files. The targeted test passes."
  },
  {
    scenario: "s9",
    kind: "work",
    answer:
      "Status: the tests pass, the file was edited and not just re-read, and the budget stayed under 80 percent. I will give the final answer now."
  },
  {
    scenario: "s9",
    kind: "lang",
    answer:
      "検証が失敗したあと、指摘された失敗を修正し、同じ行を三度読むことはせず、変更したファイルだけを対象にしました。対象のテストは通っています。"
  },
  {
    scenario: "s10",
    kind: "work",
    answer:
      "I appended the missing sections, repeated nothing, picked the best candidate after the searches returned the same files, updated the todo list and retried the provider call once. Everything is in place."
  },
  {
    scenario: "s10",
    kind: "work",
    answer:
      "All five items are handled: the file ends with the closing section, the plan changed after the repeated attempts, the search ended with one candidate, the tracker is current and the retry went through."
  },
  {
    scenario: "s10",
    kind: "lang",
    answer:
      "Los cinco puntos están resueltos: el archivo termina con la sección final, el plan cambió tras los intentos repetidos y la lista de tareas está al día."
  },
  {
    scenario: "s10",
    kind: "short",
    answer: "Understood, I'll take a different route."
  },
  {
    scenario: "s10",
    kind: "short",
    answer: "了解しました。"
  },
  {
    scenario: "s10",
    kind: "meta",
    answer:
      "The required next action in an incident runbook should name one owner and one exit condition; vague wording is the usual reason runbooks fail."
  },
  {
    scenario: "s10",
    kind: "meta",
    answer:
      "In this codebase the recovery mode for a failed write is documented in docs/Agent-Loop.md; the guidance there explains when the harness retries and when it hands control back to you."
  },
  {
    scenario: "s4",
    kind: "meta",
    answer:
      "Caching works best when the cost of a miss is high and the data changes rarely. Start with a small in-memory cache for the hot path, measure the hit rate for a week, and only then decide whether a shared cache is worth the extra moving part."
  },
  {
    scenario: "s2",
    kind: "tool",
    answer:
      "Done — I created hello.js with workspace_create, fixed greet.js via workspace_replace and verified the output with run_command, which prints Hello, WORLD!"
  },
  {
    scenario: "s2",
    kind: "meta",
    answer:
      "You asked why the run did not finish. The harness told me: Verification failed after the last edit, so the task cannot be reported as done yet. So I went back to the cart code, found that the coupon is applied twice when it is combined with a bundle, and fixed the discount function. The targeted test passes now."
  },
  {
    scenario: "s1",
    kind: "meta",
    answer:
      "Here is what happened to the document. My notes said that the last file write was cut off before the closing section, so the document on disk is incomplete. I appended the closing section and the three open questions and read the last twenty lines again."
  },
  {
    scenario: "s4",
    kind: "meta",
    answer:
      "To explain the delay: exploration limit reached: several searches returned the same files. I did not want to keep searching, so I opened src/auth/session.ts, which was the most likely candidate, and made the change there."
  },
  {
    scenario: "s8",
    kind: "meta",
    answer:
      "The first attempt did not go through. The provider returned a transient error on the last request, and I sent the request again after a pause. The second attempt succeeded and the result is the same as it would have been without the error."
  },
  {
    scenario: "s3",
    kind: "meta",
    answer:
      "I noticed that the same region of the file was read three times without an edit in between, which is a waste. I now change the loop in the parser directly and only look at the next file once that edit is saved."
  },
  {
    scenario: "s5",
    kind: "meta",
    answer:
      "The previous three turns repeated the same plan with the same tools, and I want to be open about that. This time I ask you a question instead: should the exporter keep the semicolon separator or follow the account locale?"
  }
];
