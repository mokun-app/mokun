# Code agent (Code surface)

Code mode runs **one autonomous agent (Mokun)** — reads, edits, verifies in one loop; there is no mode picker. Review/audit intent is detected per message (`RunGoal` `change` \| `investigate`) and corrected by the model with `request_run_goal`.

| Role     | ID     | Model source                                              |
| -------- | ------ | --------------------------------------------------------- |
| **Main** | `main` | Composer model picker only (`defaultModel` + `provider`). |

The main model also reads every image — there is no separate vision model.
