import { describe, expect, it } from "vitest";

import { DYNAMICS, parseAbc, type AbcEvent } from "./abc.js";
import { keySignature } from "./abc-source.js";
import { perform } from "./perform.js";

const TUNE = `X:1
T:Lantern Walk
M:4/4
L:1/8
Q:1/4=120
K:C
V:M inst=piano role=melody
!p! C2 D2 E2 F2 | [CEG]4 z2 (3EFG | c4- c4 | !ff! G,2 !mark:river! A,2 |: A B :| !mark:end! C4 |]
V:B inst=bass gain=0.7
C,,8 | C,,8 | G,,8 | C,,8 | C,,4 C,,4 |]
`;

const voiceEvents = (events: AbcEvent[], voice: string): AbcEvent[] =>
  events.filter((e) => e.voice === voice);

describe("ABC parser", () => {
  const score = parseAbc(TUNE);
  const mel = voiceEvents(score.events, "M");

  it("reads notes with pitch, length and the dynamic in force", () => {
    expect(mel[0]).toMatchObject({ midi: 60, beat: 0, dur: 1, vel: DYNAMICS.p });
    expect(mel[1]).toMatchObject({ midi: 62, beat: 1 });
    expect(mel[3]).toMatchObject({ midi: 65, beat: 3 });
  });

  it("reads voice attributes and keeps the first voice as the melody", () => {
    expect(score.voices.M).toMatchObject({ inst: "piano", role: "melody", gain: 1 });
    expect(score.voices.B).toMatchObject({ inst: "bass", role: "accomp", gain: 0.7 });
    expect(score.order).toEqual(["M", "B"]);
  });

  it("stacks chord notes on one beat and marks the top one", () => {
    const chord = mel.filter((e) => e.beat === 4);
    expect(chord.map((e) => e.midi).sort((a, b) => a - b)).toEqual([60, 64, 67]);
    expect(chord.every((e) => e.chord === 3)).toBe(true);
    expect(chord.find((e) => e.top)?.midi).toBe(67);
  });

  it("fits a triplet of eighths into one beat", () => {
    const triplet = mel.filter((e) => [64, 65, 67].includes(e.midi) && e.beat >= 7 && e.beat < 8);
    expect(triplet).toHaveLength(3);
    for (const e of triplet) expect(e.dur).toBeCloseTo(1 / 3, 6);
    expect(triplet[2]!.beat).toBeCloseTo(7 + 2 / 3, 6);
  });

  it("joins tied notes into one", () => {
    const held = mel.filter((e) => e.midi === 72);
    expect(held).toHaveLength(1);
    expect(held[0]!.beat).toBeCloseTo(8, 6);
    expect(held[0]!.dur).toBe(4);
  });

  it("plays a bracketed repeat twice", () => {
    const rep = mel.filter((e) => e.midi === 69 || e.midi === 71).sort((a, b) => a.beat - b.beat);
    expect(rep.map((e) => e.midi)).toEqual([69, 71, 69, 71]);
    expect(rep.map((e) => e.beat)).toEqual([
      rep[0]!.beat,
      rep[0]!.beat + 0.5,
      rep[0]!.beat + 1,
      rep[0]!.beat + 1.5
    ]);
  });

  it("applies a new dynamic to the notes after it", () => {
    const low = mel.find((e) => e.midi === 55)!;
    expect(low.vel).toBe(DYNAMICS.ff);
    expect(low.vel).toBeGreaterThan(mel[0]!.vel);
  });

  it("records scene marks at their beats", () => {
    const marks = score.cues.filter((c) => c.type === "mark");
    expect(marks.map((c) => (c.type === "mark" ? c.name : ""))).toEqual(["river", "end"]);
    const river = marks[0]!.beat;
    expect(river).toBe(low(mel).beat + 1);
    expect(score.length).toBeGreaterThan(river);
  });

  it("takes the tempo from Q and the bar length from M", () => {
    expect(score.tempo[0]).toEqual({ beat: 0, qpm: 120 });
    expect(score.barLen).toBe(4);
  });
});

function low(events: AbcEvent[]): AbcEvent {
  return events.find((e) => e.midi === 55)!;
}

describe("ABC accidentals", () => {
  it("applies the key signature and holds a written accidental through the bar", () => {
    const g = parseAbc("X:1\nM:4/4\nL:1/4\nK:G\n[V:1] F F | F ^F F | =F |]");
    const midis = g.events.map((e) => e.midi);
    expect(midis).toEqual([66, 66, 66, 66, 66, 65]);
    const c = parseAbc("X:1\nM:4/4\nL:1/4\nK:C\n[V:1] ^F F | F |]");
    expect(c.events.map((e) => e.midi)).toEqual([66, 66, 65]);
  });

  it("derives sharps and flats of a key", () => {
    expect(keySignature("D")).toMatchObject({ F: 1, C: 1, G: 0 });
    expect(keySignature("Bb")).toMatchObject({ B: -1, E: -1, F: 0 });
    expect(keySignature("Am")).toMatchObject({ F: 0, G: 0 });
  });
});

describe("ABC cues, ramps and warnings", () => {
  it("collects hit, rise and edit spans as cues in beats", () => {
    const s = parseAbc(
      "X:1\nM:4/4\nL:1/4\nK:C\n[V:1] C !rise(! D E !rise)! !hit! F !stop(! G !stop)! |]"
    );
    const kinds = s.cues.map((c) => c.type);
    expect(kinds).toEqual(["rise", "hit", "stop"]);
    const rise = s.cues[0]!;
    expect(rise.type === "rise" && rise.from).toBe(1);
    expect(rise.beat).toBe(3);
  });

  it("ramps velocity toward the next dynamic over a crescendo", () => {
    const s = parseAbc(
      "X:1\nM:4/4\nL:1/4\nK:C\n[V:1] !p! !crescendo(! C D E F !crescendo)! !f! G |]"
    );
    const v = s.events.map((e) => e.vel);
    expect(v[0]).toBeCloseTo(DYNAMICS.p!, 6);
    expect(v[3]!).toBeGreaterThan(v[1]!);
    expect(v[3]!).toBeLessThan(DYNAMICS.f!);
  });

  it("warns about an unknown instrument and about voices of different length", () => {
    const s = parseAbc(
      "X:1\nM:4/4\nL:1/4\nK:C\nV:1 inst=kazoo\nC D E F | G A B c |\nV:2 inst=piano\nC |]"
    );
    expect(s.warnings.join(" ")).toContain("kazoo");
    expect(s.warnings.join(" ")).toContain("end before the longest voice");
  });

  it("terminates on a score with more repeat signs than openings", () => {
    const s = parseAbc("X:1\nM:4/4\nL:1/4\nK:C\n[V:1] |: C D :| E F :| G A :|");
    expect(s.events.length).toBeGreaterThan(0);
    expect(s.events.length).toBeLessThan(40);
  });
});

describe("fitting marks to the film", () => {
  const score = parseAbc(TUNE);

  it("puts every matched mark within a millisecond of its scene", () => {
    const perf = perform(score, { start: 0.05, align: { river: 4, end: 9.5 } });
    const marks = perf.cues.filter((c) => c.type === "mark");
    expect(marks).toHaveLength(2);
    expect(marks[0]!.at).toBeCloseTo(4, 3);
    expect(marks[1]!.at).toBeCloseTo(9.5, 3);
    expect(perf.fit?.marks.map((m) => m.name)).toEqual(["river", "end"]);
  });

  it("reports how far the tempo bent", () => {
    const perf = perform(score, { align: { river: 4, end: 20 } });
    const bend = perf.fit!.stretches[0]!.bend;
    expect(bend).toBeLessThan(-0.3);
  });

  it("plays at the written tempo when no mark has a scene", () => {
    const a = perform(score, { start: 0.05 });
    const b = perform(score, { start: 0.05, align: {} });
    expect(a.fit).toBeNull();
    expect(b.notes[0]!.t).toBeCloseTo(a.notes[0]!.t, 6);
    // 120 qpm: the second beat is half a second after the first
    const melody = a.notes.filter((n) => n.voice === "M");
    expect(melody[1]!.t - melody[0]!.t).toBeCloseTo(0.5, 1);
  });
});
