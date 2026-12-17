/** How far the workspace scaffold is: nothing, a bootstrapped stack, or an established scaffold. */
type ScaffoldPhase = "none" | "stack" | "established";

/** What the run knows about the workspace scaffold, so "established without a stack" cannot be represented. */
export class ScaffoldState {
  private phase: ScaffoldPhase = "none";
  private greenfield = false;
  private toolchainInstall = false;

  /**
   * Scaffold paths written this run (the bootstrap tool's or the model's own).
   * Reading them is build-phase inventory (budget-neutral), not explore stall.
   */
  readonly establishedPaths = new Set<string>();

  get greenfieldMode(): boolean {
    return this.greenfield;
  }

  get stackBootstrapped(): boolean {
    return this.phase !== "none";
  }

  /** Generic scaffold-established signal — superset of stackBootstrapped. */
  get scaffoldEstablished(): boolean {
    return this.phase === "established";
  }

  /** Exit 0 package-manager install this submit (shared verb classifier). */
  get sessionSuccessfulToolchainInstall(): boolean {
    return this.toolchainInstall;
  }

  /** Records the disk facts resolved at submit start; an established scaffold implies a bootstrapped stack. */
  seed(facts: {
    stackBootstrapped: boolean;
    scaffoldEstablished: boolean;
    greenfieldMode: boolean;
  }): void {
    this.phase = facts.scaffoldEstablished
      ? "established"
      : facts.stackBootstrapped
        ? "stack"
        : "none";
    this.greenfield = facts.greenfieldMode;
  }

  /** Records that a bootstrap or a successful install established the scaffold this run. */
  markEstablished(): void {
    this.phase = "established";
  }

  /** Records a successful package-manager install this run. */
  noteToolchainInstall(): void {
    this.toolchainInstall = true;
  }

  /** Records whether an earlier turn of the session already installed the toolchain. */
  seedToolchainInstall(value: boolean): void {
    this.toolchainInstall = value;
  }
}
