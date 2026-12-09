import crypto from "node:crypto";

/**
 * Return a cryptographically shuffled copy without mutating the source array.
 * Fisher–Yates with randomInt avoids modulo bias.
 */
export function shufflePlayers<T>(items: readonly T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/** Randomly sample without replacement while preserving the sampled order. */
export function sampleShuffled<T>(items: readonly T[], count: number): T[] {
  const size = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  return shufflePlayers(items).slice(0, size);
}
