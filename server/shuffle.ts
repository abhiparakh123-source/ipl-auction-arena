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
