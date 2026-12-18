/** The runtime's own questions in French (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_FR: AskProseTable = {
  "ask.mcp_connect.question":
    "Connecter {title}\u202f?\n\nL’agent souhaite utiliser {title} ({subtitle}). La connexion l’ajoute à vos connecteurs et ouvre votre navigateur pour vous connecter à {vendor}.",
  "ask.mcp_connect.approve": "Connecter",
  "ask.mcp_connect.deny": "Plus tard",
  "ask.memory_offer.question": "Activer la mémoire pour vos chats généraux ?",
  "ask.memory_offer.reason":
    "Mokun pourra alors retenir des faits et des préférences durables d’un chat à l’autre, hors projet. Vous pouvez le modifier dans Paramètres.",
  "ask.memory_offer.approve": "Activer",
  "ask.memory_offer.deny": "Plus tard",
  "ask.mcp.from_server": "[Serveur MCP\u00a0: {server}] {message}",
  "ask.mcp.needs_decision": "Ce serveur MCP a besoin d’une décision pour continuer.",
  "ask.mcp.required": "{title} (obligatoire)",
  "ask.mcp.continue": "Continuer",
  "ask.mcp.decline": "Refuser",
  "ask.mcp.yes": "Oui",
  "ask.mcp.no": "Non",
  "ask.mcp.number": "Nombre",
  "ask.permission.write_outside":
    "`{tool}` veut écrire en dehors du dossier du projet (`{path}`). Cela nécessite votre confirmation.",
  "ask.permission.read_outside":
    "`{tool}` veut lire en dehors du dossier du projet ({paths}). Cela nécessite votre confirmation.",
  "ask.permission.read_credential":
    "`{tool}` veut lire un fichier d’identifiants ({paths}). Son contenu parviendrait au modèle. Cela nécessite votre confirmation.",
  "ask.permission.egress_signed_in":
    "`{tool}` veut ouvrir {url} avec l’état connecté de votre navigateur. Cela nécessite votre confirmation.",
  "ask.permission.egress_probe":
    "`{tool}` veut contacter {url} depuis Mokun lui-même, en dehors du bac à sable. Cela nécessite votre confirmation.",
  "ask.permission.unsandboxed_code":
    "`{tool}` veut exécuter du code sur votre machine, mais aucun bac à sable du système n’est actif ici, rien ne le contient. Cela nécessite votre confirmation.",
  "ask.permission.save_project_document":
    "`{tool}` veut enregistrer « {name} » ({file}) comme document du projet. Il est conservé Dans le contexte, donc tous les chats de ce projet peuvent le trouver et l’ouvrir, et ensuite Mokun pourra seulement le lire, pas le modifier. Cela nécessite votre confirmation.",
  "ask.permission.git_control_changed":
    "`{tool}` veut exécuter git, mais les fichiers de contrôle git du dépôt ont changé depuis votre dernière approbation ({changes}). Les hooks, les filtres et les commandes de la configuration exécutent des programmes sur votre machine. Cela nécessite votre confirmation.",
  "ask.permission.publish_git_push":
    "`{tool}` veut pousser la branche {branch} vers {remote}. Cela publie en dehors de cet ordinateur et nécessite votre confirmation.",
  "ask.permission.publish_git_pr":
    "`{tool}` veut ouvrir une pull request « {title} » sur le service d’hébergement. Cela publie en dehors de cet ordinateur et nécessite votre confirmation.",
  "ask.permission.publish_mcp_write":
    "Le connecteur n’indique pas ce que fait cet outil : il peut envoyer, publier ou modifier quelque chose. Cela nécessite votre approbation.",
  "ask.permission.publish_mcp_open_world":
    "Selon son connecteur, cet outil agit au-delà de cet ordinateur : il peut y envoyer, publier ou modifier quelque chose. Cela nécessite votre approbation.",
  "ask.permission.publish_mcp_destructive":
    "Selon son connecteur, cet outil peut supprimer ou écraser des données. Cela nécessite votre approbation à chaque fois.",
  "ask.permission.consent_config_write":
    "`{tool}` veut modifier `{path}`, qui configure des commandes que Mokun exécute avec tout votre environnement. L’approbation permet d’écrire le fichier\u202f; ses hooks restent désactivés jusqu’à ce que vous les approuviez dans les réglages des hooks du projet de Mokun.",
  "ask.permission.browser_control_grant":
    "«\u202fToujours\u202f» sur ce site autorise aussi l’agent à cliquer, saisir du texte et exécuter des scripts sur {host}.",
  "ask.permission.browser_chat_grant":
    "«\u202fAutoriser\u202f» vaut pour {hosts} pendant le reste de cette discussion.",
  "ask.permission.private_network":
    "accéder à un appareil de votre réseau local ({hosts})\u00a0: {detail}",
  "ask.permission.leave_sandbox": "quitter le bac à sable du système\u00a0: {detail}",
  "ask.permission.sandbox_widening_grant":
    "Une exécution précédente de ce programme a échoué, car le bac à sable garde {what} fermé. L’autoriser n’ouvre que {what} pour ce projet, y compris dans les chats suivants, et le bac à sable reste actif.",
  "ask.permission.shell_file_access":
    "accès fichier via le shell — workspace_read / workspace_search sont les outils habituels\u00a0: {detail}",
  "ask.permission.untrusted_destination":
    "autoriser l’accès à ce site pour ce chat — vous ne l’avez pas indiqué et il n’apparaît dans aucun résultat précédent\u00a0: {detail}",
  "ask.permission.untrusted_data_flow":
    "exécuter malgré un contenu non fiable — l’action réutilise du texte du web ou de résultats d’outils\u00a0: {detail}",
  "ask.permission.untrusted_shell_host":
    "exécuter — la commande accède à {host}, qui n’apparaît que dans des résultats du web ou d’outils et que vous n’avez pas indiqué\u00a0: {detail}",
  "ask.permission.untrusted_shell_download_run":
    "exécuter — la commande lance un fichier téléchargé à partir de résultats du web ou d’outils\u00a0: {detail}",
  "ask.permission.untrusted_shell_install":
    "exécuter — la commande installe des paquets alors que des résultats du web ou d’outils sont dans ce chat et peuvent les avoir indiqués\u00a0: {detail}",
  "ask.permission.untrusted_host_grant":
    "Un oui vaut aussi pour les commandes ultérieures de ce chat qui accèdent au même hôte. L’exécution de fichiers téléchargés, l’installation de paquets et les fichiers permanents restent soumis à confirmation.",
  "ask.permission.untrusted_reuse_grant":
    "Un oui vaut, dans ce chat, pour d’autres reprises depuis {source} dans ce fichier.",
  "ask.permission.untrusted_shell_reuse_grant":
    "Un oui vaut aussi pour les commandes ultérieures de ce chat qui réutilisent le même contenu dans le bac à sable, tant qu’elles ne lancent aucun outil réseau, n’exécutent aucun fichier téléchargé et ne nomment aucune instruction ni aucun fichier permanent.",
  "ask.permission.untrusted_upload":
    "envoyer les fichiers malgré un contenu non fiable — des résultats du web ou d’outils sont dans ce chat et la page pourrait les récupérer : {detail}",
  "ask.permission.untrusted_standing_instruction":
    "enregistrer — le texte est repris depuis {source} et guiderait les prochains chats : {detail}",
  "ask.permission.untrusted_write_instruction":
    "écrire `{path}` — le texte contient des commandes et est repris depuis {source}",
  "ask.permission.untrusted_write_ci":
    "écrire `{path}` — ce fichier s’exécute automatiquement à chaque push, et le texte est repris depuis {source}",
  "ask.permission.untrusted_write_hook":
    "écrire `{path}` — ce fichier s’exécute automatiquement lors d’actions Git comme un commit ou un push, et le texte est repris depuis {source}",
  "ask.permission.untrusted_write_manifest":
    "écrire `{path}` — les scripts de ce fichier s’exécutent automatiquement à l’installation, et le texte est repris depuis {source}",
  "ask.permission.untrusted_write_host":
    "écrire `{path}` — le texte renvoie vers {host}, un site que vous n’avez pas indiqué, et il est repris depuis {source}",
  "ask.permission.untrusted_write_publish":
    "publier — le texte est repris depuis {source} : {detail}",
  "ask.permission.project_instructions":
    "modifier les instructions permanentes de ce projet\u00a0: {detail}",
  "ask.permission.project_instructions_replaces":
    "modifier les instructions permanentes de ce projet (remplace {count} caractères)\u00a0: {detail}",
  "ask.permission.subjects_one": "{tool}\u00a0: {path}",
  "ask.permission.subjects_many": "{tool} ({count})\u00a0:\n{paths}",
  "ask.permission.subjects_more": "et {count} autres",
  "ask.permission.subjects_recursive":
    "{detail}\nLes dossiers sont supprimés avec tout leur contenu.",
  "ask.permission.git_commit_paths": "committer «\u00a0{message}\u00a0»\u00a0:\n{paths}",
  "ask.permission.git_commit_all":
    "committer toutes les modifications\u00a0: «\u00a0{message}\u00a0»",
  "ask.permission.git_commit_staged":
    "committer les modifications indexées\u00a0: «\u00a0{message}\u00a0»",
  "ask.permission.git_push_branch": "pousser {branch} vers {remote}",
  "ask.permission.git_push_current": "pousser la branche actuelle vers {remote}",
  "ask.permission.git_pr_create": "ouvrir une pull request\u00a0: «\u00a0{title}\u00a0»",
  "ask.permission.move": "déplacer {from} vers {to}",
  "ask.permission.stdin_label": "tâche shell {action} · {task} · {effects}",
  "ask.permission.appends_newline": "ajoute un saut de ligne",
  "ask.permission.no_newline": "sans saut de ligne",
  "ask.permission.closes_stdin": "{effect}, ferme stdin",
  "ask.permission.stdin_input": "{label}\u00a0: {input}",
  "ask.permission.stdin_no_input": "{label}\u00a0: aucune saisie",
  "ask.browser.unknown_action": "Action de navigateur inconnue «\u202f{action}\u202f»",
  "ask.browser.no_action": "Action de navigateur sans nom d’action",
  "ask.browser.open": "Ouvrir {url}",
  "ask.browser.open_no_url": "Ouvrir une page (aucune URL indiquée — l’appel échouera)",
  "ask.browser.open_new_tab": "Ouvrir {url} dans un nouvel onglet",
  "ask.browser.new_empty_tab": "Ouvrir un nouvel onglet vide",
  "ask.browser.click": "Cliquer sur {target}",
  "ask.browser.click_no_target": "Cliquer (aucune cible utilisable — l’appel échouera)",
  "ask.browser.click_right": "Faire un clic droit sur {target}",
  "ask.browser.click_middle": "Faire un clic central sur {target}",
  "ask.browser.click_double": "Double-cliquer sur {target}",
  "ask.browser.click_triple": "Faire un triple clic sur {target}",
  "ask.browser.click_times": "{action} ({count}\u202ffois)",
  "ask.browser.click_holding": "{action}, en maintenant {keys} enfoncé",
  "ask.browser.hover": "Survoler {target}",
  "ask.browser.hover_no_target": "Survoler (aucune cible utilisable — l’appel échouera)",
  "ask.browser.drag": "Faire glisser {from} vers {to}",
  "ask.browser.drag_no_target":
    "Faire glisser (il faut une cible de départ et une d’arrivée — l’appel échouera)",
  "ask.browser.set_value": "Définir {target} sur «\u202f{text}\u202f»",
  "ask.browser.set_on": "Activer {target}",
  "ask.browser.set_off": "Désactiver {target}",
  "ask.browser.select_options": "Sélectionner {options} dans {target}",
  "ask.browser.set_value_none":
    "Définir la valeur d’un champ (aucun champ ou aucune valeur utilisable — l’appel échouera)",
  "ask.browser.find": "Chercher des éléments sur la page",
  "ask.browser.viewport": "Modifier la taille d’affichage de la page\u00a0: {details}",
  "ask.browser.viewport_none":
    "Modifier la taille d’affichage de la page (rien à modifier n’est indiqué — l’appel échouera)",
  "ask.browser.batch": "Exécuter {count} étapes du navigateur dans l’ordre\u00a0:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none":
    "Exécuter des étapes du navigateur (aucune étape indiquée — l’appel échouera)",
  "ask.browser.type_no_text": "Saisir (aucun texte indiqué — l’appel échouera)",
  "ask.browser.type_into": "Saisir «\u202f{text}\u202f» dans {target}",
  "ask.browser.focused_field": "le champ actif",
  "ask.browser.unusable_target": "une cible inutilisable (l’appel échouera)",
  "ask.browser.replacing": "{action}, en remplaçant son contenu",
  "ask.browser.then_enter": "{action}, puis appuyer sur Entrée",
  "ask.browser.press": "Appuyer sur {key}",
  "ask.browser.press_no_key": "Appuyer sur une touche (aucune indiquée — l’appel échouera)",
  "ask.browser.scroll_to": "Faire défiler vers {target}",
  "ask.browser.scroll_screen": "Faire défiler d’un écran vers le bas",
  "ask.browser.scroll_up": "Faire défiler de {px} px vers le haut",
  "ask.browser.scroll_down": "Faire défiler de {px} px vers le bas",
  "ask.browser.scroll_up_at": "Faire défiler de {px} px vers le haut (position\u00a0: {target})",
  "ask.browser.scroll_down_at": "Faire défiler de {px} px vers le bas (position\u00a0: {target})",
  "ask.browser.switch_tab": "Passer à l’onglet {tab}",
  "ask.browser.close_tab": "Fermer l’onglet {tab}",
  "ask.browser.switch_tab_none": "Changer d’onglet (aucun indiqué)",
  "ask.browser.close_tab_none": "Fermer un onglet (aucun indiqué)",
  "ask.browser.switch_tab_missing": "Passer à l’onglet «\u202f{ref}\u202f» (introuvable)",
  "ask.browser.close_tab_missing": "Fermer l’onglet «\u202f{ref}\u202f» (introuvable)",
  "ask.browser.tab_titled": "«\u202f{title}\u202f» ({location})",
  "ask.browser.tab_untitled": "sans titre ({location})",
  "ask.browser.back": "Revenir en arrière",
  "ask.browser.forward": "Aller en avant",
  "ask.browser.reload": "Recharger la page",
  "ask.browser.close": "Fermer le navigateur",
  "ask.browser.wait_for": "Attendre «\u202f{text}\u202f»",
  "ask.browser.wait_page": "Attendre la page",
  "ask.browser.read_page": "Lire la page",
  "ask.browser.record_start": "Démarrer l’enregistrement du parcours «\u202f{workflow}\u202f»",
  "ask.browser.record_start_no_name":
    "Démarrer l’enregistrement d’un parcours (sans nom — l’appel échouera)",
  "ask.browser.record_stop": "Enregistrer le parcours capturé",
  "ask.browser.run_workflow": "Exécuter le parcours «\u202f{workflow}\u202f»",
  "ask.browser.run_workflow_no_name": "Exécuter un parcours (sans nom — l’appel échouera)",
  "ask.browser.run_workflow_steps":
    "Exécuter le parcours «\u202f{workflow}\u202f» ({count} étapes dans l’ordre)\u00a0:\n{steps}",
  "ask.browser.list_workflows": "Lister les parcours enregistrés",
  "ask.browser.screenshot": "Prendre une capture d’écran",
  "ask.browser.console": "Lire la console de la page",
  "ask.browser.network": "Lire les requêtes réseau de la page",
  "ask.browser.evaluate": "Exécuter du code de la page\u00a0: {code}",
  "ask.browser.evaluate_no_code":
    "Exécuter du code de la page (aucune expression — l’appel échouera)",
  "ask.browser.tabs": "Lister les onglets ouverts",
  "ask.browser.dialog_accept": "Accepter la boîte de dialogue de la page : « {message} »",
  "ask.browser.dialog_accept_text":
    "Accepter la boîte de dialogue de la page « {message} » et répondre « {text} »",
  "ask.browser.dialog_dismiss": "Refuser la boîte de dialogue de la page : « {message} »",
  "ask.browser.dialog_none":
    "Répondre à une boîte de dialogue de la page (aucune n’est ouverte — l’appel échouera)",
  "ask.browser.dialog_no_answer":
    "Répondre à une boîte de dialogue de la page (ni acceptation ni refus indiqué — l’appel échouera)",
  "ask.browser.upload": "Envoyer {files} à la page",
  "ask.browser.upload_into": "Envoyer {files} dans {target}",
  "ask.browser.upload_no_files": "Envoyer des fichiers (aucun indiqué — l’appel échouera)",
  "ask.browser.downloads": "Lister les fichiers téléchargés",
  "ask.browser.pdf": "Enregistrer la page en PDF",
  "ask.browser.on_page": "{action}\nsur {location}",
  "ask.browser.no_page": "{action}\n(aucune page n’est encore ouverte)",
  "ask.target.element": "l’élément «\u202f{selector}\u202f»",
  "ask.target.role_named": "{role} «\u202f{name}\u202f»",
  "ask.target.role": "l’élément {role}",
  "ask.target.text": "le texte «\u202f{text}\u202f»",
  "ask.target.point": "le point ({x}, {y})",
  "ask.target.nth": "{target} (correspondance {n})",
  "ask.safety.secret_write": "Attention\u00a0: cette commande {reason}.",
  "ask.safety.secret_write_inside": "Attention\u00a0: cette commande {reason} (dans le projet).",
  "ask.safety.secret_write_outside":
    "Attention\u00a0: cette commande {reason} (EN DEHORS du dossier du projet).",
  "ask.safety.secret_exposure":
    "Attention\u00a0: cette commande {reason}. La valeur se retrouverait dans le contexte du modèle.",
  "ask.safety.secret_exposure_inside":
    "Attention\u00a0: cette commande {reason} (dans le projet). La valeur se retrouverait dans le contexte du modèle.",
  "ask.safety.secret_exposure_outside":
    "Attention\u00a0: cette commande {reason} (EN DEHORS du dossier du projet). La valeur se retrouverait dans le contexte du modèle.",
  "ask.safety.destructive": "DESTRUCTIF\u00a0: {reason} — irréversible.",
  "ask.safety.destructive_inside": "DESTRUCTIF\u00a0: {reason} dans le projet — irréversible.",
  "ask.safety.destructive_outside":
    "DESTRUCTIF\u00a0: {reason} EN DEHORS du dossier du projet — irréversible.",
  "ask.safety_reason.rm_recursive_or_forced": "suppression récursive/forcée",
  "ask.safety_reason.rm_recursive_forced": "suppression récursive forcée",
  "ask.safety_reason.raw_disk_write": "écriture directe sur disque",
  "ask.safety_reason.filesystem_format": "formatage d’un système de fichiers",
  "ask.safety_reason.unrecoverable_overwrite": "écrasement irrécupérable",
  "ask.safety_reason.file_truncation": "troncature d’un fichier",
  "ask.safety_reason.recursive_permission_change": "modification récursive des droits d’accès",
  "ask.safety_reason.discards_uncommitted": "abandon du travail non validé",
  "ask.safety_reason.deletes_untracked": "suppression des fichiers non suivis",
  "ask.safety_reason.force_push": "push forcé qui écrase l’historique distant",
  "ask.safety_reason.raw_device_write": "écriture directe sur un périphérique",
  "ask.safety_reason.no_preserve_root": "désactivation de la protection de la racine",
  "ask.safety_reason.find_delete": "suppression de fichiers avec find -delete",
  "ask.safety_reason.docker_volume_rm": "supprime les volumes Docker (perte de données)",
  "ask.safety_reason.docker_system_prune": "nettoie les ressources système Docker",
  "ask.safety_reason.docker_container_remove":
    "suppression forcée ou arrêt brutal de conteneurs Docker",
  "ask.safety_reason.docker_compose_down_volumes": "compose down avec suppression des volumes",
  "ask.safety_reason.kubectl_delete": "supprime des ressources Kubernetes",
  "ask.safety_reason.sql_drop_table": "DROP TABLE supprime les données de la table",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE supprime les données de la table",
  "ask.safety_reason.sql_drop_database":
    "DROP DATABASE / SCHEMA supprime une base de données entière",
  "ask.safety_reason.helm_uninstall": "désinstalle une release Helm",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB efface les données Redis",
  "ask.safety_reason.pipe_to_shell": "envoi de contenu téléchargé dans un shell",
  "ask.safety_reason.shell_substitution":
    "exécution de contenu téléchargé par substitution de shell",
  "ask.safety_reason.process_substitution":
    "exécution de contenu téléchargé par substitution de processus",
  "ask.safety_reason.secret_into_file":
    "écrit dans un fichier quelque chose qui ressemble à une clé d’API ou à un jeton",
  "ask.safety_reason.dumps_env": "affiche les variables d’environnement",
  "ask.safety_reason.prints_credential_var":
    "affiche une variable d’environnement contenant des identifiants",
  "ask.safety_reason.reads_credentials_file": "lit un fichier d’identifiants",
  "ask.safety_reason.reads_key_file": "lit un fichier de clé ou de certificat",
  "ask.safety_reason.reads_keychain": "lit des identifiants du trousseau macOS",
  "ask.safety_reason.reads_defaults":
    "lit des secrets dans les fichiers de préférences (plist) de macOS",
  "ask.safety_reason.osascript":
    "utilise osascript, qui peut accéder au trousseau, aux dialogues et au réseau",
  "ask.safety_reason.xattr_keychain": "lit des attributs étendus de domaines du trousseau",
  "ask.safety_reason.dscl": "lit des identifiants du service d’annuaire",
  "ask.safety_reason.csrutil": "interroge la configuration de l’intégrité du système",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}, {rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    "Le skill «\u202f{skill}\u202f» déclare des hooks\u00a0: des commandes shell que Mokun exécuterait sur cet ordinateur tant que le skill est actif. {containment}",
  "ask.skill_hook.containment.sandboxed":
    "Ils s’exécutent dans le même bac à sable que les commandes shell de l’agent\u00a0: ils ne peuvent écrire que là où celles-ci le peuvent (le projet, les caches temporaires et de chaîne d’outils, le dossier d’état du skill), jamais dans la copie du paquet faite par Mokun, et disposent du même accès réseau et du même environnement.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "Ils s’exécutent dans le même bac à sable que les commandes shell de l’agent\u202f; sous Windows, ce bac à sable (srt-win) n’applique que sa politique de session — pas de limites d’écriture par commande ni de masquage par commande des fichiers de Mokun.",
  "ask.skill_hook.containment.sandbox_off":
    "Le bac à sable shell est désactivé dans les réglages de Mokun, ils s’exécutent donc comme les commandes shell de l’agent\u00a0: sans bac à sable, avec les autorisations de votre utilisateur.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "Aucun bac à sable du système n’est disponible sur cet ordinateur, ils s’exécutent donc comme les commandes shell de l’agent\u00a0: sans bac à sable, avec les autorisations de votre utilisateur.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "Le bac à sable shell est obligatoire mais indisponible sur cet ordinateur, ils ne s’exécutent donc pas (pas plus que les commandes shell de l’agent).",
  "ask.skill_hook.package": "Paquet du skill\u00a0: {dir}",
  "ask.skill_hook.would_run":
    "Exécuterait (chaque commande telle que déclarée, avec le dossier du projet comme répertoire de travail)\u00a0:",
  "ask.skill_hook.hook": "Hook {n} — {trigger}\u00a0:",
  "ask.skill_hook.trigger_matcher": "{event} avec matcher {matcher}",
  "ask.skill_hook.trigger_tools": "{event} avec matcher {matcher} → {tools}",
  "ask.skill_hook.every_tool": "chaque outil",
  "ask.skill_hook.mcp_prefix": "outils du serveur MCP {server} commençant par {prefix}",
  "ask.skill_hook.mcp_server": "chaque outil du serveur MCP {server}",
  "ask.skill_hook.placeholders":
    "Mokun remplace les marqueurs de chemin `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (sa copie privée de ce paquet, faite quand vous autorisez), `$CLAUDE_PROJECT_DIR` (ce projet) et `$CLAUDE_PLUGIN_DATA` (le dossier d’état du skill) par ces chemins\u202f; `$MOKUN_SKILL_ROOT` pointe vers la copie.",
  "ask.skill_hook.placeholders_shown":
    "Mokun remplace ces marqueurs de chemin dans les commandes par les chemins affichés (entre guillemets pour le shell)\u202f; `$MOKUN_SKILL_ROOT` pointe vers la copie\u00a0:",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → la copie privée de ce paquet faite par Mokun quand vous autorisez\u00a0: {path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → ce projet\u00a0: {path}",
  "ask.skill_hook.placeholder_data":
    "- `$CLAUDE_PLUGIN_DATA` → le dossier d’état du skill\u00a0: {path}",
  "ask.skill_hook.never_header":
    "Non pris en charge (jamais exécutés, affichés en abrégé)\u00a0:\n{block}",
  "ask.skill_hook.never_more": "… et {n} autres qui ne s’exécutent jamais",
  "ask.skill_hook.approving":
    "L’approbation fige exactement ce paquet, pas ce que ses commandes atteignent en dehors de lui. Une commande exécutée dans le projet peut exécuter du code que l’agent peut modifier\u00a0: hooks et configuration git (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, lanceurs de tests, linters et leurs fichiers de configuration, n’importe quel fichier du projet ou le dossier d’état du skill. Dans le bac à sable, ce code ne peut rien faire de plus que les propres commandes shell de l’agent\u202f; sans lui, il s’exécute avec les autorisations de votre utilisateur. N’autorisez que si vous faites confiance à ce skill et à ces commandes.",
  "ask.skill_hook.ask_again":
    "Toute modification du paquet redemande l’accord. Si vous refusez, les hooks restent désactivés et Mokun redemandera après son redémarrage.",
  "ask.skill_hook.approve": "Autoriser ces hooks",
  "ask.skill_hook.deny": "Ne pas les exécuter",
  "ask.card.title_blocked": "Cette action est bloquée",
  "ask.card.title_outside_write": "Écriture hors du projet",
  "ask.card.title_approval": "Approbation requise",
  "ask.card.title_batch": "Appliquer {count} modifications ?",
  "ask.card.mode_why": "Mode d’approbation : Demander avant de modifier",
  "ask.card.title_browser": "Autoriser cette action du navigateur\u202f?",
  "ask.card.title_stdin": "Approuver la saisie de la tâche shell\u202f?",
  "ask.card.title_command": "Exécuter cette commande\u202f?",
  "ask.card.title_dry_run": "Simulation\u00a0: exécuter {tool} pour de bon\u202f?",
  "ask.card.dry_run_explain":
    "C’est un outil d’une app connectée\u202f; Mokun ne peut pas savoir ce qu’il modifie.",
  "ask.card.sub_agent": "Sous-agent {name} · {detail}",
  "ask.card.sub_agent_only": "Sous-agent {name}",
  "ask.card.shell_stdin": "Tâche shell · stdin",
  "ask.card.browser": "Navigateur",
  "ask.card.always": "Toujours",
  "ask.card.always_path": "Tout ce qui se trouve dans {folder}",
  "ask.card.always_chat": "{label}\u00a0: dans ce chat uniquement",
  "ask.card.always_on": "Toujours sur {label}",
  "ask.card.always_prefix": "Commandes commençant par {first}",
  "ask.card.always_prefix_more": "Commandes commençant par {first} et {count} autres",
  "ask.card.always_mcp_tool": "Cet outil\u00a0: {tool}",
  "ask.card.always_mode": "Autoriser les modifications dans ce chat",
  "ask.card.help_path": "Toujours autoriser l’écriture dans {folder}",
  "ask.card.help_chat":
    "Autoriser {label} dans ce chat uniquement. Rien n’est enregistré\u202f; cela prend fin avec le chat.",
  "ask.card.help_on": "Toujours autoriser sur {label}",
  "ask.card.help_browser":
    "Toujours autoriser ce type d’action du navigateur sur {label}. Pour le retirer\u00a0: Paramètres › Shell › Règles d’autorisation.",
  "ask.card.help_browser_control":
    "Toujours autoriser les clics, la saisie et les scripts sur {label}. Pour le retirer\u00a0: Paramètres › Shell › Règles d’autorisation.",
  "ask.card.help_prefix": "Toujours autoriser\u00a0: {commands}",
  "ask.card.help_mcp_tool": "Toujours autoriser cet outil MCP",
  "ask.card.help_mode": "Passe ce chat sur Accepter les modifications",
  "ask.field.yes": "Oui",
  "ask.field.no": "Non",
  "ask.field.hidden": "Masqué",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 autre champ" : `${a.count} autres champs`)
};
