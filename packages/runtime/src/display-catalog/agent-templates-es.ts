import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "es". */
export const AGENT_TEMPLATE_TEXT_ES: AgentTemplateText = {
  "morning-briefing": {
    title: "Resumen matutino",
    description: "De lunes a viernes por la mañana: un resumen breve de lo que importa hoy.",
    instruction:
      "Prepara un resumen breve para hoy. Busca en la web novedades sobre los temas que sigo, anota las tareas pendientes de mis notas y haz que todo quepa en una sola pantalla. Empieza por lo más importante."
  },
  "weekly-review": {
    title: "Borrador de revisión semanal",
    description: "Los viernes por la tarde: un borrador de lo completado y lo que sigue.",
    instruction:
      "Revisa los archivos y las notas que cambiaron esta semana y redacta una revisión semanal: lo que se hizo, lo que sigue pendiente y tres prioridades para la próxima semana. Sé objetivo y no te excedas de una página."
  },
  "page-watcher": {
    title: "Monitor de páginas",
    description: "Revisa una página web cada pocas horas y te avisa solo si algo cambió.",
    instruction:
      "Abre la página indicada abajo y compárala con lo que viste en la revisión anterior de este chat. Indica solo lo que cambió (por ejemplo, un precio nuevo, una entrada nueva o una fecha distinta). Dirección de la página: (escríbela aquí)"
  },
  "subscription-check": {
    title: "Revisión de suscripciones",
    description: "El día 1 de cada mes: revisa qué pagos recurrentes aparecen en tus documentos.",
    instruction:
      "Revisa los extractos bancarios y las facturas de este proyecto y haz una lista de cada pago recurrente: nombre, importe y frecuencia. Señala todo lo que sea nuevo o más caro que el mes pasado."
  },
  flashcards: {
    title: "Tarjetas de estudio desde tus notas",
    description:
      "Convierte las notas nuevas o modificadas de una carpeta en tarjetas de pregunta y respuesta.",
    instruction:
      "Lee las notas nuevas indicadas abajo y crea tarjetas de estudio: una pregunta y una respuesta corta por tarjeta, en un archivo Markdown con el nombre de la nota dentro de la biblioteca del proyecto (library/). Omite lo que sea solo una lista de enlaces."
  },
  "overnight-research": {
    title: "Investigación nocturna",
    description: "Investiga un tema mientras duermes y te deja un resumen listo para la mañana.",
    instruction:
      "Investiga a fondo el tema indicado abajo con búsquedas web, compara al menos tres fuentes independientes y redacta un resumen con la lista de fuentes. Señala con claridad qué datos son inciertos. Tema: (escríbelo aquí)"
  },
  "disk-backup-check": {
    title: "Revisión de disco y copias de seguridad",
    description: "Todos los días: avisa si queda poco espacio o si la última copia es antigua.",
    instruction:
      "Comprueba con df el espacio libre del disco principal y, si mis notas indican una carpeta de copias de seguridad, la antigüedad de su archivo más reciente. Avisa solo si queda menos del 15\u00A0% libre o si la copia más reciente tiene más de siete días."
  },
  "invoice-sorter": {
    title: "Clasificador de facturas",
    description:
      "Archivos PDF nuevos en una carpeta: anota las facturas en una nota y deja el resto intacto.",
    instruction:
      "Revisa cada PDF nuevo indicado abajo. Si es una factura, agrega una línea a la nota «Facturas» en la biblioteca del proyecto (library/): fecha, proveedor, importe y nombre del archivo. No renombres ni muevas ningún archivo; deja los demás donde están y no los menciones."
  },
  "scan-to-archive": {
    title: "Escaneos a archivo con búsqueda",
    description:
      "Lee los escaneos nuevos con reconocimiento de texto y los guarda como notas con búsqueda de texto.",
    instruction:
      "Lee cada escaneo nuevo indicado abajo con workspace_read, que reconoce el texto de la imagen. Guarda su texto como nota Markdown en una carpeta «Archivo» dentro de la biblioteca del proyecto (library/Archivo/), con un nombre basado en su contenido (fecha, remitente y asunto). No muevas ni renombres el escaneo. Enumera en una línea cada archivo guardado."
  },
  "voice-memo-tasks": {
    title: "Notas de voz a tareas",
    description: "Transcribe las notas de voz nuevas y las convierte en una lista de tareas.",
    instruction:
      "Lee cada nota de voz nueva indicada abajo con workspace_read, que transcribe el audio, y extrae todas las tareas y compromisos. Escríbelos como lista de verificación con la fecha de la nota y conserva mis propias palabras siempre que sea posible."
  },
  "error-screenshot": {
    title: "Diagnóstico desde capturas de error",
    description:
      "Analiza cada captura nueva con un error para indicar la causa probable y una primera solución.",
    instruction:
      "Revisa cada captura nueva indicada abajo. Si muestra un mensaje de error, léelo, indica la causa más probable y sugiere la primera solución que conviene probar. Si muestra otra cosa, no la menciones."
  },
  "contract-deadlines": {
    title: "Plazos de contratos",
    description:
      "Revisa los contratos nuevos para detectar plazos de preaviso, renovaciones y fechas límite.",
    instruction:
      "Lee cada contrato nuevo indicado abajo y extrae las partes, la fecha de inicio, el plazo de preaviso, las renovaciones automáticas y todas las fechas límite. Agrega las fechas a una lista de plazos en la biblioteca del proyecto (library/) y destaca todo lo que venza en los próximos 60 días."
  },
  "photo-renamer": {
    title: "Lista de nombres para fotos",
    description:
      "Propone un nombre con fecha para las fotos nuevas exportadas, sin mover ni renombrar los archivos.",
    instruction:
      "Para cada foto nueva indicada abajo, obtén su fecha y hora de captura y propón un nombre con el formato año-mes-día_hora-minuto y la extensión original. Agrega los pares de nombre anterior y nuevo a una lista «Fotos» en la biblioteca del proyecto (library/). No renombres ni muevas ninguna foto."
  },
  textprofi: {
    title: "Corrector de estilo",
    description: "Pule cualquier texto que le pases: más claro, más breve y con tu mismo tono.",
    instruction:
      "Mejora el texto que te doy. Corrige la ortografía y la gramática, hazlo más claro y más breve, y conserva mi tono y el idioma original. Devuelve solo el texto mejorado seguido de una lista breve con los cambios realizados."
  },
  translator: {
    title: "Traductor con glosario",
    description: "Traduce textos respetando tus términos desde un archivo de glosario.",
    instruction:
      "Traduce el texto que te doy al idioma que te indique. Si el proyecto tiene un archivo llamado glossary.md, usa sus términos exactamente como aparecen. Deja sin cambios los nombres, los números y el formato, y señala cualquier término sobre el que tengas dudas."
  },
  "meeting-notes": {
    title: "Notas de reunión a tareas y seguimiento",
    description:
      "Convierte notas de reunión sin pulir en decisiones, tareas con responsable y un borrador de correo de seguimiento.",
    instruction:
      "Convierte las notas de reunión que te doy en tres partes: decisiones, tareas con responsable y fecha límite, y un borrador breve de correo de seguimiento para los asistentes. Marca lo que no esté claro como pregunta en lugar de adivinar."
  },
  "code-reviewer": {
    title: "Revisor de código",
    description: "Revisa tus últimos cambios para detectar errores, riesgos y pruebas faltantes.",
    instruction:
      "Revisa con git diff los cambios sin confirmar del proyecto. Busca errores, supuestos arriesgados, falta de manejo de errores y pruebas faltantes. Ordena los hallazgos por gravedad indicando archivo y línea, y dilo con claridad si no encuentras nada."
  },
  "reply-draft": {
    title: "Borrador de respuesta",
    description: "Pega un mensaje y recibe una respuesta lista para enviar con tu tono.",
    instruction:
      "Redacta una respuesta al mensaje que pego. Ajústate al tono del mensaje y a mi estilo habitual, responde todas las preguntas que contenga y sé breve. Si necesitas una decisión mía, resúmela en una sola frase al final."
  },
  "reminder-summary": {
    title: "Recordatorio con resumen",
    description:
      "Una sola vez, a la hora que elijas: te lo recuerda y resume lo que necesitas saber.",
    instruction:
      "Recuérdame el tema indicado abajo a la hora programada. Resume en cinco líneas lo que necesito saber usando las notas del proyecto y, si hace falta, una búsqueda web, e indica la siguiente acción. Tema: (escríbelo aquí)"
  }
};
