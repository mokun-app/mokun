type WireRecord = Record<string, unknown>;

/** Rewrites one wire message's display fields for `locale`; returns the same object when nothing applies. */
export type WireMessageLocalizer = (message: WireRecord, locale: string) => WireRecord;

/** Rewrites the live turn's display fields for `locale`; returns the same object when nothing applies. */
export type LiveTurnLocalizer = (liveTurn: WireRecord, locale: string) => WireRecord;
