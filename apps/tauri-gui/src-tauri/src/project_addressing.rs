//! A chat project named by its id, never by a path.
//!
//! The runtime names the project a settings, skill, MCP, memory or
//! knowledge call is about by its root (`workspaceRoot`), which the generic
//! transport refuses from the renderer (`renderer_paths.rs`). The renderer
//! passes the project's id on the side instead; this module resolves it to the
//! root the runtime lists for that id and writes it into the request. A method
//! outside the table, an unknown id or a project without a root is refused, so
//! the renderer can never reach a folder the runtime does not manage as a
//! project.

use serde_json::Value;

use crate::runtime_connection::IpcRequest;

/// Methods whose runtime handler takes an optional `workspaceRoot` naming a project.
pub const PROJECT_ADDRESSED_METHODS: &[&str] = &[
    "getSettings",
    "updateSettings",
    "patchSettings",
    "listSkills",
    "installSkill",
    "installFromRegistry",
    "getSkill",
    "listSkillFiles",
    "readSkillFile",
    "exportSkill",
    "deleteSkill",
    "setSkillEnabled",
    "listMcpServers",
    "listMcpConnectorCatalog",
    "addMcpServer",
    "installMcpBundle",
    "toggleMcpServer",
    "reconnectMcpServer",
    "updateMcpServer",
    "removeMcpServer",
    "setMcpDisabledTools",
    "getPendingMcpProjectServers",
    "trustMcpProjectServer",
    "blockMcpProjectServer",
    "listMemories",
    "getMemoryStats",
    "clearMemories",
    "deleteMemory",
    "updateMemory",
    "getProjectKnowledgeStatus",
    "refreshWorkspaceSummary",
    "addAllowedCommands",
    "listStandingGrants",
    "revokeStandingGrants",
];

pub fn is_project_addressed(method: &str) -> bool {
    PROJECT_ADDRESSED_METHODS.contains(&method)
}

/// The root `listProjects` reports for `project_id`.
pub fn project_root(listing: &Value, project_id: &str) -> Result<String, String> {
    listing
        .get("projects")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|project| project.get("id").and_then(Value::as_str) == Some(project_id))
        .and_then(|project| project.get("workspaceRoot").and_then(Value::as_str))
        .filter(|root| !root.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| format!("project {project_id} is not available"))
}

/// Sets `workspaceRoot` on a request of a project-addressed method.
pub fn address_request(request: &mut IpcRequest, root: &str) -> Result<(), String> {
    if !is_project_addressed(&request.method) {
        return Err(format!("{} cannot name a project", request.method));
    }
    let params = request
        .params
        .get_or_insert_with(|| Value::Object(Default::default()));
    let Some(object) = params.as_object_mut() else {
        return Err(format!("{} takes no project here", request.method));
    };
    object.insert("workspaceRoot".to_owned(), Value::String(root.to_owned()));
    Ok(())
}
