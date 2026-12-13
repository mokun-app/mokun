/**
 * "Skills": the installed skills every run of the agent loads, as one flow of
 * chips — a removable chip per chosen skill, then the dashed "+ Add skill"
 * chip that opens the catalog the chat's skill picker lists. The runtime loads
 * them through the same activation a skill picked in a chat gets.
 */

import { useEffect, useState, type JSX } from "react";
import type { AgentSkillChoice } from "../../domain/agent-skills.js";
import { uiText } from "../../i18n/ui-text.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { AddChip } from "./AgentChips.js";

export function SkillsCard({
  mode,
  skills,
  locked,
  listSkills,
  onChange
}: {
  mode: ThemeMode;
  skills: readonly string[];
  locked: boolean;
  listSkills: () => Promise<AgentSkillChoice[] | null>;
  onChange: (skills: string[]) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [catalog, setCatalog] = useState<AgentSkillChoice[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    let current = true;
    void listSkills().then((choices) => {
      if (!current) return;
      setCatalog(choices);
      setLoaded(true);
    });
    return () => {
      current = false;
    };
  }, [listSkills]);
  const nameOf = (id: string): string => catalog?.find((entry) => entry.id === id)?.name ?? id;
  const missing = (id: string): boolean => loaded && !catalog?.some((entry) => entry.id === id);
  const offered = (catalog ?? []).filter((entry) => !skills.includes(entry.id));
  const flow = { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.skills.title")}
      subtitle={uiText("agents.skills.note")}
    >
      {skills.length > 0 || !locked ? (
        <div style={flow}>
          {skills.map((id) => (
            <Chip
              key={id}
              mode={mode}
              glyph={missing(id) ? "warning" : "lightning"}
              {...(missing(id)
                ? { tone: "warning" as const, title: uiText("agents.skills.missing") }
                : {})}
              removeLabel={uiText("agents.skills.remove", { name: nameOf(id) })}
              {...(locked
                ? {}
                : { onRemove: () => onChange(skills.filter((entry) => entry !== id)) })}
            >
              {nameOf(id)}
            </Chip>
          ))}
          {locked ? null : (
            <AddChip mode={mode} expanded={picking} onClick={() => setPicking(!picking)}>
              {uiText("agents.skills.add")}
            </AddChip>
          )}
          {!locked && picking && loaded ? (
            <div
              role="group"
              aria-label={uiText("agents.skills.add")}
              style={{ ...flow, flexBasis: "100%" }}
            >
              {offered.length === 0 ? (
                <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                  {uiText(
                    catalog === null || catalog.length === 0
                      ? "agents.skills.noneInstalled"
                      : "agents.skills.allChosen"
                  )}
                </span>
              ) : (
                offered.map((entry) => (
                  <Chip
                    key={entry.id}
                    mode={mode}
                    glyph="plus"
                    onClick={() => onChange([...skills, entry.id])}
                  >
                    {entry.name}
                  </Chip>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </SettingsPaneCard>
  );
}
