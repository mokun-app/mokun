# Theme presets

Ten small ready-made palettes for a project **without** a design system, when the user wants a
quick starting look instead of choosing colors one by one. Offer two or three that fit the brief
as a choice, apply the chosen one as role defaults (`references/page-tokens.md`), and say
it is a preset the user can change. With a project design system, never use a preset — the system
wins.

Each preset has four colors; derive the missing roles (surface, border, muted text, status
colors) from them in `oklch()` and check every text pair for contrast (4.5:1 body, 3:1 large
text) — darken or lighten a preset color for text when it fails, never ship a failing pair.

| Preset            | Canvas                                                 | Ink                                 | Accent                  | Second color                               | Type                       | Fits                                |
| ----------------- | ------------------------------------------------------ | ----------------------------------- | ----------------------- | ------------------------------------------ | -------------------------- | ----------------------------------- |
| Ocean depths      | deep navy `#1A2332`                                    | cream `#F1FAEE`                     | teal `#2D8B8B`          | seafoam `#A8DADC`                          | one sans, bold headlines   | corporate, finance, consulting      |
| Sunset boulevard  | warm sand `#E9C46A` (as highlight) on cream            | deep teal `#264653`                 | burnt orange `#E76F51`  | coral `#F4A261`                            | serif headlines, sans text | creative pitches, marketing, events |
| Forest canopy     | ivory `#FAF9F6`                                        | forest green `#2D4A2B`              | sage `#7D8471`          | olive `#A4AC86`                            | serif headlines, sans text | sustainability, outdoor, wellness   |
| Modern minimalist | white `#FFFFFF`                                        | charcoal `#36454F`                  | slate `#708090`         | light grey `#D3D3D3` (dividers)            | one sans                   | tech, architecture, data            |
| Golden hour       | warm beige `#D4B896` (surfaces) on a light warm canvas | chocolate `#4A403A`                 | mustard `#F4A900`       | terracotta `#C1666B`                       | one sans                   | hospitality, food, autumn campaigns |
| Arctic frost      | crisp white `#FAFAFA`                                  | steel blue `#4A6FA5` (text: darken) | steel blue `#4A6FA5`    | ice blue `#D4E4F7`                         | one sans                   | healthcare, clean tech              |
| Desert rose       | sand `#E8D5C4`                                         | deep burgundy `#5D2E46`             | clay `#B87D6D`          | dusty rose `#D4A5A5`                       | one sans                   | fashion, beauty, interiors          |
| Tech innovation   | dark grey `#1E1E1E`                                    | white `#FFFFFF`                     | electric blue `#0066FF` | neon cyan `#00FFFF` (tiny highlights only) | one sans                   | software launches, AI, startups     |
| Botanical garden  | cream `#F5F3ED`                                        | fern green `#4A7C59` (text: darken) | marigold `#F9A620`      | terracotta `#B7472A`                       | serif headlines, sans text | food, gardens, natural products     |
| Midnight galaxy   | deep purple `#2B1E3E`                                  | lavender white `#E6E6FA`            | lavender `#A490C2`      | cosmic blue `#4A4E8F`                      | one sans                   | entertainment, gaming, nightlife    |

Type: the presets name a role, not a font file — pick freely available families that match it
(for example a grotesk in two weights, or a book serif for headlines over a neutral sans), each
with a system fallback stack.

Palettes adapted from Anthropic's theme-factory skill (Apache-2.0); see the pack's `NOTICE.md`.
