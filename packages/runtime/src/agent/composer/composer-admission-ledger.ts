/**
 * Idempotent composer admission: a client names each user send with a
 * `clientMessageId` and reuses it when it retries the same send (transport
 * timeout, dropped connection). A repeated id returns the first admission's
 * result instead of sending the message again — a client that gave up waiting
 * never knows whether the runtime admitted the send, so only the runtime can
 * make the retry safe.
 *
 * One ledger per conversation (owned by its `AgentController`, which lives as
 * long as the session scope). Bounded: only the most recent ids are kept,
 * which covers every retry window. An admission that was refused or threw is
 * forgotten, so a retry of it — also one that was waiting for it — is a fresh
 * attempt.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";

export const COMPOSER_ADMISSION_LEDGER_LIMIT = 64; // @provenance cap

export interface ComposerAdmission<T> {
  result: T;
  /** True when this id was already admitted (or is being admitted) — nothing was sent again. */
  duplicate: boolean;
}

export class ComposerAdmissionLedger {
  private readonly admissions = new Map<string, Promise<unknown>>();

  constructor(private readonly limit: number = COMPOSER_ADMISSION_LEDGER_LIMIT) {}

  /**
   * Run `admit` once per `clientMessageId`. `isAdmitted` tells a refusal
   * (nothing entered the conversation) from an admission; only admissions
   * stay in the ledger. No id → always runs (legacy clients).
   */
  async admitOnce<T>(
    clientMessageId: string | undefined,
    admit: () => Promise<T>,
    isAdmitted: (result: T) => boolean
  ): Promise<ComposerAdmission<T>> {
    if (!clientMessageId) return { result: await admit(), duplicate: false };
    for (let prior = this.admissions.get(clientMessageId); prior;) {
      try {
        const result = (await prior) as T;
        if (isAdmitted(result)) return { result, duplicate: true };
      } catch (error) {
        noteSuppressedError("composer-admission-ledger.prior", error, "probe");
      }
      // The attempt this retry waited on was refused or threw: this is a fresh attempt.
      this.forget(clientMessageId, prior);
      prior = this.admissions.get(clientMessageId);
    }

    const pending = admit();
    this.remember(clientMessageId, pending);
    try {
      const result = await pending;
      if (!isAdmitted(result)) this.forget(clientMessageId, pending);
      return { result, duplicate: false };
    } catch (error) {
      this.forget(clientMessageId, pending);
      throw error;
    }
  }

  private remember(id: string, admission: Promise<unknown>): void {
    this.admissions.set(id, admission);
    while (this.admissions.size > this.limit) {
      const oldest = this.admissions.keys().next().value;
      if (oldest === undefined) break;
      this.admissions.delete(oldest);
    }
  }

  private forget(id: string, admission: Promise<unknown>): void {
    if (this.admissions.get(id) === admission) this.admissions.delete(id);
  }
}
