/** Invented French vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_FR: PassageLexicon = {
  spaced: true,
  nouns: [
    "calendrier",
    "budget",
    "plan d'entretien",
    "examen de sécurité",
    "enquête auprès des visiteurs",
    "contrat de fourniture",
    "tableau de service",
    "rapport d'inspection",
    "demande de subvention",
    "règle d'accès",
    "audit annuel",
    "cycle de formation"
  ],
  entities: [
    "Jetée Marrow",
    "Dépôt Quillbach",
    "Annexe Tessin",
    "Halle Aldergate",
    "Moulin Norrvik",
    "Quai Sablon",
    "Entrepôt Hollerbrunn",
    "Chantier Pellwick",
    "Bassin Draymouth",
    "Usine Vennstedt",
    "Laboratoire Corriveau",
    "Gare Ashby",
    "Écluse Fenwick",
    "Annexe Larkspur",
    "Pont Orrin",
    "Bibliothèque Thistle",
    "Halle Wexcombe",
    "Dépôt Yarrowby",
    "Quai Brindle",
    "Atelier Kestrel",
    "Clinique Mossgate",
    "Pavillon Pennant",
    "Halle Rushmere",
    "Moulin Sandrift"
  ],
  attributes: [
    "horaires d'ouverture",
    "charge maximale",
    "budget annuel",
    "effectif",
    "surface au sol",
    "tarif d'entrée",
    "intervalle d'entretien",
    "capacité en eau",
    "places de stationnement",
    "seuil de bruit",
    "année de rénovation",
    "puissance nominale",
    "volume de stockage",
    "date limite de réservation",
    "délai de réponse",
    "date d'inspection"
  ],
  neutral: [
    "Concernant le {noun}, un document a été diffusé à tous les services avant la réunion trimestrielle et révisé deux fois après les remarques du bureau régional.",
    "Plusieurs membres ont demandé plus de clarté sur le {noun}, les versions précédentes laissant trop de détails à la discrétion locale.",
    "Une synthèse relative au {noun} est jointe en annexe, avec le compte rendu du groupe de travail.",
    "Les éditions antérieures concernant le {noun} restent consultables aux archives et peuvent différer de la formulation actuelle."
  ],
  aboutEntity: [
    "{entity} est revenu à plusieurs reprises dans la discussion sur le {noun}, surtout à propos de travaux prévus.",
    "Les visiteurs de {entity} sont informés que les règles du {noun} s'appliquent à tous les prestataires."
  ],
  aboutAttribute: [
    "La rubrique « {attribute} » est revue tous les quelques ans et publiée avec le {noun}.",
    "Toute question sur la rubrique « {attribute} » est à adresser au bureau régional."
  ],
  mention: "Pour la rubrique « {attribute} » de {entity}, voir la section plus bas.",
  fact: "Pour {entity}, la rubrique « {attribute} » indique : {value}.",
  goalKeywords: "{attribute} {entity}",
  goalQuestion: "Que dit la rubrique « {attribute} » pour {entity} ?",
  heading: "Section consacrée au {noun}",
  question: "Où trouver le {noun} ?"
};
