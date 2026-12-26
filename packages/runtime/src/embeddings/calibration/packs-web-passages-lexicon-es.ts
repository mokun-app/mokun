/** Invented Spanish vocabulary and sentence frames of the web-passage pack. */

import type { PassageLexicon } from "./packs-web-passages-lexicon.js";

export const LEXICON_ES: PassageLexicon = {
  spaced: true,
  nouns: [
    "calendario",
    "presupuesto",
    "plan de mantenimiento",
    "revisión de seguridad",
    "encuesta a visitantes",
    "contrato de suministro",
    "cuadro de turnos",
    "informe de inspección",
    "solicitud de subvención",
    "norma de acceso",
    "auditoría anual",
    "curso de formación"
  ],
  entities: [
    "Muelle Marrow",
    "Depósito Quillbach",
    "Anexo Tessin",
    "Sala Aldergate",
    "Molino Norrvik",
    "Dársena Sablon",
    "Almacén Hollerbrunn",
    "Astillero Pellwick",
    "Dique Draymouth",
    "Planta Vennstedt",
    "Laboratorio Corriveau",
    "Estación Ashby",
    "Esclusa Fenwick",
    "Anexo Larkspur",
    "Puente Orrin",
    "Biblioteca Thistle",
    "Sala Wexcombe",
    "Depósito Yarrowby",
    "Dársena Brindle",
    "Taller Kestrel",
    "Clínica Mossgate",
    "Albergue Pennant",
    "Sala Rushmere",
    "Molino Sandrift"
  ],
  attributes: [
    "horario de apertura",
    "carga máxima",
    "presupuesto anual",
    "plantilla",
    "superficie útil",
    "precio de entrada",
    "intervalo de revisión",
    "capacidad de agua",
    "plazas de aparcamiento",
    "límite de ruido",
    "año de reforma",
    "potencia nominal",
    "volumen de almacenaje",
    "fecha límite de reserva",
    "tiempo de respuesta",
    "fecha de inspección"
  ],
  neutral: [
    "Sobre el {noun}, se distribuyó un documento a todos los departamentos antes de la reunión trimestral y se revisó dos veces tras los comentarios de la oficina regional.",
    "Varios miembros pidieron más claridad sobre el {noun}, pues los borradores anteriores dejaban demasiados detalles a criterio local.",
    "Se adjunta como anexo un resumen sobre el {noun}, junto con el acta del grupo de trabajo.",
    "Las ediciones anteriores sobre el {noun} siguen en el archivo y pueden diferir de la redacción actual."
  ],
  aboutEntity: [
    "{entity} salió varias veces en el debate sobre el {noun}, sobre todo por las obras previstas.",
    "Se recuerda a los visitantes de {entity} que las normas del {noun} se aplican a todos los contratistas."
  ],
  aboutAttribute: [
    "El apartado «{attribute}» se revisa cada pocos años y se publica con el {noun}.",
    "Las consultas sobre el apartado «{attribute}» deben enviarse a la oficina regional."
  ],
  mention: "Para el apartado «{attribute}» de {entity}, véase la sección siguiente.",
  fact: "Para {entity}, el apartado «{attribute}» indica: {value}.",
  goalKeywords: "{attribute} {entity}",
  goalQuestion: "¿Qué indica el apartado «{attribute}» para {entity}?",
  heading: "Sección dedicada al {noun}",
  question: "¿Dónde encuentro el {noun}?"
};
