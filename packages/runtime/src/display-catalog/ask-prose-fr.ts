/** The runtime's own questions in French (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_FR: AskProseTable = {
  "ask.mcp_connect.question":
    "Connecter {title}\u202f?\n\nL’assistant souhaite utiliser {title} ({subtitle}). Cela l’ajoute à vos connecteurs et ouvre votre navigateur pour vous connecter à {vendor}.",
  "ask.mcp_connect.approve": "Connecter",
  "ask.mcp_connect.deny": "Plus tard",
  "ask.memory_offer.question": "Activer la mémoire pour vos chats généraux\u202f?",
  "ask.memory_offer.reason":
    "Mokun pourra ainsi retenir des faits et préférences durables d’un chat à l’autre, hors projet. Vous pourrez modifier ce choix dans les réglages.",
  "ask.memory_offer.approve": "Activer",
  "ask.memory_offer.deny": "Plus tard",
  "ask.mcp.from_server": "[Serveur MCP\u00a0: {server}] {message}",
  "ask.mcp.needs_decision": "Ce serveur MCP attend votre décision pour continuer.",
  "ask.mcp.required": "{title} (obligatoire)",
  "ask.mcp.continue": "Continuer",
  "ask.mcp.decline": "Refuser",
  "ask.mcp.yes": "Oui",
  "ask.mcp.no": "Non",
  "ask.mcp.number": "Nombre",
  "ask.permission.write_outside":
    "`{tool}` souhaite écrire en dehors du dossier du projet (`{path}`). Votre confirmation est requise.",
  "ask.permission.read_outside":
    "`{tool}` souhaite lire en dehors du dossier du projet ({paths}). Votre confirmation est requise.",
  "ask.permission.read_credential":
    "`{tool}` souhaite lire un fichier d’identifiants ({paths}). Son contenu serait transmis au modèle. Votre confirmation est requise.",
  "ask.permission.egress_signed_in":
    "`{tool}` souhaite ouvrir {url} avec votre session de navigateur connectée. Votre confirmation est requise.",
  "ask.permission.egress_probe":
    "`{tool}` souhaite contacter {url} directement depuis Mokun, hors du bac à sable. Votre confirmation est requise.",
  "ask.permission.refused_host":
    "{hosts} n’a pas été autorisé pour une commande dans ce chat. `{tool}` souhaite maintenant l’ouvrir.",
  "ask.permission.debug_outside_sandbox":
    "Démarrer `{program}` dans le débogueur hors du bac à sable\u202f? Le programme et chaque expression évaluée s’exécutent avec tous vos accès à cet ordinateur.",
  "ask.permission.unsandboxed_code":
    "`{tool}` souhaite exécuter du code sur votre ordinateur, mais aucun bac à sable du système n’est actif ici pour l’isoler. Votre confirmation est requise.",
  "ask.permission.save_project_document":
    "`{tool}` souhaite enregistrer «\u202f{name}\u202f» ({file}) comme document du projet. Il sera conservé dans le contexte afin que tous les chats de ce projet puissent le retrouver et l’ouvrir\u202f; par la suite, Mokun pourra uniquement le lire, sans le modifier. Votre confirmation est requise.",
  "ask.permission.git_control_changed":
    "`{tool}` souhaite exécuter git, mais les fichiers de contrôle git du dépôt ont changé depuis votre dernière approbation ({changes}). Les hooks, filtres et commandes de configuration exécutent des programmes sur votre ordinateur. Votre confirmation est requise.",
  "ask.permission.publish_git_push":
    "`{tool}` souhaite pousser la branche {branch} vers {remote}. Cette action publie en dehors de cet ordinateur\u202f; votre confirmation est requise.",
  "ask.permission.publish_git_push_commits":
    "`{tool}` souhaite pousser la branche {branch} vers {remote}. Commits envoyés\u00a0: {commits}. Cette action publie en dehors de cet ordinateur\u202f; votre confirmation est requise.",
  "ask.permission.publish_git_pr":
    "`{tool}` souhaite ouvrir une pull request «\u202f{title}\u202f» sur le service d’hébergement. Cette action publie en dehors de cet ordinateur\u202f; votre confirmation est requise.",
  "ask.permission.publish_mcp_write":
    "Le connecteur n’indique pas ce que fait cet outil\u00a0: il peut envoyer, publier ou modifier des données. Votre approbation est requise.",
  "ask.permission.publish_mcp_open_world":
    "D’après son connecteur, cet outil agit en dehors de cet ordinateur\u00a0: il peut envoyer, publier ou modifier des données à distance. Votre approbation est requise.",
  "ask.permission.publish_mcp_destructive":
    "D’après son connecteur, cet outil peut supprimer ou écraser des données. Votre approbation est requise.",
  "ask.permission.consent_config_write":
    "`{tool}` souhaite modifier `{path}`, qui configure des commandes exécutées par Mokun avec tout votre environnement. L’approbation autorise l’écriture du fichier\u202f; ses hooks restent désactivés tant que vous ne les approuvez pas sur la page Hooks de Mokun.",
  "ask.permission.browser_control_grant":
    "«\u202fToujours\u202f» sur ce site autorise également l’agent à cliquer, saisir du texte et exécuter des scripts sur {host}.",
  "ask.permission.browser_chat_grant":
    "«\u202fAutoriser\u202f» vaut pour {hosts} pendant le reste de ce chat.",
  "ask.permission.private_network":
    "accéder à un appareil de votre réseau local ({hosts})\u00a0: {detail}",
  "ask.permission.leave_sandbox": "quitter le bac à sable du système\u00a0: {detail}",
  "ask.permission.shell_file_access":
    "accès aux fichiers via le shell (workspace_read et workspace_search sont les outils habituels)\u00a0: {detail}",
  "ask.permission.untrusted_destination":
    "Mokun demande, car vous n’avez pas indiqué cette adresse et aucun résultat précédent ne la contient. Un oui vaut pour le site dans ce chat\u00a0: {detail}",
  "ask.permission.untrusted_data_flow":
    "Mokun demande, car la commande réutilise du texte issu de pages web ou de résultats d’outils.",
  "ask.permission.untrusted_shell_host":
    "Mokun demande, car la commande accède à {host}. Vous ne l’avez pas indiqué\u00a0; il n’apparaît que dans des pages web ou des résultats d’outils.",
  "ask.permission.untrusted_shell_download_run":
    "Mokun demande, car la commande lance un fichier téléchargé à partir de résultats du web ou d’outils.",
  "ask.permission.untrusted_shell_install":
    "Mokun demande, car la commande installe des paquets que des pages web ou des résultats d’outils de ce chat ont pu suggérer.",
  "ask.permission.untrusted_host_grant":
    "Votre accord vaut aussi pour les commandes ultérieures de ce chat qui accèdent au même hôte. L’exécution de fichiers téléchargés, l’installation de paquets et la modification de fichiers permanents restent soumises à confirmation.",
  "ask.permission.untrusted_reuse_grant":
    "Votre accord vaut, dans ce chat, pour d’autres reprises depuis {source} dans ce fichier.",
  "ask.permission.untrusted_shell_reuse_grant":
    "Votre accord vaut aussi pour les commandes ultérieures de ce chat qui réutilisent le même contenu dans le bac à sable, tant qu’elles ne lancent aucun outil réseau, n’exécutent aucun fichier téléchargé et ne touchent à aucune instruction ni aucun fichier permanent.",
  "ask.permission.untrusted_upload":
    "envoyer les fichiers malgré un contenu non fiable (des résultats du web ou d’outils sont présents dans ce chat et la page pourrait les récupérer)\u00a0: {detail}",
  "ask.permission.untrusted_standing_instruction":
    "enregistrer (le texte est repris depuis {source} et orienterait les prochains chats)\u00a0: {detail}",
  "ask.permission.untrusted_write_instruction":
    "écrire `{path}` (le texte contient des commandes et est repris depuis {source})",
  "ask.permission.untrusted_write_ci":
    "écrire `{path}` (ce fichier s’exécute automatiquement à chaque push et le texte est repris depuis {source})",
  "ask.permission.untrusted_write_hook":
    "écrire `{path}` (ce fichier s’exécute automatiquement lors d’actions Git comme un commit ou un push, et le texte est repris depuis {source})",
  "ask.permission.untrusted_write_manifest":
    "écrire `{path}` (les scripts de ce fichier s’exécutent automatiquement à l’installation et le texte est repris depuis {source})",
  "ask.permission.untrusted_write_host":
    "écrire `{path}` (le texte renvoie vers {host}, un site que vous n’avez pas indiqué, et est repris depuis {source})",
  "ask.permission.untrusted_write_publish":
    "publier (le texte est repris depuis {source})\u00a0: {detail}",
  "ask.permission.project_instructions":
    "modifier les instructions permanentes de ce projet\u00a0: {detail}",
  "ask.permission.project_instructions_replaces":
    "modifier les instructions permanentes de ce projet (remplace {count} caractères)\u00a0: {detail}",
  "ask.permission.subjects_one": "{tool}\u00a0: {path}",
  "ask.permission.subjects_many": "{tool} ({count})\u00a0:\n{paths}",
  "ask.permission.subjects_more": "et {count} autres",
  "ask.permission.subjects_recursive":
    "{detail}\nLes dossiers sont supprimés avec tout leur contenu.",
  "ask.permission.git_commit_series": "{count} commits, dans cet ordre\u00a0:",
  "ask.permission.git_commit_paths": "commiter «\u202f{message}\u202f»\u00a0:\n{paths}",
  "ask.permission.git_commit_all":
    "commiter toutes les modifications\u00a0: «\u202f{message}\u202f»",
  "ask.permission.git_commit_staged":
    "commiter les modifications indexées\u00a0: «\u202f{message}\u202f»",
  "ask.permission.git_push_branch": "pousser {branch} vers {remote}",
  "ask.permission.git_push_current": "pousser la branche actuelle vers {remote}",
  "ask.permission.git_pr_create": "ouvrir une pull request\u00a0: «\u202f{title}\u202f»",
  "ask.permission.move": "déplacer {from} vers {to}",
  "ask.permission.stdin_label": "tâche shell {action} · {task} · {effects}",
  "ask.permission.appends_newline": "ajoute un retour à la ligne",
  "ask.permission.no_newline": "sans retour à la ligne",
  "ask.permission.closes_stdin": "{effect}, ferme stdin",
  "ask.permission.stdin_input": "{label}\u00a0: {input}",
  "ask.permission.stdin_no_input": "{label}\u00a0: aucune saisie",
  "ask.browser.unknown_action": "Action de navigateur inconnue «\u202f{action}\u202f»",
  "ask.browser.no_action": "Action de navigateur sans nom d’action",
  "ask.browser.open": "Ouvrir {url}",
  "ask.browser.open_no_url": "Ouvrir une page (aucune URL indiquée\u202f; l’appel échouera)",
  "ask.browser.open_new_tab": "Ouvrir {url} dans un nouvel onglet",
  "ask.browser.new_empty_tab": "Ouvrir un nouvel onglet vide",
  "ask.browser.click": "Cliquer sur {target}",
  "ask.browser.click_no_target": "Cliquer (aucune cible utilisable\u202f; l’appel échouera)",
  "ask.browser.click_right": "Faire un clic droit sur {target}",
  "ask.browser.click_middle": "Faire un clic du milieu sur {target}",
  "ask.browser.click_double": "Double-cliquer sur {target}",
  "ask.browser.click_triple": "Faire un triple clic sur {target}",
  "ask.browser.click_times": "{action} ({count}\u00a0fois)",
  "ask.browser.click_holding": "{action}, en maintenant {keys}",
  "ask.browser.hover": "Survoler {target}",
  "ask.browser.hover_no_target": "Survoler (aucune cible utilisable\u202f; l’appel échouera)",
  "ask.browser.drag": "Faire glisser {from} vers {to}",
  "ask.browser.drag_no_target":
    "Faire glisser (une cible de départ et une d’arrivée sont requises\u202f; l’appel échouera)",
  "ask.browser.set_value": "Définir {target} sur «\u202f{text}\u202f»",
  "ask.browser.set_on": "Activer {target}",
  "ask.browser.set_off": "Désactiver {target}",
  "ask.browser.select_options": "Sélectionner {options} dans {target}",
  "ask.browser.set_value_none":
    "Définir la valeur d’un champ (aucun champ ni valeur utilisable\u202f; l’appel échouera)",
  "ask.browser.find": "Rechercher des éléments sur la page",
  "ask.browser.viewport": "Modifier la taille d’affichage de la page\u00a0: {details}",
  "ask.browser.viewport_none":
    "Modifier la taille d’affichage de la page (aucune modification indiquée\u202f; l’appel échouera)",
  "ask.browser.batch": "Exécuter {count} étapes du navigateur dans l’ordre\u00a0:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none":
    "Exécuter des étapes du navigateur (aucune étape indiquée\u202f; l’appel échouera)",
  "ask.browser.type_no_text": "Saisir (aucun texte indiqué\u202f; l’appel échouera)",
  "ask.browser.type_into": "Saisir «\u202f{text}\u202f» dans {target}",
  "ask.browser.focused_field": "le champ actif",
  "ask.browser.unusable_target": "une cible inutilisable (l’appel échouera)",
  "ask.browser.replacing": "{action}, en remplaçant son contenu",
  "ask.browser.then_enter": "{action}, puis appuyer sur Entrée",
  "ask.browser.press": "Appuyer sur {key}",
  "ask.browser.press_no_key":
    "Appuyer sur une touche (aucune touche indiquée\u202f; l’appel échouera)",
  "ask.browser.scroll_to": "Faire défiler vers {target}",
  "ask.browser.scroll_screen": "Faire défiler d’un écran vers le bas",
  "ask.browser.scroll_up": "Défiler de {px}\u00a0px vers le haut",
  "ask.browser.scroll_down": "Défiler de {px}\u00a0px vers le bas",
  "ask.browser.scroll_up_at": "Défiler de {px}\u00a0px vers le haut (position\u00a0: {target})",
  "ask.browser.scroll_down_at": "Défiler de {px}\u00a0px vers le bas (position\u00a0: {target})",
  "ask.browser.switch_tab": "Passer à l’onglet {tab}",
  "ask.browser.close_tab": "Fermer l’onglet {tab}",
  "ask.browser.switch_tab_none": "Changer d’onglet (aucun onglet indiqué)",
  "ask.browser.close_tab_none": "Fermer un onglet (aucun onglet indiqué)",
  "ask.browser.switch_tab_missing": "Passer à l’onglet «\u202f{ref}\u202f» (introuvable)",
  "ask.browser.close_tab_missing": "Fermer l’onglet «\u202f{ref}\u202f» (introuvable)",
  "ask.browser.tab_titled": "«\u202f{title}\u202f» ({location})",
  "ask.browser.tab_untitled": "sans titre ({location})",
  "ask.browser.back": "Revenir à la page précédente",
  "ask.browser.forward": "Aller à la page suivante",
  "ask.browser.reload": "Recharger la page",
  "ask.browser.close": "Fermer le navigateur",
  "ask.browser.wait_for": "Attendre «\u202f{text}\u202f»",
  "ask.browser.wait_page": "Attendre la page",
  "ask.browser.read_page": "Lire la page",
  "ask.browser.record_start": "Démarrer l’enregistrement du parcours «\u202f{workflow}\u202f»",
  "ask.browser.record_start_no_name":
    "Démarrer l’enregistrement d’un parcours (aucun nom indiqué\u202f; l’appel échouera)",
  "ask.browser.record_stop": "Enregistrer le parcours capturé",
  "ask.browser.run_workflow": "Exécuter le parcours «\u202f{workflow}\u202f»",
  "ask.browser.run_workflow_no_name":
    "Exécuter un parcours (aucun nom indiqué\u202f; l’appel échouera)",
  "ask.browser.run_workflow_steps":
    "Exécuter le parcours «\u202f{workflow}\u202f» ({count} étapes dans l’ordre)\u00a0:\n{steps}",
  "ask.browser.list_workflows": "Lister les parcours enregistrés",
  "ask.browser.screenshot": "Prendre une capture d’écran",
  "ask.browser.console": "Lire la console de la page",
  "ask.browser.network": "Lire les requêtes réseau de la page",
  "ask.browser.evaluate": "Exécuter du code dans la page\u00a0: {code}",
  "ask.browser.evaluate_no_code":
    "Exécuter du code dans la page (aucune expression indiquée\u202f; l’appel échouera)",
  "ask.browser.tabs": "Lister les onglets ouverts",
  "ask.browser.dialog_accept":
    "Accepter la boîte de dialogue de la page\u00a0: «\u202f{message}\u202f»",
  "ask.browser.dialog_accept_text":
    "Accepter la boîte de dialogue de la page «\u202f{message}\u202f» et répondre «\u202f{text}\u202f»",
  "ask.browser.dialog_dismiss":
    "Refuser la boîte de dialogue de la page\u00a0: «\u202f{message}\u202f»",
  "ask.browser.dialog_none":
    "Répondre à une boîte de dialogue de la page (aucune n’est ouverte\u202f; l’appel échouera)",
  "ask.browser.dialog_no_answer":
    "Répondre à une boîte de dialogue de la page (ni acceptation ni refus indiqué\u202f; l’appel échouera)",
  "ask.browser.upload": "Envoyer {files} sur la page",
  "ask.browser.upload_into": "Envoyer {files} dans {target}",
  "ask.browser.upload_no_files":
    "Envoyer des fichiers (aucun fichier indiqué\u202f; l’appel échouera)",
  "ask.browser.downloads": "Lister les fichiers téléchargés",
  "ask.browser.pdf": "Enregistrer la page en PDF",
  "ask.browser.on_page": "{action}\nsur {location}",
  "ask.browser.no_page": "{action}\n(aucune page ouverte pour le moment)",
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
  "ask.safety.destructive": "ACTION DESTRUCTRICE\u00a0: {reason} (irréversible).",
  "ask.safety.destructive_inside":
    "ACTION DESTRUCTRICE\u00a0: {reason} dans le projet (irréversible).",
  "ask.safety.destructive_outside":
    "ACTION DESTRUCTRICE\u00a0: {reason} EN DEHORS du dossier du projet (irréversible).",
  "ask.safety_reason.rm_recursive_or_forced": "suppression récursive ou forcée",
  "ask.safety_reason.rm_recursive_forced": "suppression récursive et forcée",
  "ask.safety_reason.raw_disk_write": "écriture directe sur disque",
  "ask.safety_reason.filesystem_format": "formatage d’un système de fichiers",
  "ask.safety_reason.unrecoverable_overwrite": "écrasement irrécupérable",
  "ask.safety_reason.file_truncation": "troncature d’un fichier",
  "ask.safety_reason.recursive_permission_change": "modification récursive des droits d’accès",
  "ask.safety_reason.discards_uncommitted": "abandon des modifications non commitées",
  "ask.safety_reason.deletes_untracked": "suppression des fichiers non suivis",
  "ask.safety_reason.force_push": "push forcé qui écrase l’historique distant",
  "ask.safety_reason.raw_device_write": "écriture directe sur un périphérique",
  "ask.safety_reason.no_preserve_root": "désactivation de la protection de la racine",
  "ask.safety_reason.find_delete": "suppression de fichiers avec find -delete",
  "ask.safety_reason.docker_volume_rm": "suppression de volumes Docker (perte de données)",
  "ask.safety_reason.docker_system_prune": "nettoyage des ressources système Docker",
  "ask.safety_reason.docker_container_remove":
    "suppression forcée ou arrêt brutal de conteneurs Docker",
  "ask.safety_reason.docker_compose_down_volumes": "compose down avec suppression des volumes",
  "ask.safety_reason.kubectl_delete": "suppression de ressources Kubernetes",
  "ask.safety_reason.sql_drop_table": "DROP TABLE supprime les données de la table",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE supprime les données de la table",
  "ask.safety_reason.sql_drop_database":
    "DROP DATABASE / SCHEMA supprime une base de données entière",
  "ask.safety_reason.helm_uninstall": "désinstallation d’une release Helm",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB efface les données Redis",
  "ask.safety_reason.pipe_to_shell": "exécution de contenu téléchargé dans un shell",
  "ask.safety_reason.shell_substitution": "exécution de contenu téléchargé (substitution de shell)",
  "ask.safety_reason.process_substitution":
    "exécution de contenu téléchargé par substitution de processus",
  "ask.safety_reason.secret_into_file":
    "écrit dans un fichier une chaîne ressemblant à une clé d’API ou à un jeton",
  "ask.safety_reason.dumps_env": "affiche les variables d’environnement",
  "ask.safety_reason.prints_credential_var":
    "affiche une variable d’environnement contenant des identifiants",
  "ask.safety_reason.reads_credentials_file": "lit un fichier d’identifiants",
  "ask.safety_reason.reads_key_file": "lit un fichier de clé ou de certificat",
  "ask.safety_reason.prints_access_token": "affiche un jeton d’accès",
  "ask.safety_reason.reads_keychain": "lit des identifiants dans le trousseau macOS",
  "ask.safety_reason.reads_defaults":
    "lit des secrets dans les fichiers de préférences (plist) de macOS",
  "ask.safety_reason.osascript":
    "utilise osascript, qui peut accéder au trousseau, aux boîtes de dialogue et au réseau",
  "ask.safety_reason.xattr_keychain": "lit des attributs étendus liés au trousseau",
  "ask.safety_reason.dscl": "lit des identifiants du service d’annuaire",
  "ask.safety_reason.csrutil": "interroge la configuration d’intégrité du système",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}, {rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    "Le skill «\u202f{skill}\u202f» déclare des hooks\u00a0: des commandes shell que Mokun exécuterait sur cet ordinateur tant que le skill est actif. {containment}",
  "ask.skill_hook.containment.sandboxed":
    "Ils s’exécutent dans le même bac à sable que les commandes shell de l’agent\u00a0: ils ne peuvent écrire que là où celles-ci y sont autorisées (le projet, les caches temporaires et de chaîne d’outils, le dossier d’état du skill), jamais dans la copie du paquet faite par Mokun, et disposent du même accès réseau et du même environnement.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "Ils s’exécutent dans le même bac à sable que les commandes shell de l’agent\u202f; sous Windows, ce bac à sable (srt-win) n’applique que sa politique de session, sans limite d’écriture par commande ni masquage par commande des fichiers de Mokun.",
  "ask.skill_hook.containment.sandbox_off":
    "Le bac à sable shell est désactivé dans les réglages de Mokun\u202f; ils s’exécutent donc comme les commandes shell de l’agent, sans bac à sable et avec vos autorisations utilisateur.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "Aucun bac à sable du système n’est disponible sur cet ordinateur\u202f; ils s’exécutent donc comme les commandes shell de l’agent, sans bac à sable et avec vos autorisations utilisateur.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "Le bac à sable shell est obligatoire mais indisponible sur cet ordinateur\u202f; ils ne s’exécutent donc pas (pas plus que les commandes shell de l’agent).",
  "ask.skill_hook.package": "Paquet du skill\u00a0: {dir}",
  "ask.skill_hook.would_run":
    "Commandes qui seraient exécutées (telles que déclarées, avec le dossier du projet comme répertoire de travail)\u00a0:",
  "ask.skill_hook.hook": "Hook {n} ({trigger})\u00a0:",
  "ask.skill_hook.trigger_matcher": "{event} avec le filtre {matcher}",
  "ask.skill_hook.trigger_tools": "{event} avec le filtre {matcher} → {tools}",
  "ask.hook.confirm": "Un hook de ce projet vous demande de décider.",
  "ask.skill_hook.every_tool": "chaque outil",
  "ask.skill_hook.mcp_prefix": "outils du serveur MCP {server} commençant par {prefix}",
  "ask.skill_hook.mcp_server": "chaque outil du serveur MCP {server}",
  "ask.skill_hook.placeholders":
    "Mokun remplace les variables de chemin `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (sa copie privée de ce paquet, créée lorsque vous donnez votre accord), `$CLAUDE_PROJECT_DIR` (ce projet) et `$CLAUDE_PLUGIN_DATA` (le dossier d’état du skill) par ces chemins\u202f; `$MOKUN_SKILL_ROOT` pointe vers cette copie.",
  "ask.skill_hook.placeholders_shown":
    "Mokun remplace ces variables de chemin dans les commandes par les chemins affichés (entre guillemets pour le shell)\u202f; `$MOKUN_SKILL_ROOT` pointe vers cette copie\u00a0:",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → copie privée de ce paquet créée par Mokun après votre accord\u00a0: {path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → ce projet\u00a0: {path}",
  "ask.skill_hook.placeholder_data":
    "- `$CLAUDE_PLUGIN_DATA` → le dossier d’état du skill\u00a0: {path}",
  "ask.skill_hook.never_header":
    "Non pris en charge (jamais exécutés, affichés en abrégé)\u00a0:\n{block}",
  "ask.skill_hook.never_more": "… et {n} autres qui ne s’exécutent jamais",
  "ask.skill_hook.approving":
    "L’approbation fige exactement ce paquet, mais pas ce que ses commandes atteignent à l’extérieur. Une commande lancée dans le projet peut exécuter du code que l’agent est susceptible de modifier\u00a0: hooks et configuration git (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, lanceurs de tests, linters et leurs fichiers de configuration, n’importe quel fichier du projet ou le dossier d’état du skill. Dans le bac à sable, ce code ne peut rien faire de plus que les commandes shell de l’agent\u202f; sans lui, il s’exécute avec vos autorisations utilisateur. N’autorisez ces hooks que si vous faites confiance à ce skill et à ces commandes.",
  "ask.skill_hook.ask_again":
    "Toute modification du paquet nécessitera une nouvelle approbation. Si vous refusez, les hooks restent désactivés et Mokun vous redemandera après un redémarrage.",
  "ask.skill_hook.approve": "Autoriser ces hooks",
  "ask.skill_hook.deny": "Ne pas les exécuter",
  "ask.card.title_blocked": "Cette action est bloquée",
  "ask.card.title_outside_write": "Écriture hors du projet",
  "ask.card.title_outside_read": "Lecture hors du projet",
  "ask.card.title_approval": "Approbation requise",
  "ask.card.title_batch": "Appliquer {count} modifications\u202f?",
  "ask.card.mode_why": "Mode d’approbation\u00a0: Demander avant de modifier",
  "ask.card.refused_before": "Vous avez refusé une commande semblable",
  "ask.card.publishes": "Publie hors de cet ordinateur, en votre nom",
  "ask.card.asks_each_time":
    "Demandé à chaque fois\u00a0: cette ligne écrit un fichier ou exécute une commande dans une autre",
  "ask.card.title_browser": "Autoriser cette action du navigateur\u202f?",
  "ask.card.title_stdin": "Approuver la saisie de la tâche shell\u202f?",
  "ask.card.title_command": "Exécuter cette commande\u202f?",
  "ask.card.title_command_outside": "Exécuter cette commande hors du bac à sable\u202f?",
  "ask.card.title_dry_run": "Simulation\u00a0: exécuter réellement {tool}\u202f?",
  "ask.card.dry_run_explain":
    "Cet outil appartient à une application connectée\u202f; Mokun ne peut pas savoir ce qu’il modifie.",
  "ask.card.sub_agent": "Sous-agent {name} · {detail}",
  "ask.card.sub_agent_only": "Sous-agent {name}",
  "ask.card.shell_stdin": "Tâche shell · stdin",
  "ask.card.browser": "Navigateur",
  "ask.card.always": "Toujours autoriser",
  "ask.card.always_named": "Toujours autoriser {what}",
  "ask.card.always_scoped": "{scope}\u00a0: {what}",
  "ask.card.scope_project": "Dans ce projet",
  "ask.card.scope_everywhere": "Dans tous les projets",
  "ask.card.scope_general_chats": "Dans les chats généraux",
  "ask.card.scope_opens": "{scope}, ouvre {label}",
  "ask.card.scope_opens_here": "{scope}, ouvre {label} ici uniquement",
  "ask.card.group_prefix_more": "{first} et {count} autres",
  "ask.card.always_path": "Tout ce qui se trouve dans {folder}",
  "ask.card.always_chat": "Dans ce chat uniquement\u00a0: {label}",
  "ask.card.always_chat_exact": "Cette commande exacte, pour ce chat",
  "ask.card.help_chat_exact":
    "Autoriser exactement cette commande pour ce chat uniquement. Rien n’est enregistré\u202f; cela se termine avec le chat.",
  "ask.card.always_on": "Toujours sur {label}",
  "ask.card.always_widening": "Toujours dans ce projet\u00a0: {label}",
  "ask.card.always_widening_general": "Toujours dans les chats généraux\u00a0: {label}",
  "ask.card.always_downloads": "Toujours télécharger dans ce projet",
  "ask.card.always_downloads_general": "Toujours télécharger en chat général",
  "ask.card.always_prefix": "Commandes commençant par {first}",
  "ask.card.always_prefix_more": "Commandes commençant par {first} et {count} autres",
  "ask.card.always_program": "Toutes les commandes avec {programs}",
  "ask.card.always_mcp_tool": "Cet outil\u00a0: {tool}",
  "ask.card.always_mode": "Autoriser les modifications dans ce chat",
  "ask.card.help_path": "Toujours autoriser l’écriture dans {folder}",
  "ask.card.help_path_read": "Toujours autoriser la lecture dans {folder}",
  "ask.card.help_chat":
    "Autoriser {label} dans ce chat uniquement. Rien n’est enregistré\u202f; cela prend fin avec le chat.",
  "ask.card.help_on": "Toujours autoriser sur {label}",
  "ask.card.help_widening":
    "Les prochaines commandes accèdent à {label} sans demander, y compris dans les chats suivants. Pour la retirer\u00a0: Réglages › Shell et sécurité.",
  "ask.card.widening_why": "Ouvre uniquement {what}\u202f; le bac à sable reste actif",
  "ask.card.help_browser":
    "Toujours autoriser ce type d’action du navigateur sur {label}. Pour la retirer\u00a0: Réglages › Shell et sécurité.",
  "ask.card.help_browser_control":
    "Toujours autoriser les clics, la saisie et les scripts sur {label}. Pour retirer cette règle\u00a0: Réglages › Shell et sécurité.",
  "ask.card.help_prefix": "Toujours autoriser\u00a0: {commands}",
  "ask.card.help_program":
    "Mokun ne demande plus confirmation pour les commandes avec {programs}. Celles qui détruisent des données ou touchent à des identifiants nécessitent toujours une confirmation.",
  "ask.card.help_mcp_tool": "Toujours autoriser cet outil MCP",
  "ask.card.help_mode": "Passe ce chat en mode Accepter les modifications",
  "ask.field.yes": "Oui",
  "ask.field.no": "Non",
  "ask.field.hidden": "Masqué",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 autre champ" : `${a.count} autres champs`)
};
