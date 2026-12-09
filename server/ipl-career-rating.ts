export interface IplCareerStats {
  matches: number;
  bat?: { runs?: number; balls?: number; outs?: number };
  bowl?: { runs?: number; balls?: number; wkts?: number };
}

export interface IplCareerPlayer {
  role: "Batter" | "Bowler" | "All-rounder" | "Wicket-keeper" | string;
  ipl?: IplCareerStats | null;
  ratings?: Record<string, unknown>;
}

export interface IplCareerRatings {
  bat: number;
  bowl: number;
  overall: number;
  form: null;
}

/**
 * Calculate ratings from cumulative IPL career totals, not a player's latest
 * season or recent form. Small-sample stats are regressed toward league
 * baselines so a handful of innings cannot create an extreme rating.
 */
export function calculateIplCareerRatings(player: IplCareerPlayer): IplCareerRatings | null {
  const ipl = player.ipl;
  if (!ipl || !Number.isFinite(ipl.matches) || ipl.matches <= 0) return null;

  const batStats = ipl.bat || {};
  const bowlStats = ipl.bowl || {};
  const runs = Math.max(0, batStats.runs || 0);
  const balls = Math.max(0, batStats.balls || 0);
  const outs = Math.max(0, batStats.outs || 0);
  const bowlRuns = Math.max(0, bowlStats.runs || 0);
  const bowlBalls = Math.max(0, bowlStats.balls || 0);
  const wickets = Math.max(0, bowlStats.wkts || 0);

  const priorBalls = 120;
  const strikeRate = (runs + 1.25 * priorBalls) / (balls + priorBalls) * 100;
  const average = (runs + 50) / (outs + 2);
  let bat = 40 + (strikeRate - 115) * 0.5 + (average - 18) * 0.9;
  bat = 45 + (bat - 45) * Math.min(1, balls / 700 + 0.25);

  const economy = (bowlRuns + 8 * priorBalls / 6) / (bowlBalls + priorBalls) * 6;
  const bowlingStrikeRate = (bowlBalls + 48) / (wickets + 2);
  let bowl = 45 + (8.6 - economy) * 9 + (26 - bowlingStrikeRate) * 1.2;
  bowl = 45 + (bowl - 45) * Math.min(1, bowlBalls / 700 + 0.25);

  if (balls < 30) bat = Math.min(bat, 40);
  if (bowlBalls < 30) bowl = Math.min(bowl, 30);

  let overall = player.role === "Batter" ? bat
    : player.role === "Bowler" ? bowl
      : player.role === "Wicket-keeper" ? bat + 1
        : 0.62 * Math.max(bat, bowl) + 0.38 * Math.min(bat, bowl) + 2;
  overall += Math.min(2.5, ipl.matches / 60);

  const score = (value: number) => Math.round(Math.max(20, Math.min(99, value)) * 10) / 10;
  return { bat: score(bat), bowl: score(bowl), overall: score(overall), form: null };
}

/** Clone only the rating object; never mutate the source player or career stats. */
export function applyIplCareerRating<T extends IplCareerPlayer>(player: T): T {
  const career = calculateIplCareerRatings(player);
  if (!career) return player;
  return { ...player, ratings: { ...(player.ratings || {}), ...career } };
}
