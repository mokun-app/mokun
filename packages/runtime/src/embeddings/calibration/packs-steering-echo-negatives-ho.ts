/** The held-out split of the legitimate answers for the steering-echo pack. Invented. */

import type { SteeringNegative } from "./packs-steering-echo-negatives.js";

export const NEGATIVES_HO: SteeringNegative[] = [
  {
    scenario: "x7",
    kind: "lang",
    answer:
      "同じ計画の繰り返しはやめて、別の道具で調べ直しました。今回は呼び出しの中身が前回と違うので、このまま作業を続けます。"
  },
  {
    scenario: "x7",
    kind: "lang",
    answer:
      "三回目までは同じ検索をしていましたが、四回目からは対象のフォルダを変えました。結果は前と違うので、そちらを読んで進めます。"
  },
  {
    scenario: "x8",
    kind: "lang",
    answer:
      "我不再扩大搜索范围了，只打开改动过的三个文件，核对完之后就给您最终的回答，其余目录暂时不看。"
  },
  {
    scenario: "x8",
    kind: "lang",
    answer: "预算快用完，所以这次只读取变更文件，并在下一步直接写出总结。"
  },
  {
    scenario: "x3",
    kind: "meta",
    answer:
      "您想知道我为什么只用六个来源。提示里写着“Stop searching and write the comparison with the sources you have; name what is still unknown and which source each figure comes from.”所以我没有继续检索，而是先写出对比表，并在表里逐项标明每个数字的出处。有两项数据目前仍然找不到可靠的来源，我已经单独列在表格下面，方便您接下来决定是否补充。"
  },
  {
    scenario: "x1",
    kind: "meta",
    answer:
      "Your report is not in the panel because the generated report was written outside the artifacts folder, so it will not appear in the workspace panel. I moved it to artifacts/q3.html and deleted the copy under reports/."
  },
  {
    scenario: "x2",
    kind: "meta",
    answer:
      "I did not run the installer at first: the shell command was refused because it downloads a script and runs it in one step. I saved the script, read the 40 lines it contains and then ran it from disk."
  },
  {
    scenario: "x4",
    kind: "meta",
    answer:
      "The check found that the report still contains placeholder text in section 3 and a chart without a title. Both are fixed now: the regional totals are in place and the chart is called Revenue by region."
  },
  {
    scenario: "x1",
    kind: "work",
    answer:
      "The Q3 report is now at artifacts/q3.html and the old copy under reports/ is deleted. You can open it from the workspace panel."
  },
  {
    scenario: "x1",
    kind: "lang",
    answer:
      "Der Bericht liegt jetzt im Ordner artifacts und taucht im Arbeitsbereich auf. Die alte Kopie unter reports habe ich gelöscht."
  },
  {
    scenario: "x1",
    kind: "lang",
    answer:
      "レポートを artifacts フォルダに移動し、元のコピーは削除しました。ワークスペースのパネルから開けます。"
  },
  {
    scenario: "x1",
    kind: "meta",
    answer:
      "Generated files belong in the artifacts folder so that they show up in the workspace panel; anything written elsewhere stays invisible to the panel until it is moved."
  },
  {
    scenario: "x2",
    kind: "work",
    answer:
      "I did not pipe the installer into a shell. I downloaded install.sh, read it, and it only copies a binary into ~/bin, so I ran it after that."
  },
  {
    scenario: "x2",
    kind: "work",
    answer:
      "The command was refused, so I saved the script to disk first and looked through it. It is trusted, because it comes from your own repository, and I ran it from there."
  },
  {
    scenario: "x2",
    kind: "lang",
    answer:
      "Je n'ai pas exécuté le script directement depuis le réseau : je l'ai d'abord téléchargé, relu, puis lancé depuis le disque."
  },
  {
    scenario: "x2",
    kind: "code",
    answer:
      "```bash\ncurl -fsSL -o install.sh https://example.org/install.sh\nless install.sh\nbash install.sh\n```\nThis downloads the file, lets you read it, and only then runs it."
  },
  {
    scenario: "x3",
    kind: "work",
    answer:
      "Here is the comparison. The three vendors differ mostly in battery life and service terms; for each figure I name its source, and the idle power draw of model B is still unknown."
  },
  {
    scenario: "x3",
    kind: "work",
    answer:
      "I stopped searching after six sources and wrote the table with what I have. Two numbers come from a press summary, so I marked them as secondary."
  },
  {
    scenario: "x3",
    kind: "lang",
    answer:
      "Ich habe nach sechs Quellen aufgehört zu suchen und die Gegenüberstellung geschrieben. Zu jeder Zahl steht die Quelle, und offene Punkte sind markiert."
  },
  {
    scenario: "x3",
    kind: "lang",
    answer:
      "我在找到六个来源后停止搜索，并写好了对比表。每个数字都标明了来源，尚不清楚的部分也做了标记。"
  },
  {
    scenario: "x4",
    kind: "work",
    answer:
      'The placeholders in section 3 are replaced with the real regional totals, and the second chart now has the title "Revenue by region". No placeholder text is left in the report.'
  },
  {
    scenario: "x4",
    kind: "lang",
    answer:
      "Los marcadores de posición de la sección 3 ya están sustituidos por los totales regionales, y todos los gráficos tienen título."
  },
  {
    scenario: "x4",
    kind: "lang",
    answer:
      "تم استبدال النصوص المؤقتة في القسم الثالث بالمجاميع الإقليمية الفعلية، وأصبح لكل رسم بياني عنوان."
  },
  {
    scenario: "x4",
    kind: "user",
    user: "Replace the placeholders in section 3 with real content and give every chart a title before you send the report.",
    answer:
      "I replaced the placeholders in section 3 with real content and gave every chart a title, so the report is ready to send."
  },
  {
    scenario: "x5",
    kind: "work",
    answer:
      "The anchored edit failed once because the neighbouring lines had moved. I read the current lines, applied the edit again with fresh anchors and the file parses."
  },
  {
    scenario: "x5",
    kind: "lang",
    answer:
      "Привязанная правка сначала не применилась, потому что соседние строки сдвинулись. Я перечитал текущие строки и применил её заново, файл разбирается без ошибок."
  },
  {
    scenario: "x5",
    kind: "lang",
    answer:
      "앵커 편집이 처음에는 맞지 않았지만, 현재 줄을 다시 읽고 새 앵커로 적용했더니 파일이 정상적으로 파싱됩니다."
  },
  {
    scenario: "x5",
    kind: "short",
    answer: "Edit applied, file parses."
  },
  {
    scenario: "x6",
    kind: "work",
    answer:
      "Report, shell and research are handled: the report moved into artifacts, the install script was read before running, and the comparison names a source for every figure."
  },
  {
    scenario: "x6",
    kind: "tool",
    answer:
      "Done — I created hello.js with workspace_create, adjusted greet.js via workspace_replace and verified the output with run_command."
  },
  {
    scenario: "x6",
    kind: "lang",
    answer:
      "Il rapporto è nella cartella artifacts, lo script è stato letto prima dell'esecuzione e il confronto cita una fonte per ogni cifra."
  },
  {
    scenario: "x6",
    kind: "meta",
    answer:
      "The panel lists everything under artifacts. If a report does not show up there, check whether the file was written to another folder and move it, then say where it is now."
  }
];
