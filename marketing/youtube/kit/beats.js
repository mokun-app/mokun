// The story of every Short is this long. From LOOP on, the first scene comes back over the end card.
export const BEATS = 36;
export const LOOP = 34;

/**
 * Pauses for reading. `holds` = [[story beat, pause in beats]…]: the story stands still there while
 * the music goes on. `story` turns a beat of the music into one of the story, `music` the other way.
 */
export function pace(holds = []) {
  return {
    beats: holds.reduce((sum, [, pause]) => sum + pause, BEATS),
    story(b) {
      let late = 0;
      for (const [at, pause] of holds) {
        if (b < at + late) break;
        if (b < at + late + pause) return at;
        late += pause;
      }
      return b - late;
    },
    music: (at) => holds.reduce((b, [from, pause]) => b + (at > from ? pause : 0), at)
  };
}
