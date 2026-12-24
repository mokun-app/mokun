import type {
  LocalModelChoices,
  ModelFolderUse
} from "../../local-engine/local-engine-settings.js";
import type { HubMaker } from "../../local-engine/hub-makers.js";
import type {
  LocalLibraryErrorCode,
  LocalLibraryView,
  LocalModelSetup,
  LocalRepositoryView,
  LocalSearchRow
} from "../../local-engine/local-library-types.js";

/** `unavailable`: this host has no local engine; the others say what the model hub answered. */
export type LocalModelsRefused = { success: false; code: LocalLibraryErrorCode | "unavailable" };

/**
 * Mokun's own engine and its models (`local-engine/local-library.ts`). What
 * moves by itself — engine, downloads, suggestions — travels with the state as
 * `localEngine`; these calls ask for the rest and act.
 */
export interface IpcLocalModelMethods {
  getLocalLibrary: {
    params: undefined;
    result: { success: true; library: LocalLibraryView } | LocalModelsRefused;
  };
  /** Starts looking for a model that suits this computer; the answer comes as `localEngine.suggestions`. */
  suggestLocalModel: { params: undefined; result: { success: true } | LocalModelsRefused };
  /** Empty `words`: the strongest models that fit. */
  searchLocalModels: {
    params: { words: string };
    result: { success: true; models: LocalSearchRow[] } | LocalModelsRefused;
  };
  /** Names and logos for the `maker` of the rows; an account that does not answer is left out. */
  getModelMakers: {
    params: { ids: string[] };
    result: { success: true; makers: HubMaker[] } | LocalModelsRefused;
  };
  /** A repository's versions; with `measure`, what each needs here (takes seconds the first time). */
  getLocalModelVersions: {
    params: { repo: string; measure?: boolean };
    result: { success: true; repository: LocalRepositoryView } | LocalModelsRefused;
  };
  /** Answers once the download is queued; the model joins the chat menu when it is complete. */
  downloadLocalModel: {
    params: { repo: string; version: string };
    result: { success: true; id: string } | LocalModelsRefused;
  };
  resumeLocalDownload: {
    params: { id: string };
    result: { success: true } | LocalModelsRefused;
  };
  pauseLocalDownload: { params: { id: string }; result: { success: true } | LocalModelsRefused };
  /** Ends the download and deletes what arrived. */
  cancelLocalDownload: { params: { id: string }; result: { success: true } | LocalModelsRefused };
  /** Deletes a model from Mokun's own folder. */
  removeLocalModel: { params: { id: string }; result: { success: true } | LocalModelsRefused };
  /**
   * What a model on this computer comes to with `choices`, or with the saved
   * ones; nothing is saved. With `downloadBytes` of another version from the
   * same repository, what that one would come to.
   */
  getLocalModelSetup: {
    params: { id: string; choices?: LocalModelChoices; downloadBytes?: number };
    result: { success: true; setup: LocalModelSetup } | LocalModelsRefused;
  };
  /** Saves the whole set of choices for a model, on this computer or still to come; `{}` makes it automatic. */
  customizeLocalModel: {
    params: { id: string; choices: LocalModelChoices };
    result: { success: true } | LocalModelsRefused;
  };
  /** Adds a folder of the user's to those Mokun looks in, makes one the place for new models, or takes it out. No file moves. */
  useLocalModelFolder: {
    params: { path: string; use: ModelFolderUse };
    result: { success: true } | LocalModelsRefused;
  };
  /** What the engine printed before it failed; it may name files, so it is asked for, never part of the state. */
  getLocalEngineLog: {
    params: undefined;
    result: { success: true; log: string } | LocalModelsRefused;
  };
  /** Deletes what the engine has read and kept on disk (`LocalLibraryView.savedBytes`). */
  clearLocalEngineSaved: { params: undefined; result: { success: true } | LocalModelsRefused };
  /** Opens Hugging Face in the browser and returns at once; how it goes shows in `localEngine.account`. */
  signInToHub: { params: undefined; result: { success: true } | LocalModelsRefused };
  cancelHubSignIn: { params: undefined; result: { success: true } | LocalModelsRefused };
  /** Ends the sign-in at Hugging Face when it answers, and deletes it from this computer in any case. */
  signOutOfHub: { params: undefined; result: { success: true } | LocalModelsRefused };
  /** Frees the memory as soon as no answer is being written. */
  unloadLocalModel: { params: undefined; result: { success: true } | LocalModelsRefused };
}
