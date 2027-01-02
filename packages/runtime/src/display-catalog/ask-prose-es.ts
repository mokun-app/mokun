/** The runtime's own questions in Spanish (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_ES: AskProseTable = {
  "ask.mcp_connect.question":
    "¿Conectar {title}?\n\nEl asistente quiere usar {title} ({subtitle}). Al conectarlo se agrega a tus conectores y se abre el navegador para iniciar sesión en {vendor}.",
  "ask.mcp_connect.approve": "Conectar",
  "ask.mcp_connect.deny": "Ahora no",
  "ask.memory_offer.question": "¿Activar la memoria para tus chats generales?",
  "ask.memory_offer.reason":
    "Mokun podrá recordar datos y preferencias a largo plazo entre los chats que no están en un proyecto. Puedes cambiarlo en Ajustes.",
  "ask.memory_offer.approve": "Activar",
  "ask.memory_offer.deny": "Ahora no",
  "ask.mcp.from_server": "[Servidor MCP: {server}] {message}",
  "ask.mcp.needs_decision": "Este servidor MCP necesita una decisión para poder continuar.",
  "ask.mcp.required": "{title} (obligatorio)",
  "ask.mcp.continue": "Continuar",
  "ask.mcp.decline": "Rechazar",
  "ask.mcp.yes": "Sí",
  "ask.mcp.no": "No",
  "ask.mcp.number": "Número",
  "ask.permission.write_outside":
    "`{tool}` quiere escribir fuera de la carpeta del proyecto (`{path}`). Necesita tu confirmación.",
  "ask.permission.read_outside":
    "`{tool}` quiere leer fuera de la carpeta del proyecto ({paths}). Necesita tu confirmación.",
  "ask.permission.read_credential":
    "`{tool}` quiere leer un archivo de credenciales ({paths}). Su contenido se enviaría al modelo. Necesita tu confirmación.",
  "ask.permission.egress_signed_in":
    "`{tool}` quiere abrir {url} usando tu sesión abierta en el navegador. Necesita tu confirmación.",
  "ask.permission.egress_probe":
    "`{tool}` quiere conectarse a {url} directamente desde Mokun, fuera de la sandbox. Necesita tu confirmación.",
  "ask.permission.refused_host":
    "{hosts} no se permitió para un comando en este chat. `{tool}` quiere abrirlo ahora.",
  "ask.permission.debug_outside_sandbox":
    "¿Iniciar `{program}` en el depurador fuera de la sandbox? El programa y cada expresión que se evalúe en él se ejecutan con todo tu acceso a este equipo.",
  "ask.permission.unsandboxed_code":
    "`{tool}` quiere ejecutar código en tu equipo, pero no hay ninguna sandbox del sistema operativo activa aquí, así que nada lo aísla. Necesita tu confirmación.",
  "ask.permission.save_project_document":
    "`{tool}` quiere guardar «{name}» ({file}) como documento del proyecto. Se mantiene en «En el contexto», así que todos los chats de este proyecto pueden encontrarlo y abrirlo, y después Mokun solo podrá leerlo, no modificarlo. Necesita tu confirmación.",
  "ask.permission.git_control_changed":
    "`{tool}` quiere ejecutar git, pero los archivos de control de git del repositorio cambiaron desde tu última aprobación ({changes}). Los hooks, los filtros y los comandos de configuración ejecutan programas en tu equipo. Necesita tu confirmación.",
  "ask.permission.publish_git_push":
    "`{tool}` quiere hacer push de la rama {branch} a {remote}. Esto publica cambios fuera de este equipo y necesita tu confirmación.",
  "ask.permission.publish_git_push_commits":
    "`{tool}` quiere hacer push de la rama {branch} a {remote}. Commits que se envían: {commits}. Esto publica cambios fuera de este equipo y necesita tu confirmación.",
  "ask.permission.publish_git_pr":
    "`{tool}` quiere abrir el pull request «{title}» en el servicio de alojamiento. Esto publica cambios fuera de este equipo y necesita tu confirmación.",
  "ask.permission.publish_mcp_write":
    "El conector no indica qué hace esta herramienta: puede enviar, publicar o modificar datos. Necesita tu aprobación.",
  "ask.permission.publish_mcp_open_world":
    "Según su conector, esta herramienta actúa fuera de este equipo: puede enviar, publicar o modificar algo allí. Necesita tu aprobación.",
  "ask.permission.publish_mcp_destructive":
    "Según su conector, esta herramienta puede eliminar o sobrescribir datos. Necesita tu aprobación.",
  "ask.permission.consent_config_write":
    "`{tool}` quiere modificar `{path}`, que configura comandos que Mokun ejecuta con tu entorno completo. Si lo apruebas, el archivo se escribirá, pero sus hooks seguirán desactivados hasta que los apruebes en la página Hooks de Mokun.",
  "ask.permission.browser_control_grant":
    "«Siempre» en este sitio también permite al agente hacer clic, escribir y ejecutar scripts en {host}.",
  "ask.permission.browser_chat_grant":
    "«Permitir» se aplica a {hosts} durante el resto de este chat.",
  "ask.permission.private_network": "acceder a un dispositivo de tu red local ({hosts}): {detail}",
  "ask.permission.leave_sandbox": "salir de la sandbox del sistema: {detail}",
  "ask.permission.shell_file_access":
    "acceso a archivos por shell (workspace_read y workspace_search son las herramientas habituales): {detail}",
  "ask.permission.untrusted_destination":
    "Mokun pregunta porque no indicaste esta dirección y no apareció en ningún resultado anterior. Si aceptas, el sitio queda permitido en este chat: {detail}",
  "ask.permission.untrusted_data_flow":
    "Mokun pregunta porque el comando reutiliza texto de páginas web o de resultados de herramientas.",
  "ask.permission.untrusted_shell_host":
    "Mokun pregunta porque el comando accede a {host}. No lo indicaste tú; solo apareció en páginas web o en resultados de herramientas.",
  "ask.permission.untrusted_shell_download_run":
    "Mokun pregunta porque el comando ejecuta un archivo descargado a partir de resultados de la web o de herramientas.",
  "ask.permission.untrusted_shell_install":
    "Mokun pregunta porque el comando instala paquetes que podrían venir de páginas web o de resultados de herramientas de este chat.",
  "ask.permission.untrusted_host_grant":
    "Si aceptas, también cubrirá los comandos posteriores de este chat que accedan al mismo host. Se seguirá preguntando para ejecutar archivos descargados, instalar paquetes o modificar archivos permanentes.",
  "ask.permission.untrusted_reuse_grant":
    "Si aceptas, en este chat también se permitirá reutilizar más texto tomado de {source} en este archivo.",
  "ask.permission.untrusted_shell_reuse_grant":
    "Si aceptas, también cubrirá los comandos posteriores de este chat que reutilicen el mismo contenido dentro de la sandbox, siempre que no inicien ninguna herramienta de red, no ejecuten archivos descargados ni mencionen instrucciones o archivos permanentes.",
  "ask.permission.untrusted_upload":
    "enviar los archivos a pesar del contenido no confiable (hay resultados de la web o de herramientas en este chat y la página podría recopilarlos): {detail}",
  "ask.permission.untrusted_standing_instruction":
    "guardar (el texto proviene de {source} y orientaría chats futuros): {detail}",
  "ask.permission.untrusted_write_instruction":
    "escribir `{path}`: el texto contiene comandos y proviene de {source}",
  "ask.permission.untrusted_write_ci":
    "escribir `{path}`: este archivo se ejecuta automáticamente en cada push y el texto proviene de {source}",
  "ask.permission.untrusted_write_hook":
    "escribir `{path}`: este archivo se ejecuta automáticamente con acciones de Git como commit o push y el texto proviene de {source}",
  "ask.permission.untrusted_write_manifest":
    "escribir `{path}`: los scripts de este archivo se ejecutan automáticamente al instalar y el texto proviene de {source}",
  "ask.permission.untrusted_write_host":
    "escribir `{path}`: el texto apunta a {host}, un sitio que tú no indicaste, y proviene de {source}",
  "ask.permission.untrusted_write_publish": "publicar (el texto proviene de {source}): {detail}",
  "ask.permission.project_instructions":
    "cambiar las instrucciones permanentes de este proyecto: {detail}",
  "ask.permission.project_instructions_replaces":
    "cambiar las instrucciones permanentes de este proyecto (reemplaza {count} caracteres): {detail}",
  "ask.permission.subjects_one": "{tool}: {path}",
  "ask.permission.subjects_many": "{tool} ({count}):\n{paths}",
  "ask.permission.subjects_more": "y {count} más",
  "ask.permission.subjects_recursive": "{detail}\nLas carpetas se eliminan con todo su contenido.",
  "ask.permission.git_commit_series": "{count} commits, en este orden:",
  "ask.permission.git_commit_paths": "hacer commit de «{message}»:\n{paths}",
  "ask.permission.git_commit_all": "hacer commit de todos los cambios: «{message}»",
  "ask.permission.git_commit_staged": "hacer commit de los cambios preparados: «{message}»",
  "ask.permission.git_push_branch": "enviar {branch} a {remote}",
  "ask.permission.git_push_current": "enviar la rama actual a {remote}",
  "ask.permission.git_pr_create": "abrir un pull request: «{title}»",
  "ask.permission.move": "mover {from} a {to}",
  "ask.permission.stdin_label": "tarea de shell {action} · {task} · {effects}",
  "ask.permission.appends_newline": "agrega salto de línea",
  "ask.permission.no_newline": "sin salto de línea",
  "ask.permission.closes_stdin": "{effect}, cierra stdin",
  "ask.permission.stdin_input": "{label}: {input}",
  "ask.permission.stdin_no_input": "{label}: sin entrada",
  "ask.browser.unknown_action": "Acción de navegador desconocida «{action}»",
  "ask.browser.no_action": "Acción de navegador sin nombre de acción",
  "ask.browser.open": "Abrir {url}",
  "ask.browser.open_no_url": "Abrir una página (sin URL: la llamada fallará)",
  "ask.browser.open_new_tab": "Abrir {url} en una pestaña nueva",
  "ask.browser.new_empty_tab": "Abrir una pestaña nueva vacía",
  "ask.browser.click": "Hacer clic en {target}",
  "ask.browser.click_no_target": "Hacer clic (sin destino válido: la llamada fallará)",
  "ask.browser.click_right": "Hacer clic derecho en {target}",
  "ask.browser.click_middle": "Hacer clic central en {target}",
  "ask.browser.click_double": "Hacer doble clic en {target}",
  "ask.browser.click_triple": "Hacer triple clic en {target}",
  "ask.browser.click_times": "{action} ({count} veces)",
  "ask.browser.click_holding": "{action}, manteniendo presionado {keys}",
  "ask.browser.hover": "Pasar el cursor por {target}",
  "ask.browser.hover_no_target": "Pasar el cursor (sin destino válido: la llamada fallará)",
  "ask.browser.drag": "Arrastrar {from} hasta {to}",
  "ask.browser.drag_no_target":
    "Arrastrar (hacen falta un origen y un destino: la llamada fallará)",
  "ask.browser.set_value": "Establecer {target} en «{text}»",
  "ask.browser.set_on": "Activar {target}",
  "ask.browser.set_off": "Desactivar {target}",
  "ask.browser.select_options": "Seleccionar {options} en {target}",
  "ask.browser.set_value_none":
    "Establecer el valor de un campo (sin campo ni valor válidos: la llamada fallará)",
  "ask.browser.find": "Buscar elementos en la página",
  "ask.browser.viewport": "Cambiar el tamaño de la vista de la página: {details}",
  "ask.browser.viewport_none":
    "Cambiar el tamaño de la vista de la página (no se indicó qué cambiar: la llamada fallará)",
  "ask.browser.batch": "Ejecutar {count} pasos del navegador en orden:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none": "Ejecutar pasos del navegador (sin pasos: la llamada fallará)",
  "ask.browser.type_no_text": "Escribir (sin texto: la llamada fallará)",
  "ask.browser.type_into": "Escribir «{text}» en {target}",
  "ask.browser.focused_field": "el campo activo",
  "ask.browser.unusable_target": "un destino no válido (la llamada fallará)",
  "ask.browser.replacing": "{action}, reemplazando su contenido",
  "ask.browser.then_enter": "{action} y luego presionar Intro",
  "ask.browser.press": "Presionar {key}",
  "ask.browser.press_no_key": "Presionar una tecla (no se indicó ninguna: la llamada fallará)",
  "ask.browser.scroll_to": "Desplazarse hasta {target}",
  "ask.browser.scroll_screen": "Desplazarse una pantalla hacia abajo",
  "ask.browser.scroll_up": "Desplazarse {px} px hacia arriba",
  "ask.browser.scroll_down": "Desplazarse {px} px hacia abajo",
  "ask.browser.scroll_up_at": "Desplazarse {px} px hacia arriba en {target}",
  "ask.browser.scroll_down_at": "Desplazarse {px} px hacia abajo en {target}",
  "ask.browser.switch_tab": "Cambiar a la pestaña {tab}",
  "ask.browser.close_tab": "Cerrar la pestaña {tab}",
  "ask.browser.switch_tab_none": "Cambiar de pestaña (no se indicó ninguna)",
  "ask.browser.close_tab_none": "Cerrar pestaña (no se indicó ninguna)",
  "ask.browser.switch_tab_missing": "Cambiar a la pestaña «{ref}» (no existe)",
  "ask.browser.close_tab_missing": "Cerrar la pestaña «{ref}» (no existe)",
  "ask.browser.tab_titled": "«{title}» ({location})",
  "ask.browser.tab_untitled": "sin título ({location})",
  "ask.browser.back": "Ir atrás",
  "ask.browser.forward": "Avanzar",
  "ask.browser.reload": "Recargar la página",
  "ask.browser.close": "Cerrar el navegador",
  "ask.browser.wait_for": "Esperar a que aparezca «{text}»",
  "ask.browser.wait_page": "Esperar a que cargue la página",
  "ask.browser.read_page": "Leer la página",
  "ask.browser.record_start": "Iniciar la grabación del flujo «{workflow}»",
  "ask.browser.record_start_no_name":
    "Iniciar la grabación de un flujo (sin nombre: la llamada fallará)",
  "ask.browser.record_stop": "Guardar el flujo grabado",
  "ask.browser.run_workflow": "Ejecutar el flujo «{workflow}»",
  "ask.browser.run_workflow_no_name": "Ejecutar un flujo (sin nombre: la llamada fallará)",
  "ask.browser.run_workflow_steps":
    "Ejecutar el flujo «{workflow}» ({count} pasos, en orden):\n{steps}",
  "ask.browser.list_workflows": "Listar los flujos guardados",
  "ask.browser.screenshot": "Tomar una captura de pantalla",
  "ask.browser.console": "Leer la consola de la página",
  "ask.browser.network": "Leer las solicitudes de red de la página",
  "ask.browser.evaluate": "Ejecutar código en la página: {code}",
  "ask.browser.evaluate_no_code":
    "Ejecutar código en la página (sin expresión: la llamada fallará)",
  "ask.browser.tabs": "Listar las pestañas abiertas",
  "ask.browser.dialog_accept": "Aceptar el diálogo de la página: «{message}»",
  "ask.browser.dialog_accept_text":
    "Aceptar el diálogo de la página «{message}» y responder «{text}»",
  "ask.browser.dialog_dismiss": "Descartar el diálogo de la página: «{message}»",
  "ask.browser.dialog_none":
    "Responder a un diálogo de la página (no hay ninguno abierto: la llamada fallará)",
  "ask.browser.dialog_no_answer":
    "Responder a un diálogo de la página (sin aceptar ni descartar: la llamada fallará)",
  "ask.browser.upload": "Subir {files} a la página",
  "ask.browser.upload_into": "Subir {files} en {target}",
  "ask.browser.upload_no_files": "Subir archivos (sin archivos: la llamada fallará)",
  "ask.browser.downloads": "Listar los archivos descargados",
  "ask.browser.pdf": "Guardar la página como PDF",
  "ask.browser.on_page": "{action}\nen {location}",
  "ask.browser.no_page": "{action}\n(todavía no hay ninguna página abierta)",
  "ask.target.element": "el elemento «{selector}»",
  "ask.target.role_named": "{role} «{name}»",
  "ask.target.role": "el elemento {role}",
  "ask.target.text": "el texto «{text}»",
  "ask.target.point": "el punto ({x}, {y})",
  "ask.target.nth": "{target} (coincidencia {n})",
  "ask.safety.secret_write": "Cuidado: este comando {reason}.",
  "ask.safety.secret_write_inside": "Cuidado: este comando {reason} (dentro del proyecto).",
  "ask.safety.secret_write_outside":
    "Cuidado: este comando {reason} (FUERA de la carpeta del proyecto).",
  "ask.safety.secret_exposure":
    "Cuidado: este comando {reason}. El valor terminaría en el contexto del modelo.",
  "ask.safety.secret_exposure_inside":
    "Cuidado: este comando {reason} (dentro del proyecto). El valor terminaría en el contexto del modelo.",
  "ask.safety.secret_exposure_outside":
    "Cuidado: este comando {reason} (FUERA de la carpeta del proyecto). El valor terminaría en el contexto del modelo.",
  "ask.safety.destructive": "DESTRUCTIVO: {reason}; no se puede deshacer.",
  "ask.safety.destructive_inside":
    "DESTRUCTIVO: {reason} dentro del proyecto; no se puede deshacer.",
  "ask.safety.destructive_outside":
    "DESTRUCTIVO: {reason} FUERA de la carpeta del proyecto; no se puede deshacer.",
  "ask.safety_reason.rm_recursive_or_forced": "borrado recursivo/forzado",
  "ask.safety_reason.rm_recursive_forced": "borrado recursivo forzado",
  "ask.safety_reason.raw_disk_write": "escritura directa en disco",
  "ask.safety_reason.filesystem_format": "formateo de un sistema de archivos",
  "ask.safety_reason.unrecoverable_overwrite": "sobrescritura irrecuperable",
  "ask.safety_reason.file_truncation": "truncado de un archivo",
  "ask.safety_reason.recursive_permission_change": "cambio recursivo de permisos",
  "ask.safety_reason.discards_uncommitted": "descarte del trabajo sin confirmar",
  "ask.safety_reason.deletes_untracked": "borrado de archivos sin seguimiento",
  "ask.safety_reason.force_push": "push forzado que sobrescribe el historial remoto",
  "ask.safety_reason.raw_device_write": "escritura directa en un dispositivo",
  "ask.safety_reason.no_preserve_root": "desactivación de la protección de la raíz",
  "ask.safety_reason.find_delete": "borrado de archivos con find -delete",
  "ask.safety_reason.docker_volume_rm": "elimina volúmenes de Docker (pérdida de datos)",
  "ask.safety_reason.docker_system_prune": "limpia recursos sin usar del sistema Docker",
  "ask.safety_reason.docker_container_remove":
    "eliminación forzada o detención de contenedores Docker",
  "ask.safety_reason.docker_compose_down_volumes": "compose down con eliminación de volúmenes",
  "ask.safety_reason.kubectl_delete": "elimina recursos de Kubernetes",
  "ask.safety_reason.sql_drop_table": "DROP TABLE elimina los datos de la tabla",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE elimina los datos de la tabla",
  "ask.safety_reason.sql_drop_database":
    "DROP DATABASE / SCHEMA elimina una base de datos completa",
  "ask.safety_reason.helm_uninstall": "desinstala un release de Helm",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB borra los datos de Redis",
  "ask.safety_reason.pipe_to_shell": "envío de contenido descargado a una shell",
  "ask.safety_reason.shell_substitution":
    "ejecución de contenido descargado mediante sustitución de shell",
  "ask.safety_reason.process_substitution":
    "ejecución de contenido descargado mediante sustitución de procesos",
  "ask.safety_reason.secret_into_file":
    "escribe en un archivo algo con forma de clave de API o token",
  "ask.safety_reason.dumps_env": "muestra las variables de entorno",
  "ask.safety_reason.prints_credential_var": "muestra una variable de entorno con credenciales",
  "ask.safety_reason.reads_credentials_file": "lee un archivo de credenciales",
  "ask.safety_reason.reads_key_file": "lee un archivo de clave o certificado",
  "ask.safety_reason.prints_access_token": "muestra un token de acceso",
  "ask.safety_reason.reads_keychain": "lee credenciales del llavero de macOS",
  "ask.safety_reason.reads_defaults": "lee secretos de archivos de preferencias (plist) de macOS",
  "ask.safety_reason.osascript":
    "usa osascript, que puede acceder al llavero, a diálogos y a la red",
  "ask.safety_reason.xattr_keychain": "lee atributos extendidos de dominios del llavero",
  "ask.safety_reason.dscl": "lee credenciales del servicio de directorio",
  "ask.safety_reason.csrutil": "consulta la configuración de integridad del sistema",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}, {rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    "El skill «{skill}» declara hooks: comandos de shell que Mokun ejecutaría en este equipo mientras el skill esté activo. {containment}",
  "ask.skill_hook.containment.sandboxed":
    "Se ejecutan dentro de la misma sandbox que los comandos de shell del agente: solo pueden escribir donde estos pueden (el proyecto, las cachés temporales y de herramientas, la carpeta de estado del skill), nunca en la copia del paquete de Mokun, y tienen el mismo acceso a la red y el mismo entorno.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "Se ejecutan dentro de la misma sandbox que los comandos de shell del agente; en Windows esa sandbox (srt-win) solo aplica su política de sesión: sin límites de escritura por comando ni ocultamiento por comando de los archivos propios de Mokun.",
  "ask.skill_hook.containment.sandbox_off":
    "La sandbox de shell está desactivada en los ajustes de Mokun, así que se ejecutan como los comandos de shell del agente: sin sandbox, con los permisos de tu usuario.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "No hay ninguna sandbox del sistema disponible en este equipo, así que se ejecutan como los comandos de shell del agente: sin sandbox, con los permisos de tu usuario.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "La sandbox de shell es obligatoria pero no está disponible en este equipo, así que no se ejecutan (ni tampoco los comandos de shell del agente).",
  "ask.skill_hook.package": "Paquete del skill: {dir}",
  "ask.skill_hook.would_run":
    "Comandos que se ejecutarían (tal como están declarados, con la carpeta del proyecto como directorio de trabajo):",
  "ask.skill_hook.hook": "Hook {n}: {trigger}:",
  "ask.skill_hook.trigger_matcher": "{event} con matcher {matcher}",
  "ask.skill_hook.trigger_tools": "{event} con matcher {matcher} → {tools}",
  "ask.hook.confirm": "Un hook de este proyecto quiere que decidas tú.",
  "ask.skill_hook.every_tool": "cualquier herramienta",
  "ask.skill_hook.mcp_prefix": "herramientas del servidor MCP {server} que empiezan con {prefix}",
  "ask.skill_hook.mcp_server": "cualquier herramienta del servidor MCP {server}",
  "ask.skill_hook.placeholders":
    "Mokun reemplaza los marcadores de ruta `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (su copia privada de este paquete, tomada cuando lo permites), `$CLAUDE_PROJECT_DIR` (este proyecto) y `$CLAUDE_PLUGIN_DATA` (la carpeta de estado del skill) por esas rutas; `$MOKUN_SKILL_ROOT` apunta a la copia.",
  "ask.skill_hook.placeholders_shown":
    "Mokun reemplaza estos marcadores de ruta en los comandos por las rutas mostradas (entrecomilladas para la shell); `$MOKUN_SKILL_ROOT` apunta a la copia:",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → la copia privada de Mokun de este paquete, tomada cuando lo permites: {path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → este proyecto: {path}",
  "ask.skill_hook.placeholder_data":
    "- `$CLAUDE_PLUGIN_DATA` → la carpeta de estado del skill: {path}",
  "ask.skill_hook.never_header":
    "No compatibles (nunca se ejecutan; se muestran acortados):\n{block}",
  "ask.skill_hook.never_more": "… y {n} más que nunca se ejecutan",
  "ask.skill_hook.approving":
    "Aprobar fija exactamente este paquete, no lo que sus comandos alcancen fuera de él. Un comando que se ejecuta en el proyecto puede ejecutar código que el agente puede cambiar: hooks y configuración de git (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, ejecutores de pruebas, linters y sus archivos de configuración, cualquier archivo del proyecto o la carpeta de estado del skill. Dentro de la sandbox ese código no puede hacer más que los propios comandos de shell del agente; sin ella, se ejecuta con los permisos de tu usuario. Permítelo solo si confías en este skill y en esos comandos.",
  "ask.skill_hook.ask_again":
    "Si el paquete cambia, Mokun volverá a preguntar. Si lo rechazas, los hooks seguirán desactivados y Mokun volverá a preguntar tras reiniciarse.",
  "ask.skill_hook.approve": "Permitir estos hooks",
  "ask.skill_hook.deny": "No ejecutarlos",
  "ask.card.title_blocked": "Esta acción está bloqueada",
  "ask.card.title_outside_write": "Escritura fuera del proyecto",
  "ask.card.title_outside_read": "Lectura fuera del proyecto",
  "ask.card.title_approval": "Se necesita aprobación",
  "ask.card.title_batch": "¿Aplicar {count} cambios?",
  "ask.card.mode_why": "Modo de aprobación: Preguntar antes de editar",
  "ask.card.refused_before": "Rechazaste un comando parecido",
  "ask.card.publishes": "Publica fuera de este equipo, en tu nombre",
  "ask.card.asks_each_time":
    "Se pregunta cada vez: esta línea escribe un archivo o ejecuta un comando dentro de otro",
  "ask.card.title_browser": "¿Permitir esta acción del navegador?",
  "ask.card.title_stdin": "¿Aprobar la entrada de la tarea de shell?",
  "ask.card.title_command": "¿Ejecutar este comando?",
  "ask.card.title_command_outside": "¿Ejecutar este comando fuera de la sandbox?",
  "ask.card.title_dry_run": "Simulación: ¿ejecutar {tool} de verdad?",
  "ask.card.dry_run_explain":
    "Es una herramienta de una app conectada; Mokun no puede saber qué cambia.",
  "ask.card.sub_agent": "Subagente {name} · {detail}",
  "ask.card.sub_agent_only": "Subagente {name}",
  "ask.card.shell_stdin": "Tarea de shell · stdin",
  "ask.card.browser": "Navegador",
  "ask.card.always": "Permitir siempre",
  "ask.card.always_named": "Permitir siempre {what}",
  "ask.card.always_scoped": "{scope}: {what}",
  "ask.card.scope_project": "En este proyecto",
  "ask.card.scope_everywhere": "En todos los proyectos",
  "ask.card.scope_general_chats": "En los chats generales",
  "ask.card.scope_opens": "{scope}, abre {label}",
  "ask.card.scope_opens_here": "{scope}, abre {label} solo aquí",
  "ask.card.group_prefix_more": "{first} y {count} más",
  "ask.card.always_path": "Todo lo que esté dentro de {folder}",
  "ask.card.always_chat": "Solo en este chat: {label}",
  "ask.card.always_chat_exact": "Este comando exacto, en este chat",
  "ask.card.help_chat_exact":
    "Permite exactamente este comando solo en este chat. No se guarda nada; termina con el chat.",
  "ask.card.always_on": "Siempre en {label}",
  "ask.card.always_widening": "Siempre en este proyecto: {label}",
  "ask.card.always_widening_general": "Siempre en los chats generales: {label}",
  "ask.card.always_downloads": "Descargar siempre en este proyecto",
  "ask.card.always_downloads_general": "Descargar siempre en chats generales",
  "ask.card.always_prefix": "Comandos que empiezan con {first}",
  "ask.card.always_prefix_more": "Comandos que empiezan con {first} y {count} más",
  "ask.card.always_program": "Todos los comandos con {programs}",
  "ask.card.always_mcp_tool": "Esta herramienta: {tool}",
  "ask.card.always_mode": "Permitir ediciones en este chat",
  "ask.card.help_path": "Permitir siempre escrituras en {folder}",
  "ask.card.help_path_read": "Permitir siempre lecturas en {folder}",
  "ask.card.help_chat":
    "Permitir {label} solo en este chat. No se guarda nada; termina con el chat.",
  "ask.card.help_on": "Permitir siempre en {label}",
  "ask.card.help_widening":
    "Los próximos comandos acceden a {label} sin preguntar, también en chats posteriores. Puedes quitar esta regla en Ajustes › Shell y seguridad.",
  "ask.card.widening_why": "Solo abre {what}; la sandbox sigue activa",
  "ask.card.help_browser":
    "Permitir siempre acciones del navegador como esta en {label}. Puedes quitar esta regla en Ajustes › Shell y seguridad.",
  "ask.card.help_browser_control":
    "Permitir siempre clics, escritura y scripts en {label}. Puedes quitar esta regla en Ajustes › Shell y seguridad.",
  "ask.card.help_prefix": "Permitir siempre: {commands}",
  "ask.card.help_program":
    "Mokun ya no pregunta por ningún comando con {programs}. Los comandos destructivos y los que acceden a credenciales siguen pidiendo confirmación.",
  "ask.card.help_mcp_tool": "Permitir siempre esta herramienta MCP",
  "ask.card.help_mode": "Cambia este chat a Aceptar ediciones",
  "ask.field.yes": "Sí",
  "ask.field.no": "No",
  "ask.field.hidden": "Oculto",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 campo más" : `${a.count} campos más`)
};
