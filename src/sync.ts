import { AttemptOrderError, AttemptTakenError } from './api';
import type { Action } from './engine/game';
import { submissionAttemptNumber } from './engine/windows';

export type PendingSync<R = void> = {
  /** Finished plays of today on this phone, oldest first. */
  play: readonly (readonly Action[])[];
  /** Server attempts before this phone's first play. */
  reserved: number;
  /** Attempt numbers the server holds, as last known on this phone. */
  usedNumbers: () => readonly number[];
  /** Sends one play under an attempt number; throws the api.ts errors on rejection. */
  send: (attempt: number, actions: readonly Action[]) => Promise<R>;
  /** Reloads this phone's copy of today from the server. */
  refresh: () => Promise<void>;
  /** A play was accepted; `sent` counts every play handled so far, accepted or skipped. */
  onSent: (attempt: number, sent: number, response: R) => void;
};

/**
 * Sends the finished plays the server may be missing, in order.
 *
 * A play whose number the server already holds with another result is a play it accepted
 * earlier under different rules (the charapita fix changed old scores): it is skipped, not
 * retried, so it cannot block the plays after it.
 */
export async function sendPendingPlays<R>(sync: PendingSync<R>): Promise<void> {
  const { play, reserved } = sync;
  let sent = 0;
  let resynced = false;
  let retaken = false;
  while (sent < play.length) {
    try {
      const attempt = submissionAttemptNumber(sent, reserved, sync.usedNumbers());
      if (attempt === null) break;
      const response = await sync.send(attempt, play[sent]!);
      sent++;
      sync.onSent(attempt, sent, response);
    } catch (error) {
      if (error instanceof AttemptTakenError) {
        // This phone's copy of today may be behind the server: reload it and send the same play again.
        if (!retaken) {
          retaken = true;
          await sync.refresh();
          continue;
        }
        // Still taken with a fresh copy: the server already has this attempt, so move on to the next play.
        sent++;
        continue;
      }
      // The server lost or never got earlier attempts: every finished play is on this phone, so resend from there.
      if (!(error instanceof AttemptOrderError) || resynced || error.next > reserved + sent) throw error;
      resynced = true;
      sent = error.next - 1 - reserved;
      if (sent < 0) throw error;
    }
  }
}
