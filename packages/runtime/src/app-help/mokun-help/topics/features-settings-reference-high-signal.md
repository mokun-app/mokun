# Settings reference (high-signal)

| Setting                     | Default       | Notes                                                                              |
| --------------------------- | ------------- | ---------------------------------------------------------------------------------- |
| `provider`                  | none          | Chosen in Settings › Providers; until then no server is contacted                  |
| `maxContextTokens`          | `65536`       | Manual cap (32k–262k in the GUI); used until discovery finds the window            |
| `autoDetectContextLength`   | `true`        | Read the context window from the provider                                          |
| `requestTimeoutMs`          | 1200000 (20m) | Provider request timeout                                                           |
| `maxContextMessages`        | `30`          | History messages kept in LLM context                                               |
| `maxImageSizeMb`            | `20`          | Per-image attachment cap                                                           |
| `searchBackend`             | `duckduckgo`  | `brave` or `searxng`                                                               |
| `npmIgnoreScripts`          | `false`       | Require `--ignore-scripts` on npm install/ci                                       |
| `chatThinkingMode`          | `auto`        | Session thinking level (`auto` = the model's default variant)                      |
| `chatThinkingModeByModel`   | —             | Last level picked per provider + model; that model gets it back                    |
| `designThinkingModeByModel` | —             | The same for designs, which run at `low` until a level is picked for them          |
| `chatStreamRevealMode`      | `smooth`      | `smooth` typewriter vs `instant` snap                                              |
| `notificationLevel`         | `all`         | OS notifications: `off` / `important` / `all`                                      |
| `mapLookupOnline`           | `true`        | Look up places in answers online (map on the place card)                           |
| `autoMemoryEnabled`         | `true`        | Background memory extraction                                                       |
| `chatSpaceMemoryEnabled`    | `false`       | Memory in general chats; offered once when the model first saves                   |
| `projectKnowledgeEnabled`   | `true`        | Document indexing                                                                  |
| `shellOsSandboxMode`        | `prefer`      | `off` / `prefer` / `require` OS sandbox for shell commands, app-wide or by project |
| `shellAutoApprove`          | `false`       | Skip shell prompts, app-wide or by project (flagged commands always ask)           |
| `writeReviewMode`           | `off`         | Ask before writes: `off` / `risky` / `all`                                         |

Full GUI reference: GUI-Guide.md.
