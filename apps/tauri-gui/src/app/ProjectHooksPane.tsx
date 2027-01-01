/** The Hooks page as an element, for the surfaces that are assembled outside JSX. */

import type { JSX } from "react";
import {
  ProjectHooksPage,
  type ProjectHooksPageProps
} from "../features/settings/ProjectHooksPage.js";

interface ProjectHooksPaneInput extends Omit<ProjectHooksPageProps, "actions"> {
  env: { commands: { projectHooks: ProjectHooksPageProps["actions"] } };
}

export const projectHooksPane = ({ env, mode, homeDir }: ProjectHooksPaneInput): JSX.Element => (
  <ProjectHooksPage mode={mode} homeDir={homeDir} actions={env.commands.projectHooks} />
);
