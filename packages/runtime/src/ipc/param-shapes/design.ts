import type { IpcDesignMethods } from "../protocol/design.js";
import type { ParamShapes } from "./types.js";

export const DESIGN_PARAM_SHAPES: ParamShapes<IpcDesignMethods> = {
  getDesignPack: null,
  getDesignCatalogPreview: {
    "kind?": "string",
    "id?": "string",
    "locale?": "string",
    "system?": "string"
  },
  getDesignProjectCover: { "id?": "string" },
  addChatProjectBriefFile: {
    "id?": "string",
    "path?": "string",
    "data?": "string",
    "filename?": "string"
  },
  prepareDesignHandoff: { "id?": "string", "target?": "string" },
  importDesignSystem: { "path?": "string", "locale?": "string" },
  prepareDesignSystemSetup: {
    "name?": "string",
    "blurb?": "string",
    "notes?": "string",
    "githubUrls?": "array",
    "urls?": "array",
    "folders?": "array",
    "figFiles?": "array",
    "officeFiles?": "array",
    "assetFiles?": "array"
  },
  createDesignSystemSetupProject: {
    "name?": "string",
    "blurb?": "string",
    "notes?": "string",
    "githubUrls?": "array",
    "urls?": "array",
    "folders?": "array",
    "figFiles?": "array",
    "officeFiles?": "array",
    "assetFiles?": "array",
    "icon?": "string",
    "color?": "string"
  },
  fetchDesignSource: { "url?": "string" },
  requestDesignAction: {
    "kind?": "string",
    "ref?": "string",
    "otherRef?": "string",
    "otherSessionId?": "string",
    "differ?": "string",
    "message?": "string",
    "view?": "object",
    "changed?": "object",
    "elements?": "array",
    "surface?": "string",
    "locale?": "string",
    "clientMessageId?": "string"
  },
  sendArtifactComments: {
    "sessionId?": "string",
    "path?": "string",
    "pinIds?": "array",
    "clientMessageId?": "string"
  },
  editDesignPage: {
    "ref?": "string",
    "edit?": "any",
    "preview?": "boolean",
    "expectedModifiedAtMs?": "number"
  },
  listAlikeDesignElements: {
    "ref?": "string",
    "selector?": "string",
    "props?": "object",
    "previous?": "object"
  },
  listDesignPageVersions: { "ref?": "string" },
  canvasPageKind: { "ref?": "string" },
  compareMockupWithApp: {
    "ref?": "string",
    "url?": "string",
    "confirmedHost?": "string",
    "device?": "string"
  },
  admitDesignElementReference: {
    "ref?": "string",
    "element?": "any",
    "elements?": "array",
    "view?": "object",
    "selector?": "string",
    "label?": "string",
    "surface?": "string"
  },
  reportDesignTiming: {
    "moment?": "string",
    "durationMs?": "number",
    "variant?": "string",
    "outcome?": "string"
  },
  designPageHistory: { "ref?": "string" },
  undoDesignPage: { "ref?": "string", "expectedId?": "string" },
  redoDesignPage: { "ref?": "string", "expectedId?": "string" },
  restoreDesignPageVersion: { "ref?": "string", "runId?": "string" },
  previewTakeOver: { "ref?": "string" },
  takeOver: {
    "ref?": "string",
    "choice?": "string",
    "resolutions?": "object",
    "expectedModifiedAtMs?": "number"
  },
  addDesignSystemToLibrary: { "ref?": "string" },
  getDesignPageTokens: { "sessionId?": "string", "path?": "string" },
  getDesignDeckNotes: { "sessionId?": "string", "path?": "string" },
  getDesignSystemPreview: { "id?": "string" },
  removeDesignSystem: { "id?": "string" },
  renameDesignSystem: { "id?": "string", "title?": "string" }
};
