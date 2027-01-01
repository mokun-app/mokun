/** Status prose in Spanish (display catalog). */

import { AGENT_REFUSAL_PROSE_ES } from "./agent-refusal-prose-es.js";
import { EXPORT_NOTE_PROSE_ES } from "./export-note-prose-es.js";
import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_ES: StatusProseTable = {
  ...AGENT_REFUSAL_PROSE_ES,
  ...EXPORT_NOTE_PROSE_ES,
  "error.notice": "{title}: {detail}",
  "error.stopped_by_user": "Detenido por el usuario",
  "error.title.out_of_credits": "Sin créditos",
  "error.title.rate_limited": "Demasiadas solicitudes",
  "error.title.provider_unavailable": "Proveedor no disponible",
  "error.title.provider_rejected": "El proveedor rechazó la solicitud",
  "error.title.circuit_open": "Proveedor en pausa temporal",
  "error.title.invalid_layout": "Mokun detuvo una solicitud no válida",
  "error.title.model_output_rejected": "Se rechazó la respuesta",
  "error.title.cancelled": "Solicitud cancelada",
  "error.title.malformed_sse": "La respuesta llegó dañada",
  "error.title.stream_stalled": "La respuesta dejó de llegar",
  "error.title.provider_crashed": "El modelo se detuvo de forma inesperada",
  "error.title.model_unloaded": "Modelo sin cargar",
  "error.title.context_window_too_small": "Contexto del modelo demasiado pequeño",
  "error.title.deployment_not_found": "Despliegue de Azure no encontrado",
  "error.title.local_model_failed": "No se pudo iniciar el modelo",
  "error.title.model_not_found": "Modelo no disponible",
  "error.title.chatgpt_signin": "Falta iniciar sesión en ChatGPT",
  "error.title.chatgpt_usage_limit": "Límite de uso de ChatGPT alcanzado",
  "error.title.provider_unselected": "Aún no hay un modelo configurado",
  "error.title.provider_not_set_up": "Proveedor sin configurar",
  "error.title.timeout": "La respuesta tarda demasiado",
  "error.title.auth_failed": "Error de autenticación del proveedor",
  "error.title.unreachable": "Proveedor inaccesible",
  "error.title.response_failed": "No se pudo responder",
  "error.title.request_failed": "Falló la solicitud",
  "error.title.request_preparation": "No se pudo preparar la solicitud",
  "error.detail.out_of_credits":
    "El proveedor seleccionado no tiene saldo de tokens. Recarga la cuenta y continúa.",
  "error.detail.rate_limited":
    "El proveedor está limitando las solicitudes temporalmente. Espera un momento y continúa.",
  "error.detail.server_error":
    "El proveedor tuvo un error del servidor. Inténtalo de nuevo en un momento.",
  "error.detail.http_rejected": "El proveedor rechazó la solicitud (HTTP {status}). {reason}",
  "error.detail.rejected_before_start":
    "El proveedor rechazó esta solicitud antes de empezar a generar.",
  "error.detail.circuit_open":
    "El proveedor falló repetidamente, así que Mokun pausó las solicitudes brevemente.",
  "error.detail.invalid_layout":
    "Mokun se detuvo antes de enviar una solicitud que incumple el contrato del proveedor.",
  "error.detail.model_output_rejected":
    "El proveedor rechazó la salida del modelo por no ser válida: {reason} Continúa para reintentarlo.",
  "error.detail.no_detail": "no se proporcionaron detalles.",
  "error.detail.cancelled": "La solicitud al proveedor se canceló antes de completarse.",
  "error.detail.malformed_sse":
    "El proveedor envió datos que Mokun no pudo leer. Continúa para reintentarlo.",
  "error.detail.stream_stalled":
    "El proveedor dejó de enviar la respuesta a mitad de camino. Continúa para reintentarlo.",
  "error.detail.provider_crashed":
    "El programa que ejecuta el modelo se detuvo durante la solicitud. Reinícialo y continúa.",
  "error.detail.model_unloaded":
    "Carga el modelo seleccionado en el proveedor y vuelve a intentarlo.",
  "error.detail.context_window_too_small":
    "Este modelo está cargado con un contexto de {window} tokens; Mokun necesita al menos {needed} para un chat. Vuelve a cargarlo con un contexto mayor (LM Studio: Context Length) o elige otro modelo.",
  "error.detail.deployment_not_found":
    "Usa el nombre de tu despliegue de Azure como ID del modelo (Proveedores → Azure → Despliegues), no el nombre del catálogo.",
  "error.detail.model_not_found":
    "El proveedor no ofrece el modelo seleccionado; es posible que se haya renombrado o retirado. Elige otro modelo en el selector y vuelve a enviar.",
  "error.detail.chatgpt_signin":
    "Abre Proveedores, elige ChatGPT y selecciona «Continue with ChatGPT»; luego vuelve a enviar.",
  "error.detail.chatgpt_usage_limit":
    "Revisa el límite de tu plan de ChatGPT o el definido para Mokun en «Uso», dentro de los ajustes de ChatGPT (chatgpt.com/settings/usage), y vuelve a enviar.",
  "chatgpt.signin.signed_out":
    "No iniciaste sesión en ChatGPT. Abre Proveedores, elige ChatGPT y selecciona «Continue with ChatGPT».",
  "chatgpt.signin.needs_reauth":
    "La sesión de ChatGPT caducó. Abre Proveedores, elige ChatGPT e inicia sesión de nuevo.",
  "chatgpt.signin.plan_usage_disabled":
    "El uso del plan de ChatGPT no está activado para esta sesión. Abre Proveedores, elige ChatGPT y vuelve a iniciar sesión para permitirlo.",
  "chatgpt.signin.client":
    "OpenAI rechazó el registro de Mokun en ChatGPT. Cierra sesión y vuelve a iniciar sesión.",
  "chatgpt.signin.unavailable":
    "No se pudo conectar con el servicio de inicio de sesión de OpenAI para renovar la sesión de ChatGPT. Inténtalo de nuevo en un momento.",
  "chatgpt.signin.declined": "Se rechazó el inicio de sesión en el navegador.",
  "chatgpt.signin.not_finished": "El inicio de sesión no se completó ({reason}).",
  "chatgpt.signin.timed_out": "Se agotó el tiempo de espera del inicio de sesión",
  "chatgpt.signin.cancelled": "Se canceló el inicio de sesión",
  "chatgpt.signin.no_client": "OpenAI no emitió un cliente para este registro.",
  "chatgpt.signin.other_registration":
    "OpenAI respondió para otro registro. Inicia sesión de nuevo.",
  "chatgpt.signin.no_id_token": "OpenAI no devolvió un token de ID.",
  "chatgpt.signin.other_account":
    "Esa es otra cuenta de ChatGPT. Cierra sesión primero para cambiar de cuenta.",
  "chatgpt.signin.exchange_refused":
    "Se rechazó el inicio de sesión ({detail}). OpenAI no emitió tokens para este inicio de sesión; es posible que el plan o el equipo de la cuenta no permita usar ChatGPT en otras apps.",
  "chatgpt.signin.failed": "Error al iniciar sesión: {detail}",
  "discard.steering_echo":
    "El asistente repitió texto de control de Mokun. Reintentando sin esa repetición.",
  "discard.empty_response": "El modelo devolvió una respuesta vacía. Mokun está reintentando.",
  "discard.repetition_stopped":
    "Mokun se detuvo tras una salida idéntica repetida. Prueba con una instrucción más corta o cambia de modelo.",
  "discard.repetition_retry":
    "Mokun detuvo una respuesta repetitiva y está reintentando este turno.",
  "discard.write_path":
    "Mokun detuvo una ruta de escritura no permitida a mitad de la respuesta y redirige el turno.",
  "discard.fabricated_result":
    "Mokun detuvo el turno: el modelo empezó a escribir su propio resultado de herramienta.",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "La llamada a la herramienta estaba incompleta o mal formada. Reintentando."
      : `La llamada a la herramienta estaba incompleta o mal formada (${a.tools}). Reintentando.`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "La llamada a la herramienta estaba incompleta o mal formada. Reintentando con la sintaxis de herramientas en el texto."
      : `La llamada a la herramienta estaba incompleta o mal formada (${a.tools}). Reintentando con la sintaxis de herramientas en el texto.`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "La llamada a la herramienta estaba incompleta o mal formada. Reintentando con salida estructurada de herramientas."
      : `La llamada a la herramienta estaba incompleta o mal formada (${a.tools}). Reintentando con salida estructurada de herramientas.`,
  "discard.cut_call":
    "La llamada a {tool} se cortó antes de completarse y no se ejecutó. Reintentando.",
  "discard.write_limit_artifact":
    "La escritura del archivo alcanzó el límite de tokens: reintentando con la herramienta de archivos.",
  "discard.write_limit_data":
    "La escritura del archivo alcanzó el límite de tokens: reintentando por la vía de datos estructurados.",
  "discard.write_limit_replace":
    "La escritura del archivo alcanzó el límite de tokens: reintentando leyendo y reemplazando en la ruta existente.",
  "discard.write_limit_chunked":
    "La escritura del archivo alcanzó el límite de tokens: reintentando por partes con {tools}.",
  "discard.stopped_mid_stream":
    "Detenido a mitad de la respuesta: reintentando con un enfoque corregido.",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "El proveedor rechazó la salida del modelo por no ser válida." : `El proveedor rechazó la llamada a la herramienta (${a.tools}) por ser una salida de modelo no válida.`}${a.inband === undefined ? " Reintentando." : " Reintentando con la sintaxis de herramientas en el texto."}`,
  "error.detail.provider_unselected": "Agrega un modelo para obtener respuestas.",
  "error.detail.provider_not_set_up": "Este proveedor aún no tiene una URL base.",
  "error.detail.timeout": "El proveedor tardó demasiado en responder. Continúa para reintentarlo.",
  "error.detail.auth_failed":
    "Mokun no pudo iniciar sesión en el proveedor. Revisa tu clave de API o la conexión en Ajustes › Proveedores.",
  "error.detail.provider_keys_pending":
    "Mokun aún no recibió las claves del proveedor desde el llavero. Permite que Mokun use el llavero y vuelve a enviar.",
  "error.detail.unreachable":
    "Mokun no pudo conectarse con el proveedor seleccionado. Revisa tu conexión a internet o comprueba que tu servidor local esté en ejecución.",
  "error.detail.local_model_out_of_memory":
    "Necesita más memoria de la que hay libre en este equipo. Elige una conversación más corta, una versión más pequeña del modelo o cierra otras apps, y continúa.",
  "error.detail.local_model_unsupported":
    "El motor incluido en Mokun aún no puede ejecutar este tipo de modelo. Elige otro modelo.",
  "error.detail.local_model_damaged":
    "El archivo del modelo está dañado. Elimina el modelo y descárgalo de nuevo.",
  "error.detail.local_model_missing":
    "Ya no se encuentra el archivo del modelo. Conecta el disco donde está guardado o descárgalo de nuevo.",
  "error.detail.local_model_refused_options":
    "El motor no pudo iniciarse con los ajustes de este modelo. Restablece los ajustes para expertos o vuelve al motor incluido en Mokun y continúa.",
  "error.detail.local_model_not_started":
    "El motor no se inició. Continúa para volver a intentarlo.",
  "error.detail.unreachable_local":
    "No hay nada escuchando en {host}: el servidor de modelos local no está en ejecución. Inícialo y continúa.",
  "error.detail.unreachable_host":
    "Mokun no pudo conectarse con {host}. Revisa tu conexión a internet y comprueba que el proveedor esté disponible; luego continúa.",
  "error.detail.request_failed": "Falló la solicitud al proveedor. Continúa para reintentarlo.",
  "error.detail.request_preparation": "Mokun no pudo preparar la solicitud: {reason}",
  "progress.filming_frame": "Grabando el fotograma {index} de {count}",
  "progress.encoding_gif_frame": "Codificando el fotograma GIF {index} de {count}",
  "progress.encoding_video_frame": "Codificando el fotograma de video {index} de {count}",
  "progress.encoding_mp4": "Codificando MP4",
  "progress.check.typecheck": "Comprobando tipos",
  "progress.check.eslint": "Analizando el código",
  "progress.check.python_lint": "Analizando Python",
  "progress.check.node_syntax": "Comprobando la sintaxis de los scripts",
  "progress.check.audit": "Auditando dependencias",
  "progress.check.test": "Ejecutando pruebas",
  "progress.running_named": "Ejecutando {check}",
  "progress.running_check": "Ejecutando la comprobación {check}",
  "progress.scanning_code_quality": "Analizando la calidad del código",
  "progress.checking_project_runs": "Comprobando que el proyecto se ejecuta",
  "progress.checking_script_integration": "Comprobando la integración de los scripts",
  "progress.starting_browser": "Iniciando el navegador",
  "progress.loading_model_little_memory":
    "Cargando el modelo. Va lento porque queda poca memoria libre; cierra otras apps para acelerarlo.",
  "progress.loading_page": "Cargando {page}",
  "progress.running_checks_on": (a) =>
    `Ejecutando ${a.count} ${a.count === 1 ? "comprobación" : "comprobaciones"} en ${a.page}`,
  "progress.taking_screenshot": "Tomando captura de pantalla",
  "progress.reading_scanned_pages": "Leyendo páginas escaneadas {range} de {total} (OCR) · {file}",
  "progress.transcribing": "Transcribiendo {file}",
  "progress.converting_for_transcription": "Convirtiendo {file} para transcribir",
  "progress.transcribing_percent": "Transcribiendo {file} · {percent}\u00A0%",
  "progress.summarizing": "Resumiendo {host}",
  "progress.read_pages": "Leídas {done} de {total} páginas · {host}",
  "progress.rendering_in_browser": "Renderizando {host} en el navegador",
  "progress.loading_host": "Cargando {host}",
  "progress.collecting_page": "Recopilando la página {index} de {count} · {host}",
  "progress.crawling_page":
    "Rastreando la página {index} de hasta {max} · profundidad {depth} · {host}",
  "progress.planning_queries": "Planificando las búsquedas",
  "progress.round_searching": (a) =>
    `Ronda ${a.round} · buscando «${a.query}»${Number(a.more) > 0 ? ` +${a.more} más` : ""}`,
  "progress.round_reading": (a) =>
    `Ronda ${a.round} · leyendo ${a.count} ${a.count === 1 ? "página" : "páginas"} (${a.hosts})`,
  "progress.round_coverage": (a) =>
    `Ronda ${a.round} · comprobando la cobertura (${a.count} ${a.count === 1 ? "fuente leída" : "fuentes leídas"})`,
  "progress.round_reframing": "Ronda {round} · replanteando el tema: «{reframe}»",
  "progress.cross_checking": "Contrastando afirmaciones en {count} fuentes",
  "resume.already_running": "La generación ya está en curso.",
  "resume.nothing_to_continue": "No hay ninguna generación interrumpida que continuar.",
  "resume.load_model": "Carga el modelo seleccionado antes de continuar.",
  "resume.pick_model": "Elige otro modelo en el selector antes de continuar.",
  "resume.pick_provider": "Elige un proveedor en los ajustes antes de continuar.",
  "resume.fix_azure": "Corrige el nombre del despliegue de Azure antes de continuar.",
  "resume.invalid_request": "El proveedor rechazó la solicitud por no ser válida.",
  "resume.fix_request": "Corrige la solicitud al proveedor/modelo antes de continuar.",
  "advisory.inline": "{title}: {detail}",
  "advisory.kv_title":
    "La reutilización de la caché KV es solo del {percent}\u00A0%: el historial se vuelve a precargar en cada turno",
  "advisory.kv_detail":
    "En llama-server suele deberse a tener más de un slot: la caché KV se reparte entre `--parallel N` y los turnos consecutivos caen en slots distintos. Atiende una sola conversación con `--parallel 1`. Si el archivo del modelo está en un volumen de red o externo, agrega también `--no-mmap`: paginar los pesos por la red frena la precarga.",
  "advisory.envelope_title":
    "El contexto del modelo es demasiado pequeño para los ajustes de Mokun: {over} tokens por encima de los {window} servidos ({prompt} + {completion})",
  "advisory.envelope_detail":
    "Empieza un chat nuevo, elige un modelo con más contexto o reduce el tamaño del contexto en Ajustes › Avanzado › Contexto. Mientras tanto, cada turno con herramientas pide al servidor más espacio del que tiene, así que desplaza o rechaza la solicitud y se descarta la caché KV.",
  "advisory.overshoot_title":
    "El contexto del modelo es demasiado pequeño para los ajustes de Mokun: {prompt} tokens previstos, {window} servidos",
  "advisory.overshoot_detail_lmstudio":
    "Aumenta la longitud de contexto en los ajustes de carga de LM Studio o reduce el tamaño del contexto en Ajustes › Avanzado › Contexto para que coincidan. Un modelo con más contexto también sirve.",
  "advisory.overshoot_detail_server":
    "Elige un modelo con más contexto, reduce el tamaño del contexto en Ajustes › Avanzado › Contexto a lo que se sirve, o aumenta el tamaño de contexto del servidor (llama-server `--ctx-size`).",
  "advisory.underuse_title": "Solo se usan {prompt} de {window} tokens de contexto servidos",
  "advisory.underuse_detail":
    "Aumentar el tamaño del contexto en Ajustes › Avanzado › Contexto permite que las conversaciones duren más antes de compactarse. La compactación pierde información, así que la ventana sin usar es margen desperdiciado.",
  "advisory.spec_title": "{model} admite decodificación especulativa; ahora está desactivada",
  "advisory.identity_title": "El servidor no informa del modelo solicitado {model}",
  "advisory.identity_detail":
    "El único modelo {source} activo es {observed}. Mokun no asumirá que esos ID son alias. Selecciona el ID de modelo informado o agrega una referencia explícita al modelo antes de depender de comportamientos específicos del catálogo.",
  "advisory.degraded_title": "{model} funciona con limitaciones en este endpoint",
  "advisory.degraded_detail":
    "{reasons}. Mokun sigue funcionando sin eso, pero el uso forzado de herramientas o el razonamiento pueden ser más débiles. Revisa los ajustes del proveedor o la ruta, o elige una ruta compatible.",
  "harness.rolled_back": "El harness revirtió trabajo ({subject}): {cause}",
  "harness.demoted_block": "El harness rebajó un bloqueo no verificable ({guard})",
  "error.detail.model_not_in_list":
    "«{model}» no está en la lista de modelos actual de {provider}. Elige otro modelo en el selector y vuelve a enviar.",
  "send.refused.running_elsewhere":
    "Este chat se está ejecutando en otro proceso de Mokun. Espera a que termine esa respuesta y vuelve a enviar el mensaje.",
  "plan.refused.decision": "Elige Aprobar o Pedir cambios.",
  "plan.refused.not_plan_mode": "Este chat ya no está en modo plan.",
  "plan.refused.generating": "Espera a que termine la respuesta actual.",
  "plan.refused.no_plan": "No hay ningún plan esperando aprobación.",
  "plan.refused.stale": "Un plan más reciente sustituyó a este.",
  "plan.refused.feedback_required": "Describe primero los cambios que quieres.",
  "plan.refused.not_sent": "No se pudo responder al plan. Inténtalo de nuevo.",
  "plan.refused.answered": "Este plan ya recibió una respuesta.",
  "plan.refused.no_steps": "Conserva al menos un paso del plan.",
  "import.error.unreadable": "No se pudieron leer los archivos seleccionados.",
  "import.error.unrecognized": "Mokun no puede leer este archivo de exportación.",
  "import.error.download_list":
    "Este archivo no contiene chats, solo los enlaces de descarga de Claude. Abre los enlaces en el navegador donde iniciaste sesión en Claude y luego elige aquí los archivos ZIP descargados. Los enlaces funcionan durante 24 horas.",
  "design.error.project_not_found": "No se encontró este diseño.",
  "design.error.no_pages": "Este diseño aún no tiene páginas.",
  "design.error.invalid_params": "La solicitud está incompleta.",
  "design.error.unknown_design_system": "Este sistema de diseño ya no existe.",
  "design.error.unavailable": "Esto no está disponible ahora mismo.",
  "design.error.choose_code_folder": "Elige una carpeta de código.",
  "design.error.code_folder_missing": "La carpeta de código elegida no existe.",
  "design.error.code_folder_not_a_folder": "La carpeta de código elegida no es una carpeta.",
  "design.error.code_folder_reserved":
    "Mokun guarda sus propios datos en esta carpeta. Elige una carpeta de código tuya.",
  "design.error.render_failed": "No se pudo generar la vista previa.",
  "design.error.stale":
    "Esta página cambió desde que la abriste. Vuelve a cargarla e inténtalo de nuevo.",
  "design.error.page_not_found": "No se encontró esta página.",
  "design.error.presentation_not_opened": "No se pudo abrir la presentación en Diseño: {detail}",
  "design.error.page_busy": "Espera a que el asistente termine con esta página.",
  "design.error.nothing_to_undo": "No hay nada que deshacer en esta página.",
  "design.error.nothing_to_redo": "No hay nada que rehacer en esta página.",
  "design.error.version_unavailable": "Esa versión ya no está disponible.",
  "design.error.not_a_copy": "Esta página no es una copia de otra página.",
  "design.error.source_gone": "La página de la que se copió esta ya no existe.",
  "design.error.save_failed": "No se pudo guardar el cambio.",
  "design.error.duplicate_failed": "No se pudo copiar el diseño.",
  "design.error.name_required": "Escribe un nombre.",
  "design.error.edit_no_text": "Elige un elemento con texto para cambiar.",
  "design.error.edit_not_styleable": "Este elemento no admite cambios de estilo aquí.",
  "design.error.edit_property_refused": "El modo de edición no puede cambiar «{property}».",
  "design.error.edit_value_refused":
    "«{value}» no es un valor que el modo de edición pueda escribir.",
  "design.error.edit_not_a_token": "«{name}» no es un token de diseño.",
  "design.error.edit_tweak_unknown": "«{id}» no es un ajuste de esta página.",
  "design.error.edit_tweak_value": "El valor no corresponde al ajuste «{id}».",
  "design.error.edit_text_split":
    "Este texto lo genera la página o está dividido por el marcado; pídele a Mokun que lo cambie.",
  "design.error.edit_text_changed":
    "Este texto cambió desde que lo seleccionaste; vuelve a seleccionar el elemento.",
  "design.error.edit_text_ambiguous":
    "Este texto aparece {count} veces en la página; pídele a Mokun que cambie el que quieres.",
  "design.error.system_folder_required":
    "Guarda el sistema de diseño en su propia carpeta dentro de artifacts/.",
  "design.error.add_system_failed": "No se pudo agregar el sistema de diseño.",
  "design.error.import_failed": "No se pudo importar el sistema de diseño: {detail}",
  "design.error.import_source_missing": "El elemento seleccionado ya no existe.",
  "design.error.import_unsupported":
    "Elige una carpeta, un archivo .zip, un archivo Markdown, un archivo .fig de Figma o una plantilla de PowerPoint (.pptx, .potx).",
  "design.error.import_too_many_files": "La carpeta tiene más de {count} archivos.",
  "design.error.folder_too_large": "La carpeta supera el límite de tamaño.",
  "design.error.archive_too_large": "El archivo comprimido supera el límite de tamaño.",
  "design.error.file_too_large": "{file} supera el límite de tamaño.",
  "design.error.import_no_system":
    "No se encontró ningún sistema de diseño: se esperaba design-system.json, tokens.json, DESIGN.md o README.md.",
  "design.error.import_empty": "{file} está vacío.",
  "design.error.github_url_invalid":
    "Usa la URL de un repositorio de GitHub: https://github.com/<owner>/<repo>[/tree/<branch>/<folder>].",
  "design.error.repo_too_large": "El repositorio supera el límite de tamaño.",
  "design.error.fetch_failed": "No se pudo obtener el repositorio: {detail}",
  "design.error.url_invalid": "Usa la dirección web de un sitio: https://example.com/",
  "design.error.url_refused":
    "Esta dirección no se puede abrir desde aquí: no es un sitio web público.",
  "design.error.capture_failed": "No se pudo capturar el sitio web: {detail}",
  "design.error.compare_host_unconfirmed": "Confirma que Mokun puede abrir {host}.",
  "design.error.compare_failed": "No se pudo comparar con la app en ejecución: {detail}",
  "design.error.choose_file": "Elige un archivo.",
  "design.error.too_many_brief_files": "Un mensaje admite como máximo {count} archivos.",
  "design.error.attach_failed": "No se pudo adjuntar el archivo: {detail}",
  "design.error.edit_alike_too_many":
    "Esta página tiene más de {count} elementos de este tipo: pide a Mokun que los cambie.",
  "design.error.edit_target_missing":
    "Este elemento no está en el código de la página (lo genera un script o está dentro de una parte incrustada); pídele a Mokun que lo cambie.",
  "design.error.edit_not_an_image": "Elige una imagen para cambiar.",
  "design.error.edit_image_refused":
    "Ese archivo no es una imagen que una página pueda mostrar (PNG, JPEG, WebP, GIF o AVIF).",
  "design.error.deck_not_found":
    "Esta página no tiene una presentación, así que no hay notas que editar.",
  "design.error.deck_slide_not_found":
    "Esa diapositiva ya no está en la página; recarga la presentación e inténtalo de nuevo.",
  "design.error.deck_last_slide": "Una presentación conserva al menos una diapositiva.",
  "design.error.edit_reorder_unplaceable":
    "Este elemento no se puede colocar junto al seleccionado sin cambiar el diseño de la página; pídele a Mokun que lo mueva.",
  "design.error.edit_align_unplaceable":
    "La selección no se puede alinear aquí (necesita un elemento padre flex o grid con una dirección adecuada); pídele a Mokun que la alinee.",
  "design.error.comment_no_anchor": "El comentario no tiene ningún elemento al que anclarse.",
  "design.error.comments_full":
    "Esta página ya tiene {count} comentarios; resuelve o elimina algunos primero.",
  "design.error.handoff_failed": "No se pudieron escribir los archivos para la app: {detail}",
  "design.error.request_failed": "No se pudo preparar la solicitud: {detail}",
  "design.error.send_failed": "No se pudo enviar la solicitud.",
  "design.error.nothing_to_send": "No hay comentarios que enviar.",
  "design.warning.layout_pictures_partial":
    "Solo se pudieron convertir en imágenes {count} de {total} diseños.",
  "design.warning.layout_pictures_failed":
    "Los diseños no tienen imágenes: no se pudieron generar ({detail}).",
  "design.warning.icons_unsafe": (a) =>
    a.count === 1
      ? "Se omitió 1 imagen SVG pequeña del conjunto de iconos: su archivo contiene scripts, referencias externas, estilos o elementos que no se pueden hacer seguros para una página web."
      : `Se omitieron ${a.count} imágenes SVG pequeñas del conjunto de iconos: sus archivos contienen scripts, referencias externas, estilos o elementos que no se pueden hacer seguros para una página web.`,
  "design.warning.components_capped":
    "Solo las primeras {count} de {total} diapositivas mostradas se convirtieron en componentes.",
  "design.warning.slide_not_converted":
    "La diapositiva {slide} no tiene componente: no se pudo convertir ({detail}).",
  "design.warning.component_pictures_failed":
    "Los componentes {range} no tienen imágenes: no se pudieron generar ({detail}).",
  "design.warning.component_pictures_partial":
    "{count} de {total} componentes no se pudieron convertir en imágenes.",
  "design.warning.code_components_capped":
    "Solo se incluyeron los primeros {count} de {total} componentes encontrados en el código.",
  "design.warning.code_components_described":
    "{count} de {total} componentes se describieron a partir de su código fuente y no se renderizaron: {detail}.",
  "design.warning.code_components_dropped":
    "{count} de {total} componentes se omitieron: no se renderizaron ni tienen marcado para describir ({detail}).",
  "design.warning.code_components_tailwind_config":
    "No se pudo leer por completo el tema de Tailwind (se omitió una configuración, un plugin o una hoja de v3), por lo que podrían faltar colores o utilidades personalizados.",
  "design.warning.code_components_tailwind_failed":
    "No se pudieron compilar los estilos de Tailwind, por lo que los componentes conservan solo su propio CSS: {detail}.",
  "design.warning.native_components_no_picture":
    "{count} de {total} componentes de SwiftUI tienen una recreación web, pero no una imagen de referencia del componente real: {detail}.",
  "design.warning.vector_pictures":
    "Las imágenes vectoriales EMF/WMF se conservan como recursos, pero no se pueden mostrar en una página HTML.",
  "design.warning.font_embedding_restricted":
    "El paquete incrusta {family}, pero la licencia de la fuente no permite instalarla desde un documento: no se generó ningún archivo de fuente para ella.",
  "design.warning.font_embedding_unsupported":
    "El paquete incrusta {family}, pero los datos de la fuente están comprimidos o en un formato que Mokun no puede leer: no se generó ningún archivo de fuente para ella.",
  "design.warning.figma_no_colors":
    "El archivo de Figma no declara estilos ni variables de color; los colores se tomaron de cómo los usan sus capas.",
  "design.warning.figma_fonts_missing":
    "Un archivo .fig no incluye fuentes: agrega los archivos de fuente de {families} para cargarlas.",
  "design.warning.icon_sheet_failed":
    "Algunos iconos no tienen imagen en las hojas de iconos: no se pudieron generar ({detail})."
};
