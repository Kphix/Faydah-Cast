import type { Listener } from "./env";

/**
 * Whether someone pays. Until payments are built nobody does, and the owner counts so they can try everything.
 * When payments arrive, check for a live grant here: a subscription, or a purchase covering the episode in question.
 */
export function isPaying(listener: Listener): boolean {
  return listener.isAdmin;
}
