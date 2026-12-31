import type { PhraseTemplate } from "./step-prose-en.js";
import type { AgentRefusalProseKey } from "./agent-refusal-prose-en.js";

/** The handle and rule refusals in the catalog language "fr". */
export const AGENT_REFUSAL_PROSE_FR: Readonly<Record<AgentRefusalProseKey, PhraseTemplate>> = {
  "handle.error.characters":
    "Utilisez des lettres, des chiffres, - et _ ({max} caractères maximum, en commençant par une lettre ou un chiffre).",
  "handle.error.length":
    "Utilisez des lettres, des chiffres, - et _ ({max} caractères maximum, en commençant par une lettre ou un chiffre).",
  "handle.error.reserved": "Cet identifiant est réservé à un sous-agent intégré.",
  "handle.error.taken": "Une autre automatisation utilise déjà cet identifiant. Essayez @{name}.",
  "grant.error.not_a_connection": "« {name} » n’est pas une connexion de cette app",
  "grant.error.tool_not_of": "« {tool} » n’est pas un outil de « {server} »",
  "grant.error.tool_not_listed": "« {tool} » n’est pas un outil actuellement répertorié",
  "grant.error.folder_needs_path": "Un dossier doit avoir un chemin",
  "grant.error.folder_is_home": "Indiquez un dossier situé dans votre dossier personnel",
  "grant.error.folder_not_absolute": "Utilisez un chemin absolu ou commençant par ~/.",
  "grant.error.folder_too_broad":
    "Ce dossier est trop large : choisissez un sous-dossier (pas le dossier personnel, ni un disque ou un volume entier).",
  "grant.error.folder_system_folder":
    "Les dossiers système et les dossiers d’identifiants ou de données d’apps (~/.ssh, ~/Library, les réglages de Mokun) sont interdits.",
  "grant.error.folder_outside_home":
    "Les dossiers doivent se trouver dans le dossier personnel ou sur un volume monté (/Volumes, /mnt, /media ou un autre disque).",
  "grant.error.folder_hidden_folder":
    "Les dossiers commençant par un point placés directement dans le dossier personnel (~/.config) sont interdits.",
  "grant.error.not_a_website": "« {host} » n’est pas une adresse web",
  "grant.error.local_needs_port":
    "« {host} » désigne cet ordinateur : indiquez le port, par exemple {host}:5173",
  "grant.error.shared_suffix":
    "« {host} » couvre tous les sites situés en dessous : indiquez un seul site",
  "grant.error.not_public_site": "« {host} » n’est pas un site web public",
  "grant.error.command_empty": "Une règle de commande doit indiquer une commande",
  "grant.error.command_not_plain":
    "« {command} » n’est pas une commande simple : autorisez chaque commande séparément, sans redirection ni shell imbriqué",
  "grant.error.command_not_rule": "« {command} » n’est pas une règle de commande",
  "grant.error.not_a_rule": "« {rule} » n’est pas une règle d’autorisation",
  "grant.error.too_many_rules": "Une automatisation contient au maximum {max} règles",
  "grant.error.rule_too_long": "Une règle est trop longue",
  "run.error.attachment_gone": "Un fichier joint n’est plus disponible. Joignez-le à nouveau.",
  "run.error.script_attachments": "Une automatisation par script n’accepte aucune pièce jointe.",
  "run.error.script_dry_run":
    "Une automatisation par script ne peut pas être essayée en simulation.",
  "run.error.wrong_runtime":
    "Les automatisations s’exécutent dans le chat de Mokun, pas dans un projet de code.",
  "trigger.error.folder_refused": "Le dossier {folder} ne peut pas être surveillé. {reason}",
  "trigger.error.folder_unwatchable":
    "Mokun ne peut pas surveiller le dossier {folder}\u00a0: {detail}",
  "trigger.error.watch_stopped": "Mokun ne surveille plus le dossier {folder}.",
  "trigger.error.pull_request_unreachable":
    "Mokun ne peut pas lire les pull requests sur GitHub\u00a0: {detail}",
  "trigger.error.pull_request_no_project":
    "Un déclencheur de pull request ne fonctionne que dans un projet de code."
};
