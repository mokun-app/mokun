/** The entries of the provider settings lists: custom endpoints and checked models. */

/** Named Custom OpenAI-compat slot (LibreChat-style extra endpoints). */
export interface CustomProviderSlot {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
}

/** One checked model in the cross-provider chat catalog. */
export interface EnabledProviderModel {
  provider: string;
  model: string;
  /**
   * Optional user overrides (`models/model-identity.ts`): the context window
   * and output cap this model is served with, and the catalog model a custom
   * name stands for. They win over catalogs; a smaller window the server
   * reports still caps the context.
   */
  contextTokens?: number;
  outputTokens?: number;
  ref?: string;
  /**
   * The name the user gave this model in the pickers. Display only: the model
   * stays identified by `provider` + `model`, so a renamed model is never
   * checked twice and still reaches its server under its own id.
   */
  label?: string;
}
