import type { PhraseTemplate } from "./step-prose-en.js";
import type { AgentRefusalProseKey } from "./agent-refusal-prose-en.js";

/** The handle and rule refusals in the catalog language "es". */
export const AGENT_REFUSAL_PROSE_ES: Readonly<Record<AgentRefusalProseKey, PhraseTemplate>> = {
  "handle.error.characters":
    "Usa letras, números, - y _ (hasta {max} caracteres, empezando por una letra o un número).",
  "handle.error.length":
    "Usa letras, números, - y _ (hasta {max} caracteres, empezando por una letra o un número).",
  "handle.error.reserved": "Este identificador está reservado para un subagente integrado.",
  "handle.error.taken": "Otra automatización ya usa este identificador. Prueba con @{name}.",
  "grant.error.not_a_connection": "«{name}» no es una conexión de esta app",
  "grant.error.tool_not_of": "«{tool}» no es una herramienta de «{server}»",
  "grant.error.tool_not_listed": "«{tool}» no es una herramienta que aparezca ahora",
  "grant.error.folder_needs_path": "Una carpeta necesita una ruta",
  "grant.error.folder_is_home": "Indica una carpeta dentro de tu carpeta personal",
  "grant.error.folder_not_absolute": "Usa una ruta absoluta o una que empiece por ~/.",
  "grant.error.folder_too_broad":
    "Esa carpeta es demasiado amplia: elige una subcarpeta (no la carpeta personal, una unidad ni un volumen en sí).",
  "grant.error.folder_system_folder":
    "Las carpetas del sistema y las de credenciales o datos de apps (~/.ssh, ~/Library, los ajustes de Mokun) están prohibidas.",
  "grant.error.folder_outside_home":
    "Las carpetas deben estar dentro de la carpeta personal o en un volumen montado (/Volumes, /mnt, /media u otra unidad).",
  "grant.error.folder_hidden_folder":
    "Las carpetas que empiezan por un punto directamente dentro de la carpeta personal (~/.config) están prohibidas.",
  "grant.error.not_a_website": "«{host}» no es una dirección web",
  "grant.error.local_needs_port": "«{host}» es este equipo: indica el puerto, como {host}:5173",
  "grant.error.shared_suffix": "«{host}» abarca todos los sitios debajo: indica un solo sitio",
  "grant.error.not_public_site": "«{host}» no es un sitio web público",
  "grant.error.command_empty": "Una regla de comando necesita un comando",
  "grant.error.command_not_plain":
    "«{command}» no es un solo comando simple: permite cada comando por separado, sin redirecciones ni shells anidados",
  "grant.error.command_not_rule": "«{command}» no es una regla de comando",
  "grant.error.not_a_rule": "«{rule}» no es una regla de permiso",
  "grant.error.too_many_rules": "Una automatización admite como máximo {max} reglas",
  "grant.error.rule_too_long": "Una regla es demasiado larga",
  "run.error.attachment_gone": "Un archivo adjunto ya no está disponible. Vuelve a adjuntarlo.",
  "run.error.script_attachments": "Una automatización de script no admite adjuntos.",
  "run.error.script_dry_run": "Una automatización de script no se puede probar con una simulación.",
  "run.error.wrong_runtime":
    "Las automatizaciones se ejecutan en el chat de Mokun, no en un proyecto de código.",
  "trigger.error.folder_refused": "No se puede vigilar la carpeta {folder}. {reason}",
  "trigger.error.folder_unwatchable": "Mokun no puede vigilar la carpeta {folder}: {detail}",
  "trigger.error.watch_stopped": "Mokun dejó de vigilar la carpeta {folder}.",
  "trigger.error.pull_request_unreachable":
    "Mokun no puede leer los pull requests en GitHub: {detail}",
  "trigger.error.pull_request_no_project":
    "Un disparador de pull requests solo funciona en un proyecto de código."
};
