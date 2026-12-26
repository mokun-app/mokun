/** What a submit's starter declares as outside content: prose, files, and folders whose contents are foreign. */
export interface SubmitUntrustedInput {
  text?: string;
  sourcePaths?: readonly string[];
  foreignRoots?: readonly string[];
}
