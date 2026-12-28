//! The generic runtime transport never forwards a host path the renderer named.
//!
//! Threat class `files`: a path that grants the runtime read or write access to
//! the user's disk (an attachment, a project folder, a hand-off target, a
//! backup archive …) comes only from a native picker grant or a folder the
//! runtime prepared itself, and is forwarded by the dedicated command that
//! consumed the grant. This table is the one place that lists, per runtime
//! method, the parameter keys that carry such a path; `execute_runtime_action`
//! refuses a request that sets one to anything but `null`.
//!
//! Paths relative to the chat's own workspace (`readWorkspaceFile`, canvas,
//! chat files) are resolved and confined by the runtime and are not grants;
//! `deleteProject.workspaceRoot` names a project record, not a disk location.
//! `renderer-path-table.inventory.test.ts` fails when a runtime method gains a
//! path-like key that is in neither this table nor its reviewed exceptions.

use crate::runtime_connection::IpcRequest;

/// Runtime method → parameter keys that carry a host path.
pub const RENDERER_PATH_KEYS: &[(&str, &[&str])] = &[
    ("attach", &["path"]),
    ("browserPanePrompt", &["files"]),
    ("setChatWorkingFolder", &["path"]),
    ("prepareDesignHandoff", &["target"]),
    ("addChatProjectBriefFile", &["path"]),
    ("attachChatProjectDocument", &["path"]),
    ("attachChatProjectReadOnlyPath", &["path"]),
    ("setChatProjectWorkingFolder", &["path"]),
    ("useLocalModelFolder", &["path"]),
    ("addChatProjectLibraryFile", &["path"]),
    ("getFolderIndexPlan", &["path"]),
    ("attachDesignFolderReadOnlyPath", &["path"]),
    ("updateChatProject", &["documents", "readOnlyPaths"]),
    ("importDesignSystem", &["path"]),
    (
        "prepareDesignSystemSetup",
        &["assetFiles", "figFiles", "folders", "officeFiles"],
    ),
    (
        "createDesignSystemSetupProject",
        &["assetFiles", "figFiles", "folders", "officeFiles"],
    ),
    ("installSkill", &["path", "workspaceRoot"]),
    ("exportSkill", &["destinationPath", "workspaceRoot"]),
    ("exportMokunBackup", &["destinationPath"]),
    ("importMokunBackup", &["archivePath"]),
    ("previewImport", &["paths"]),
    ("exportSetupBundle", &["destinationPath"]),
    ("previewSetupBundle", &["archivePath"]),
    ("importSetupBundle", &["archivePath"]),
    ("createSession", &["workspaceRoot"]),
    ("listMcpServers", &["workspaceRoot"]),
    ("listMcpConnectorCatalog", &["workspaceRoot"]),
    ("getSettings", &["workspaceRoot"]),
    ("getProjectKnowledgeStatus", &["workspaceRoot"]),
    ("listMemories", &["workspaceRoot"]),
    ("deleteMemory", &["workspaceRoot"]),
    ("updateMemory", &["workspaceRoot"]),
    ("createMemory", &["workspaceRoot"]),
    ("exportMemories", &["workspaceRoot"]),
    ("clearMemories", &["workspaceRoot"]),
    ("getMemoryStats", &["workspaceRoot"]),
    ("refreshWorkspaceSummary", &["workspaceRoot"]),
    ("updateSettings", &["workspaceRoot"]),
    ("patchSettings", &["workspaceRoot"]),
    ("addAllowedCommands", &["workspaceRoot"]),
    ("listStandingGrants", &["workspaceRoot"]),
    ("revokeStandingGrants", &["workspaceRoot"]),
    ("addMcpServer", &["workspaceRoot"]),
    ("previewMcpBundle", &["archivePath"]),
    ("installMcpBundle", &["archivePath", "workspaceRoot"]),
    ("toggleMcpServer", &["workspaceRoot"]),
    ("reconnectMcpServer", &["workspaceRoot"]),
    ("updateMcpServer", &["workspaceRoot"]),
    ("removeMcpServer", &["workspaceRoot"]),
    ("setMcpDisabledTools", &["workspaceRoot"]),
    ("getPendingMcpProjectServers", &["workspaceRoot"]),
    ("trustMcpProjectServer", &["workspaceRoot"]),
    ("blockMcpProjectServer", &["workspaceRoot"]),
    ("listSkills", &["workspaceRoot"]),
    ("getSkill", &["workspaceRoot"]),
    ("listSkillFiles", &["workspaceRoot"]),
    ("readSkillFile", &["workspaceRoot"]),
    ("deleteSkill", &["workspaceRoot"]),
    ("setSkillEnabled", &["workspaceRoot"]),
    ("installFromRegistry", &["workspaceRoot"]),
];

/// The first path-carrying key the request sets, if its method is in the table.
pub fn renderer_path_key(request: &IpcRequest) -> Option<&'static str> {
    let params = request.params.as_ref()?;
    let (_, keys) = RENDERER_PATH_KEYS
        .iter()
        .find(|(method, _)| *method == request.method)?;
    keys.iter()
        .copied()
        .find(|key| params.get(key).is_some_and(|value| !value.is_null()))
}
