/** Condiciones de los modelos incluidos en español; el texto en inglés es el que prevalece. */

import type { SpeechTermsText } from "./speech-terms-en.js";

export const SPEECH_TERMS_ES: SpeechTermsText = {
  title: "Condiciones de los modelos incluidos",
  intro:
    "La voz de Mokun es sintética. Funciona con modelos de voz incluidos en la app: Supertonic 3 (licencia BigScience OpenRAIL-M) y, para chino, Kokoro (Apache-2.0). Al usar la lectura en voz alta o el modo de conversación aceptas no usar los modelos, ni lo que dicen:",
  restrictionsHeading: "No está permitido:",
  restrictions: [
    "de ninguna manera que infrinja una ley o un reglamento;",
    "para explotar o dañar a menores, ni intentarlo;",
    "para crear o difundir información falsa con la intención de dañar a otros;",
    "para crear o difundir datos personales que puedan usarse para dañar a una persona;",
    "para hacer pasar voz o texto por obra humana: indica que es generado por máquina allí donde se comparta o publique;",
    "para difamar, denigrar o acosar a otros;",
    "para suplantar a otros, por ejemplo con deepfakes, sin su consentimiento;",
    "para decisiones totalmente automatizadas que perjudiquen los derechos legales de una persona o creen una obligación vinculante;",
    "para discriminar o dañar a personas o grupos por su comportamiento social en línea o fuera de línea o por características personales conocidas o previstas;",
    "para aprovecharse de las vulnerabilidades de un grupo de personas, por edad o por características sociales, físicas o mentales, de forma que probablemente cause daño;",
    "para discriminar a personas o grupos por características protegidas por la ley;",
    "para dar consejos médicos o interpretar resultados médicos;",
    "en la administración de justicia, el cumplimiento de la ley o los procesos de inmigración o asilo, por ejemplo para predecir que alguien cometerá un fraude o un delito."
  ],
  closing:
    "Prevalece el texto en inglés; las traducciones son una ayuda. Las licencias completas están en los avisos de licencia de la app."
};
