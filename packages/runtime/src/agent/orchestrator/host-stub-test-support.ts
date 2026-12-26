/**
 * A host for the test of one loop module: the members that module reads,
 * given as plain stubs. The keys are checked against the host type, so a stub
 * of a member that left the host no longer compiles; the values are the
 * test's own fakes and are not checked.
 */
export function hostStub<Host>(members: { [Key in keyof Host]?: unknown }): Host {
  return members as Host;
}
