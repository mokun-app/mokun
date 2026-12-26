/** Invented English vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_EN: PassageLexicon = {
  spaced: true,
  nouns: [
    "schedule",
    "budget",
    "maintenance plan",
    "safety review",
    "visitor survey",
    "supply contract",
    "staff roster",
    "inspection report",
    "grant proposal",
    "access policy",
    "annual audit",
    "training course"
  ],
  entities: [
    "Marrow Pier",
    "Quillbach Depot",
    "Tessin Annex",
    "Aldergate Hall",
    "Norrvik Mill",
    "Sablon Quay",
    "Hollerbrunn Depot",
    "Pellwick Yard",
    "Draymouth Dock",
    "Vennstedt Plant",
    "Corriveau Lab",
    "Ashby Station",
    "Fenwick Lock",
    "Larkspur Annex",
    "Orrin Bridge",
    "Thistle Library",
    "Wexcombe Hall",
    "Yarrowby Depot",
    "Brindle Quay",
    "Kestrel Works",
    "Mossgate Clinic",
    "Pennant Lodge",
    "Rushmere Hall",
    "Sandrift Mill"
  ],
  attributes: [
    "opening hours",
    "load limit",
    "annual budget",
    "staff count",
    "floor area",
    "entry fee",
    "service interval",
    "water capacity",
    "parking spaces",
    "noise limit",
    "renovation year",
    "power rating",
    "storage volume",
    "booking deadline",
    "response time",
    "inspection date"
  ],
  neutral: [
    "The {noun} was circulated to all departments before the quarterly meeting and revised twice after comments from the regional office.",
    "Several members asked for a clearer {noun}, noting that earlier drafts left too many details to local discretion.",
    "A summary of the {noun} is attached as an appendix, together with the minutes of the working group.",
    "Earlier editions of the {noun} remain in the archive and may differ from the current wording."
  ],
  aboutEntity: [
    "The {entity} came up repeatedly in the discussion of the {noun}, mostly in connection with planned works.",
    "Visitors to the {entity} are reminded that the {noun} applies to all contractors."
  ],
  aboutAttribute: [
    "The {attribute} is reviewed every few years and published with the {noun}.",
    "Questions about the {attribute} should be sent to the regional office."
  ],
  mention: "For the {attribute} of the {entity}, see the section further below.",
  fact: "For the {entity}, the {attribute} is {value}.",
  goalKeywords: "{attribute} {entity}",
  goalQuestion: "What is the {attribute} of the {entity}?",
  heading: "Section on the {noun}",
  question: "Where can I find the {noun}?"
};
