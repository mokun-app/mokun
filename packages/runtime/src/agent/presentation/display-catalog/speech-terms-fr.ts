/** Conditions des modèles fournis en français ; le texte anglais fait foi. */

import type { SpeechTermsText } from "./speech-terms-en.js";

export const SPEECH_TERMS_FR: SpeechTermsText = {
  title: "Conditions des modèles fournis",
  intro:
    "La voix de Mokun est synthétique. Elle repose sur des modèles vocaux livrés avec l’app : Supertonic 3 (licence BigScience OpenRAIL-M) et, pour le chinois, Kokoro (Apache-2.0). En utilisant la lecture à voix haute ou le mode conversation, vous acceptez de ne pas utiliser les modèles, ni ce qu’ils disent :",
  restrictionsHeading: "Interdit :",
  restrictions: [
    "d’une manière qui enfreint une loi ou un règlement ;",
    "pour exploiter ou nuire à des mineurs, ou tenter de le faire ;",
    "pour créer ou diffuser de fausses informations destinées à nuire à autrui ;",
    "pour créer ou diffuser des données personnelles pouvant servir à nuire à une personne ;",
    "pour faire passer une voix ou un texte pour une œuvre humaine : indiquez qu’il est généré par une machine partout où il est partagé ou publié ;",
    "pour diffamer, dénigrer ou harceler autrui ;",
    "pour usurper l’identité d’autrui, par exemple par des deepfakes, sans son consentement ;",
    "pour des décisions entièrement automatisées qui portent atteinte aux droits d’une personne ou créent une obligation contraignante ;",
    "pour discriminer ou nuire à des personnes ou des groupes en raison de leur comportement social en ligne ou hors ligne ou de caractéristiques personnelles connues ou prévues ;",
    "pour exploiter les vulnérabilités d’un groupe de personnes, selon l’âge ou des caractéristiques sociales, physiques ou mentales, d’une façon susceptible de causer un préjudice ;",
    "pour discriminer des personnes ou des groupes en raison de caractéristiques protégées par la loi ;",
    "pour donner des conseils médicaux ou interpréter des résultats médicaux ;",
    "dans l’administration de la justice, l’application de la loi, l’immigration ou l’asile, par exemple pour prédire qu’une personne commettra une fraude ou un crime."
  ],
  closing:
    "Le texte anglais fait foi ; les traductions sont une aide. Les licences complètes figurent dans les mentions de licence de l’app."
};
