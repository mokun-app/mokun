// The cards an answer can carry besides its text: the fields every client draws.

export interface ChapterPresentation {
  title: string;
  summary?: string;
}

export interface SideTaskPresentation {
  title: string;
  /** One or two plain sentences for the card. */
  summary: string;
  /** Self-contained first message of the new session. */
  prompt: string;
  status: SideTaskStatus;
  /** The session `startSideTask` created. */
  sessionId?: string;
}

export interface EmailDraftPresentation extends EmailDraftFields {
  /** RFC 6068 `mailto:` URL for the current fields. */
  mailtoUrl: string;
  /** ms epoch of the user's last saved edit (absent = as the model drafted it). */
  editedAt?: number;
}

export interface FollowUpsPresentation {
  /** 1–4 short prompts, one line each, in the user's language. */
  suggestions: string[];
}

export interface PlacesPresentation extends Omit<PlacesFields, "places"> {
  places: PlacePresentation[];
}

export type SideTaskStatus = "offered" | "started" | "dismissed";

export interface EmailDraftFields {
  /** Addresses (or `Name <addr>`), trimmed, empties dropped. */
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  /** Markdown source as the model wrote it (clients render and edit it), `\n` newlines. */
  body: string;
}

export interface PlacesFields {
  title?: string;
  region?: string;
  places: PlaceFields[];
}

export interface PlacePresentation extends PlaceFields {
  /** What a client hands to its geocoder: name, address and the part of the region the address lacks. */
  searchQuery: string;
  appleMapsUrl: string;
  googleMapsUrl: string;
}

export interface PlaceFields {
  name: string;
  address?: string;
  note?: string;
}
