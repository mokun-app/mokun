import type { Requirement } from "./types.js";

/** Authoritative requirement collection for one task epoch. Progress is derived from evidence. */
export class RequirementStore {
  private readonly requirements = new Map<string, Requirement>();

  set(requirement: Requirement): void {
    this.requirements.set(requirement.id, {
      ...requirement,
      subject: [...new Set(requirement.subject)].sort(),
      checkRefs: [...new Set(requirement.checkRefs)].sort()
    });
  }

  get(id: string): Requirement | undefined {
    const requirement = this.requirements.get(id);
    return requirement ? { ...requirement } : undefined;
  }

  all(): Requirement[] {
    return [...this.requirements.values()].map((requirement) => ({ ...requirement }));
  }

  clear(): void {
    this.requirements.clear();
  }
}
