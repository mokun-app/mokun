import { renderToStaticMarkup } from "react-dom/server";

import { CompanionPetArt } from "../../tauri-gui/src/features/chat/CompanionPet.js";
import { COMPANION_POSE_LABEL } from "../../tauri-gui/src/domain/companion-pet-behavior.js";
import type { CompanionPetPose } from "../../tauri-gui/src/domain/companion-pet-behavior.js";

/** The desktop pet's markup per pose, ready to be animated by its own stylesheet. */
export const poses = (Object.keys(COMPANION_POSE_LABEL) as CompanionPetPose[]).map((pose) => ({
  pose,
  markup: renderToStaticMarkup(
    <div className={`cx-pet cx-pet--${pose}`}>
      <svg viewBox="0 0 64 64">
        <CompanionPetArt pose={pose} />
      </svg>
    </div>
  )
}));
