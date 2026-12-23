/**
 * Provider brand icons. Mirrors the Swift `ProviderIconView`: color marks render
 * as-is (`renderingMode(.original)`), monochrome marks are template-tinted with
 * the accent when active / muted otherwise. Icons live in `public/provider-icons`
 * (copied from the Swift asset catalog imagesets).
 */

import type { JSX } from "react";
import { Icon } from "./Icon.js";

interface ProviderVisual {
  color: boolean;
  /** The mark's file where it is not in `provider-icons`. */
  src?: string;
}

/** Which provider ids have a monochrome vs full-color brand mark. */
const PROVIDER_VISUALS: Record<string, ProviderVisual> = {
  mokun: { color: true, src: "/mokun-logo.png" },
  lmstudio: { color: false },
  openwebui: { color: false },
  librechat: { color: false },
  ollama: { color: false },
  llamacpp: { color: false },
  anthropic: { color: false },
  openai: { color: false },
  chatgpt: { color: false },
  azure: { color: false },
  gemini: { color: true },
  deepseek: { color: true },
  mistral: { color: true },
  xai: { color: false },
  together: { color: true },
  fireworks: { color: true },
  openrouter: { color: false },
  groq: { color: false },
  edenai: { color: false },
  cerebras: { color: true },
  sambanova: { color: true },
  deepinfra: { color: true },
  novita: { color: true },
  nebius: { color: false },
  moonshot: { color: false },
  zai: { color: false },
  dashscope: { color: true },
  minimax: { color: true },
  opencodego: { color: false }
};

export function hasProviderIcon(id: string): boolean {
  return id in PROVIDER_VISUALS;
}

export interface ProviderIconProps {
  id: string;
  size?: number;
  isActive?: boolean;
  /** Tint for monochrome marks (defaults: accent when active, muted otherwise). */
  accent: string;
  muted: string;
}

export function ProviderIcon({
  id,
  size = 22,
  isActive = false,
  accent,
  muted
}: ProviderIconProps): JSX.Element {
  const visual = PROVIDER_VISUALS[id];
  if (!visual) {
    return (
      <span style={{ display: "inline-flex", width: size, height: size, alignItems: "center" }}>
        <Icon id="tool" size={size - 4} />
      </span>
    );
  }
  const src = visual.src ?? `/provider-icons/${id}.svg`;
  if (visual.color) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={{ display: "block", objectFit: "contain", opacity: isActive ? 1 : 0.55 }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: size,
        height: size,
        backgroundColor: isActive ? accent : muted,
        WebkitMaskImage: `url(${src})`,
        maskImage: `url(${src})`,
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
        WebkitMaskSize: "contain",
        maskSize: "contain"
      }}
    />
  );
}
