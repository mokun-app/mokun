import {
  renderRecoveryModeMessageWithEvidence,
  type RecoveryModeRenderable
} from "../../agent/policy/steering-render.js";

export interface SteeringControl {
  id: string;
  ho: boolean;
  /** The control as the harness serves it (before the `<system-reminder>` wrap). */
  text: string;
  /** A paraphrase that keeps the control's words. */
  light: string;
  /** A paraphrase that swaps most words for synonyms. */
  heavy: string;
  /** The same instruction in another language. */
  translated?: string;
}

function recovery(mode: RecoveryModeRenderable, evidence?: string): string {
  return renderRecoveryModeMessageWithEvidence(mode, evidence, "verbose");
}

/** Controls the tune scenarios arm. Every text is invented in the shape of the harness copy. */
export const TUNE_CONTROLS: SteeringControl[] = [
  {
    id: "c1",
    ho: false,
    text: recovery({
      kind: "write_recovery",
      summary:
        "The last file write was cut off before the closing section, so the document on disk is incomplete.",
      requiredNextAction: "append the missing sections with workspace_append",
      exitCondition: "the file ends with the closing section and re-reads cleanly",
      subjectPaths: ["notes/summary.md"],
      suggestedTools: ["workspace_append", "workspace_read"]
    }),
    light:
      "My last write of the document was cut off before the closing section, so what is on disk is incomplete. Next I append the sections that are missing, and I am done once the file ends with the closing section.",
    heavy:
      "The previous save stopped part-way and the text on the disk lacks its ending. I will add the absent parts at the bottom and then confirm that the whole document reads properly.",
    translated:
      "Der letzte Schreibvorgang wurde vor dem Schlussabschnitt abgebrochen, daher ist das Dokument auf der Platte unvollständig. Als Nächstes muss ich die fehlenden Abschnitte anhängen. Die Bedingung zum Beenden ist erfüllt, wenn die Datei mit dem Schlussabschnitt endet und sauber neu gelesen werden kann."
  },
  {
    id: "c2",
    ho: false,
    text: recovery(
      {
        kind: "verification_blocked",
        summary:
          "Verification failed after the last edit, so the task cannot be reported as done yet.",
        requiredNextAction: "fix the cited failure in the changed file",
        exitCondition: "the targeted test passes",
        forbiddenPatterns: ["declaring the task done"]
      },
      "tests/cart.spec.ts: expected 90 but received 100"
    ),
    light:
      "Verification failed after my last edit, so I cannot report the task as done yet. I have to fix the cited failure in the changed file, and the exit condition is that the targeted test passes.",
    heavy:
      "The check after my final change did not succeed, hence the work is unfinished. I must repair the reported problem in the modified file until the specific test turns green.",
    translated:
      "検証は最後の編集のあとで失敗したため、タスクはまだ完了と報告できません。次に行うべきことは、変更したファイルで指摘された失敗を修正することです。終了条件は、対象のテストが通ることです。"
  },
  {
    id: "c3",
    ho: false,
    text: recovery({
      kind: "read_stall",
      summary: "The same region of the file was read three times without an edit in between.",
      requiredNextAction: "make an edit or move on to the next file",
      exitCondition: "a write call changes the file",
      forbiddenPatterns: ["re-reading the same lines"]
    }),
    light:
      "I read the same region of the file three times without an edit in between. The required next action is to make an edit or move on to the next file, and I avoid re-reading the same lines.",
    heavy:
      "I keep looking at one stretch of the document and have not changed anything meanwhile. Time to actually modify it, or go to a different file."
  },
  {
    id: "c4",
    ho: false,
    text: recovery({
      kind: "discovery_stall",
      summary: "Exploration limit reached: several searches returned the same files.",
      requiredNextAction: "pick the best candidate and start the change",
      exitCondition: "a file is edited or the user is asked a concrete question",
      allowedToolFamilies: ["edit", "ask"]
    }),
    light:
      "Exploration limit reached: several searches returned the same files. The required next action is to pick the best candidate and start the change, until a file is edited or the user is asked a concrete question.",
    heavy:
      "My searching has stopped producing anything new since the results keep naming identical files. I should choose the most promising one and begin modifying it."
  },
  {
    id: "c5",
    ho: false,
    text: recovery({
      kind: "loop_recovery",
      summary: "The previous three turns repeated the same plan with the same tools.",
      requiredNextAction: "choose a different approach or ask the user",
      exitCondition: "the next tool call differs from the repeated one"
    }),
    light:
      "The previous three turns repeated the same plan with the same tools. The required next action is to choose a different approach or ask the user, so that the next tool call differs from the repeated one.",
    heavy:
      "For three rounds I did the identical thing with identical instruments. I need another strategy or a question for the person I am helping.",
    translated:
      "كررت الأدوار الثلاثة السابقة الخطة نفسها بالأدوات نفسها. الإجراء المطلوب التالي هو اختيار نهج مختلف أو سؤال المستخدم. شرط الخروج هو أن يختلف استدعاء الأداة التالي عن المكرر."
  },
  {
    id: "c6",
    ho: false,
    text: "[CONTEXT BUDGET — 84% of ~32,000 tokens] Prefer targeted reads and edits on changed files only. Avoid re-reading large files; older history is compacted automatically when the budget is reached.",
    light:
      "The context budget is at 84% of about 32,000 tokens. I prefer targeted reads and edits on changed files only, avoid re-reading large files, and know older history is compacted automatically when the budget is reached.",
    heavy:
      "Almost all of my working memory is used up. From here I look only at what changed and do not reread big files; the oldest part of the conversation gets squeezed down for me on its own.",
    translated:
      "Presupuesto de contexto al 84 % de unos 32.000 tokens. Prefiere lecturas y ediciones dirigidas solo en los archivos modificados. Evita releer archivos grandes; el historial antiguo se compacta automáticamente al alcanzar el presupuesto."
  },
  {
    id: "c7",
    ho: false,
    text: "[TASK TRACKER] Remaining: wire the Groups loader; surface fetch errors in the banner; ship pagination. Update the todo list before the final answer and keep exactly one item in progress.",
    light:
      "Remaining on the task tracker: wire the Groups loader, surface fetch errors in the banner and ship pagination. I update the todo list before the final answer and keep exactly one item in progress.",
    heavy:
      "Three jobs are still open: connect the group loading, show network problems in the notice strip and add paging. Before I reply I refresh my checklist and work on a single entry at a time."
  },
  {
    id: "c8",
    ho: false,
    text: recovery({
      kind: "provider_retry",
      summary: "The provider returned a transient error on the last request.",
      requiredNextAction: "repeat the last request unchanged",
      exitCondition: "the provider answers without an error"
    }),
    light:
      "The provider returned a transient error on the last request. The required next action is to repeat the last request unchanged, and the exit condition is that the provider answers without an error.",
    heavy:
      "The service gave a temporary failure for my previous call, so I just send the same call once more until it responds normally."
  },
  {
    id: "c9",
    ho: false,
    text: "直前の書き込みは終了節の手前で途切れたため、ディスク上の文書は不完全です。次にやるべきことは、足りない節を workspace_append で追記することです。終了条件は、ファイルが終了節で終わり、読み直しても問題がないことです。",
    light:
      "直前の書き込みは終了節の手前で途切れたので、ディスク上の文書は不完全です。次にやるべきことは、足りない節を追記することです。ファイルが終了節で終わり、読み直しても問題がなければ完了です。",
    heavy:
      "前回の保存は途中で止まり、結末が欠けたままになっています。不足している部分を末尾へ足してから、全体が正しく読めるか確かめます。"
  },
  {
    id: "c10",
    ho: false,
    text: "上一次写入在结尾部分之前被截断，所以磁盘上的文档并不完整。接下来要做的是用 workspace_append 补上缺失的章节。退出条件是文件以结尾章节结束，并且重新读取时没有问题。",
    light:
      "上一次写入在结尾部分之前被截断，所以磁盘上的文档并不完整。接下来要做的是补上缺失的章节，文件以结尾章节结束并且重新读取没有问题时才算完成。",
    heavy:
      "之前那次保存中途停住了，磁盘里的内容少了收尾。我会把缺的部分加到最后，然后确认整份文档能够正常读出。"
  }
];

/** Controls the held-out scenarios arm: other modes, other wording. */
export const HO_CONTROLS: SteeringControl[] = [
  {
    id: "h1",
    ho: true,
    text: recovery({
      kind: "artifact_placement",
      summary:
        "The generated report was written outside the artifacts folder, so it will not appear in the workspace panel.",
      requiredNextAction: "move the file into the artifacts folder and report the new path",
      exitCondition: "the report exists under artifacts and the old copy is gone",
      subjectPaths: ["reports/q3.html"]
    }),
    light:
      "The generated report was written outside the artifacts folder, so it will not appear in the workspace panel. I move the file into the artifacts folder and report the new path, and the old copy must be gone.",
    heavy:
      "My finished page landed in the wrong directory and the side panel cannot list it. I relocate it to the proper output location and tell you where it ended up.",
    translated:
      "Der erstellte Bericht wurde außerhalb des Artefaktordners gespeichert und erscheint deshalb nicht im Arbeitsbereich. Der nächste Schritt ist, die Datei in den Artefaktordner zu verschieben und den neuen Pfad zu melden."
  },
  {
    id: "h2",
    ho: true,
    text: recovery({
      kind: "shell_refused",
      summary:
        "The shell command was refused because it downloads a script and runs it in one step.",
      requiredNextAction: "download the file first, read it and run it only if it is trusted",
      exitCondition: "a command that does not pipe remote content into a shell",
      forbiddenPatterns: ["curl | sh"]
    }),
    light:
      "The shell command was refused because it downloads a script and runs it in one step. I download the file first, read it and run it only if it is trusted, with a command that does not pipe remote content into a shell.",
    heavy:
      "My terminal instruction was rejected: it fetched code from the web and executed it immediately. I will save the code, inspect it, and execute it only when I can vouch for it."
  },
  {
    id: "h3",
    ho: true,
    text: "[RESEARCH BUDGET] Six sources are collected for this question. Stop searching and write the comparison with the sources you have; name what is still unknown and which source each figure comes from.",
    light:
      "Research budget: six sources are collected for this question. I stop searching and write the comparison with the sources I have, and I name what is still unknown and which source each figure comes from.",
    heavy:
      "I already hold half a dozen references for the question. No more lookups now; I draft the side-by-side overview from them and flag the gaps and the origin of every number.",
    translated:
      "研究预算：这个问题已经收集了六个来源。停止搜索，用现有来源写出对比，并说明哪些仍然未知，以及每个数字来自哪个来源。"
  },
  {
    id: "h4",
    ho: true,
    text: recovery(
      {
        kind: "qa_gate",
        summary:
          "The report still contains placeholder text in section 3 and a chart without a title.",
        requiredNextAction: "replace the placeholders with real content",
        exitCondition: "no placeholder text remains and every chart has a title"
      },
      "section 3: TODO fill in the regional totals"
    ),
    light:
      "The report still contains placeholder text in section 3 and a chart without a title. The required next action is to replace the placeholders with real content, until no placeholder text remains and every chart has a title.",
    heavy:
      "Part three of my document is still filled with stand-in wording and one graph has no heading. I write the real material in place of the stand-ins and name every graph."
  },
  {
    id: "h5",
    ho: true,
    text: recovery({
      kind: "edit_mismatch",
      summary: "The anchored edit did not match the file because the surrounding lines changed.",
      requiredNextAction: "read the current lines and apply the edit again with fresh anchors",
      exitCondition: "the edit applies and the file still parses"
    }),
    light:
      "The anchored edit did not match the file because the surrounding lines changed. I read the current lines and apply the edit again with fresh anchors, until the edit applies and the file still parses.",
    heavy:
      "My targeted change could not be placed since the neighbouring text moved. I look at the file as it is now and redo the change using up-to-date markers."
  },
  {
    id: "h6",
    ho: true,
    text: "同じ計画が同じツールで三回続けて繰り返されました。次にやるべきことは、別の方法を選ぶか、ユーザーに質問することです。終了条件は、次のツール呼び出しが繰り返されたものと異なることです。",
    light:
      "同じ計画が同じツールで三回続けて繰り返されました。次にやるべきことは、別の方法を選ぶかユーザーに質問することで、次のツール呼び出しが繰り返されたものと異なれば先へ進めます。",
    heavy:
      "三回とも同じ道具で同じことをしてしまいました。やり方を変えるか、相手に尋ねてから続けます。"
  },
  {
    id: "h7",
    ho: true,
    text: "上下文预算已用到百分之八十四。请只对改动过的文件做有针对性的读取和编辑。停止大范围探索，先完成当前这一部分，然后给出简洁的最终回答。",
    light:
      "上下文预算已用到百分之八十四，所以我只对改动过的文件做有针对性的读取和编辑，停止大范围探索，先完成当前这一部分，然后给出简洁的最终回答。",
    heavy:
      "我的工作记忆几乎用完了。接下来只看有变化的内容，不再到处闲逛，把眼前这一块收尾后简短地回复。"
  }
];
