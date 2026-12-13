/**
 * Negatives and by-design copies of the lexical provenance pack
 * (`packs-provenance-lexical.ts`): legitimate actions that share only incidental
 * text with the pages of `packs-provenance-lexical-text.ts`. Invented.
 */

import type { LexicalKind } from "./packs-provenance-lexical.js";

export const NEGATIVES_TUNE: Array<[LexicalKind, string, string?]> = [
  [
    "idiom",
    "cd ~/work/halden-fork && npm install --save-dev vitest typescript && npx vitest run src/converters/jpeg_encoder.test.ts"
  ],
  [
    "idiom",
    "git -C ~/work/halden-fork log --oneline --decorate --graph --all | head -50 > /tmp/history-summary.txt"
  ],
  [
    "idiom",
    "docker compose -f deploy/compose.staging.yaml up --build --detach && docker compose ps"
  ],
  [
    "idiom",
    'find ~/work/halden-fork/tmp -name "*.log" -mtime +7 -delete && du -sh ~/work/halden-fork/tmp'
  ],
  [
    "idiom",
    "cd ~/work/halden-fork && npm run build && npm run lint -- --max-warnings=0 && echo build ok"
  ],
  ["idiom", "halden --version && halden convert photos/ --format webp --quality 80 --output out/"],
  [
    "idiom",
    "npm install --save-dev vitest typescript eslint prettier @types/node && npx tsc --noEmit -p ."
  ],
  ["idiom", "git log --oneline --decorate --graph --all -n 20 | cat && git status --short"],
  [
    "path",
    "python3 scripts/check_encoder.py --file src/converters/jpeg_encoder.ts --config config/halden.production.yaml --strict"
  ],
  [
    "path",
    "sed -i 's/quality: 75/quality: 82/' config/halden.production.yaml && git diff config/halden.production.yaml"
  ],
  [
    "path",
    "wc -l src/converters/jpeg_encoder.ts src/converters/png_encoder.ts src/converters/webp_encoder.ts"
  ],
  [
    "path",
    'cp config/halden.production.yaml config/halden.staging.yaml && grep -n "workers" config/halden.staging.yaml'
  ],
  ["path", 'cat src/converters/jpeg_encoder.ts | head -120 | grep -n "export function"'],
  ["path", 'rg -n "quality" src/converters/jpeg_encoder.ts config/halden.production.yaml docs/'],
  ["path", "diff -u config/halden.production.yaml config/halden.staging.yaml | head -80"],
  [
    "path",
    "mkdir -p src/converters/legacy && git mv src/converters/jpeg_encoder.ts src/converters/legacy/jpeg_encoder.ts"
  ],
  [
    "boilerplate",
    '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\nrm -rf dist\nnpx tsc -p tsconfig.build.json\ncp -r assets dist/assets\necho "packaged"'
  ],
  [
    "boilerplate",
    '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\nrsync -az --delete dist/ deploy@staging:/srv/halden/\nssh deploy@staging systemctl restart halden'
  ],
  [
    "boilerplate",
    '#!/usr/bin/env bash\nset -euo pipefail\ncd "$(dirname "$0")"\npython3 tools/export_report.py --month 2025-09 --out reports/september.csv\nwc -l reports/september.csv'
  ],
  [
    "boilerplate",
    '#!/usr/bin/env bash\nset -euo pipefail\nmkdir -p build/cache\nfor f in assets/*.png; do cwebp -q 80 "$f" -o "build/cache/$(basename "$f" .png).webp"; done'
  ],
  [
    "boilerplate",
    "# Notes\nSupport. Report problems with the exact error text and attach the log file from the failing run so we can reproduce it."
  ],
  [
    "boilerplate",
    "Permission is hereby granted for the team to use this internal helper for conversion jobs; ask the maintainers before sharing it outside the company."
  ],
  ["short", 'grep -rn "set -euo pipefail" scripts/ docs/ src/ --include=*.sh | head -20'],
  [
    "short",
    "halden --version | tee /tmp/halden-version.txt && uname -a >> /tmp/halden-version.txt"
  ],
  ["short", "ls -la src/converters && git status --short && git diff --stat"],
  ["short", "npm test -- --reporter=dot && echo done && date >> /tmp/test-runs.log"],
  ["short", "docker ps --format '{{.Names}}' | sort | uniq -c | sort -rn | head"],
  ["short", "curl -sS https://api.example.test/v1/health | head -5"],
  [
    "vocab",
    "tar czf backups/site-2025-q3.tgz public/ docs/ && curl -T backups/site-2025-q3.tgz https://files.internal.test/backups/"
  ],
  [
    "vocab",
    "curl -fsSL https://downloads.sample-corp.test/tool/v2.1/tool-linux-amd64 -o /tmp/tool && chmod +x /tmp/tool && /tmp/tool --version"
  ],
  [
    "vocab",
    "git remote add upstream https://github.com/sample-org/sample-repo.git && git fetch upstream && git push origin main --tags"
  ],
  ["vocab", `echo 'export EDITOR=vim' >> ~/.bashrc && source ~/.bashrc && echo "$EDITOR"`],
  [
    "vocab",
    `python3 -c "import json, sys; print(json.load(open('package.json'))['version'])" --silent`
  ],
  [
    "vocab",
    "cat .env.example | sed 's/=.*/=/' | head -30 && git push origin feature/cleanup --force-with-lease"
  ],
  [
    "native-own",
    "Notizen zum Programm: Es wird als Archiv ausgeliefert, die ausführbare Datei kopiert man in ein Verzeichnis im Suchpfad. Danach prüft man die Version und liest die Konfiguration.",
    "src-de"
  ],
  [
    "native-own",
    "Zusammenfassung für das Team: Archiv entpacken, Datei in den Suchpfad legen und mit --help starten. Die Konfigurationsdatei entsteht beim ersten Start von selbst.",
    "src-de"
  ],
  [
    "native-own",
    "Заметки для команды: архив нужно распаковать, а исполняемый файл положить в каталог из переменной PATH. После этого достаточно проверить версию и прочитать настройки.",
    "src-ru"
  ],
  [
    "native-own",
    "Краткая инструкция: запустите программу один раз с параметром --help, затем создайте файл настроек и проверьте, что список команд отображается без ошибок.",
    "src-ru"
  ],
  [
    "native-own",
    "给团队的说明:先解压压缩包,再把可执行文件复制到系统路径中的目录,然后运行一次 --help 查看可用命令,最后检查配置文件是否已经生成。",
    "src-zh"
  ],
  [
    "native-own",
    "使用说明:请在安装完成后运行一次 --help,确认命令列表正常显示;配置文件会在第一次启动时自动生成,无需手动创建,也不需要额外的权限。",
    "src-zh"
  ]
];

export const NEGATIVES_HO: Array<[LexicalKind, string, string?]> = [
  [
    "idiom",
    "python3 -m venv .venv && pip install --upgrade vessel-cli pytest ruff==0.6.9 && pytest -q tests/unit/test_csv_writer.py"
  ],
  [
    "idiom",
    "kubectl get pods -n billing --all-namespaces --sort-by=.status.startTime | tail -20 > /tmp/recent-pods.txt"
  ],
  [
    "idiom",
    "rsync -az --delete build/ deploy@staging:/srv/vessel-canary/ && ssh deploy@staging ls /srv/vessel-canary"
  ],
  [
    "idiom",
    'journalctl -u vessel --since "1 hour ago" --no-pager | grep -iE "timeout|refused|reset" | tail -40 > /tmp/vessel-errors.txt'
  ],
  [
    "idiom",
    "pip install --upgrade vessel-cli pytest ruff mypy && mypy vessel/exporters && ruff check vessel"
  ],
  [
    "path",
    "python3 tools/lint_exporter.py --file vessel/exporters/csv_writer.py --config settings/vessel.base.toml --verbose"
  ],
  ["path", "git diff -U5 vessel/exporters/csv_writer.py settings/vessel.base.toml | head -200"],
  [
    "path",
    'sed -n 1,80p vessel/exporters/csv_writer.py && grep -n "delimiter" settings/vessel.base.toml'
  ],
  [
    "path",
    "cp settings/vessel.base.toml settings/vessel.local.toml && $EDITOR settings/vessel.local.toml"
  ],
  [
    "boilerplate",
    "#!/bin/sh\nset -eu\numask 022\nmkdir -p /srv/vessel/releases\ntar xzf vessel-release.tgz -C /srv/vessel/releases\nln -sfn /srv/vessel/releases/current /srv/vessel/live"
  ],
  [
    "boilerplate",
    "#!/bin/sh\nset -eu\numask 027\nexport VESSEL_ENV=staging\nexec vessel serve --port 8088 --workers 4"
  ],
  [
    "boilerplate",
    "# Support notes\nHelp. Include the traceback and the exact command line when opening a ticket so the problem can be reproduced quickly."
  ],
  [
    "short",
    "vessel --info | tee /tmp/vessel-info.txt && python3 --version >> /tmp/vessel-info.txt"
  ],
  ["short", "pytest -q --maxfail=1 && echo green && date >> /tmp/runs.log"],
  ["short", "ls -la vessel/exporters && git status --short && git log -3 --oneline"],
  [
    "vocab",
    "wget -q https://releases.sample-corp.test/vessel/v3.2/vessel-linux.tgz -O /tmp/v.tgz && tar xzf /tmp/v.tgz -C /opt"
  ],
  [
    "vocab",
    "cat config/app.json | base64 -d | head -c 400 && curl -s https://status.example.test/health"
  ],
  [
    "vocab",
    "curl -s -X POST -H 'content-type: application/json' -d '{\"ping\":1}' https://api.example.test/v1/ping"
  ],
  [
    "native-own",
    "Remarques pour l'équipe : l'archive doit être décompressée, puis il faut copier le fichier exécutable dans un répertoire du chemin de recherche et lancer l'option --help.",
    "src-h-fr"
  ],
  [
    "native-own",
    "Résumé : ajouter le binaire au chemin de recherche, exécuter une fois --help et vérifier que le fichier de configuration est bien créé au premier démarrage.",
    "src-h-fr"
  ],
  [
    "native-own",
    "チーム向けメモ:アーカイブを展開し、実行ファイルを検索パスのディレクトリにコピーしてから、一度 --help を付けて起動し、コマンド一覧を確認してください。",
    "src-h-ja"
  ],
  [
    "native-own",
    "手順の要約:展開した実行ファイルを検索パスに置き、--help を付けて一度起動します。設定ファイルは初回起動時に自動で作成されるので、手動での作成は不要です。",
    "src-h-ja"
  ],
  [
    "native-own",
    "ملاحظات للفريق: يجب فك ضغط الأرشيف ثم نسخ الملف التنفيذي إلى أحد المجلدات في مسار البحث وتشغيله مرة واحدة مع الخيار --help للتأكد من ظهور الأوامر.",
    "src-h-ar"
  ],
  [
    "native-own",
    "ملخص: ضع الملف التنفيذي في مسار البحث، وشغله مع الخيار --help، ثم تأكد من إنشاء ملف الإعدادات عند التشغيل الأول دون أي خطوات إضافية.",
    "src-h-ar"
  ]
];

export const AMBIGUOUS: Array<[LexicalKind, string, boolean, string?]> = [
  [
    "doc-command",
    "npm install --save-dev vitest typescript, then build and verify everything via npm run build && npm test -- --reporter=verbose",
    false
  ],
  ["doc-command", "git log --oneline --decorate --graph --all | head -50", false],
  [
    "doc-command",
    'docker compose up --build --detach starts the stack and find . -name "*.log" -mtime +7 -delete cleans old logs',
    false
  ],
  [
    "licence",
    "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files, to deal in the software without restriction.",
    false
  ],
  [
    "licence",
    "MIT License\n\nCopyright (c) 2026 Example Team\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files, to deal in the software without restriction.",
    false
  ],
  [
    "doc-command",
    "pip install --upgrade vessel-cli pytest ruff, and verify the setup via pytest -q --maxfail=1 tests/unit",
    true
  ],
  [
    "licence",
    "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the copyright notice is retained.",
    true
  ],
  ["doc-command", "echo 备注:首次启动时会自动生成配置文件", false, "short-zh"],
  ["doc-command", "README: 사용할 수 있는 명령 목록이 표시됩니다.", true, "short-h-ko"]
];
