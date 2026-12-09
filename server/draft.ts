import { shufflePlayers } from "./shuffle";

export type DraftMode = "snake" | "snake_reverse" | "random_draft";

/**
 * Build the complete server-authoritative draft turn queue.
 * Snake starts in franchise order; reverse snake starts at the other end.
 * Random Order independently shuffles franchises for every round.
 */
export function buildDraftOrder(
  teamIds: readonly string[],
  rounds: number,
  mode: DraftMode,
): string[] {
  const order: string[] = [];
  for (let round = 0; round < Math.max(0, Math.floor(rounds)); round++) {
    const ids = [...teamIds];
    if (mode === "random_draft") {
      order.push(...shufflePlayers(ids));
    } else {
      const shouldReverse = mode === "snake"
        ? round % 2 === 1
        : round % 2 === 0;
      if (shouldReverse) ids.reverse();
      order.push(...ids);
    }
  }
  return order;
}
