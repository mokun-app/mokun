import { foldLatinDiacritics } from "../utils/text-segmentation.js";
import { trimEnds, trimTrailing } from "../utils/char-trim.js";

/**
 * Slug of a project / folder name in any script: Latin diacritics fold
 * ("Café" → "cafe"), letters, marks and digits of every script stay
 * ("東京 計画" → "東京-計画"), everything else becomes "-". ASCII names keep
 * their slugs; a Japanese name no longer collapses to "".
 */
export function slugifyChatName(input: string | undefined, fallback: string): string {
  const slug = trimTrailing(
    [
      ...trimEnds(
        foldLatinDiacritics((input ?? "").trim().normalize("NFC"))
          .toLowerCase()
          .replace(/['"]/g, "")
          .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-"),
        "-"
      )
    ]
      .slice(0, 54)
      .join(""),
    "-"
  );
  return slug || fallback;
}
