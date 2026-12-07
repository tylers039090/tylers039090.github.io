/**
 * Grading a leg from its game's final score, and a bet from its legs.
 * Anything the rules here can't settle with certainty returns null and stays
 * for a tap by hand: props, futures, quarter lines, unknown sides.
 */
import { pickedSide } from "./match";
import { isSoccer } from "./scoreboard";
import type { GameScore } from "./cover";
import type { LegResult } from "./types";

export interface GradeLeg {
  pick: string;
  market: string | null;
  team: string | null;
  line: number | null;
  away: string | null;
  home: string | null;
}

export interface GradeGame extends GameScore {
  league?: string | null;
  away_reg?: number | null;
  home_reg?: number | null;
  extra_time?: boolean | null;
}

const DRAW = new Set(["draw", "tie", "x"]);
export const isDrawPick = (team: string | null) => !!team && DRAW.has(team.trim().toLowerCase());

/**
 * The score a bet settles on. Soccer: 90 minutes + stoppage (ESPN's score
 * includes extra time). Null when unknown.
 */
export function settleScore(game: GradeGame): { away: number; home: number } | null {
  const soccer = isSoccer(game.league);
  const away = soccer && game.extra_time ? game.away_reg : game.away_score;
  const home = soccer && game.extra_time ? game.home_reg : game.home_score;
  return away == null || home == null ? null : { away, home };
}

/** x.25 / x.75 lines split the stake across two lines; leave those for a hand grade. */
const quarter = (line: number) => !Number.isInteger(line * 2);

const fromMargin = (m: number): LegResult => (m > 0 ? "won" : m < 0 ? "lost" : "push");

export function gradeLeg(leg: GradeLeg, game: GradeGame | null | undefined): LegResult {
  if (!game || game.state !== "post") return null;
  const sc = settleScore(game);
  if (!sc) return null;
  const soccer = isSoccer(game.league);
  const market = (leg.market ?? "").toLowerCase();

  if (market === "total" || leg.team === "Over" || leg.team === "Under") {
    if (leg.line == null || quarter(leg.line) || (leg.team !== "Over" && leg.team !== "Under")) return null;
    const total = sc.away + sc.home;
    return fromMargin(leg.team === "Over" ? total - leg.line : leg.line - total);
  }

  const dnb = market.includes("draw no bet");
  if (market !== "spread" && market !== "moneyline" && !dnb) return null;

  if (isDrawPick(leg.team)) {
    // Only soccer's 3-way moneyline has a Draw to pick.
    if (!soccer || market !== "moneyline") return null;
    return sc.away === sc.home ? "won" : "lost";
  }

  const side = pickedSide(leg, { ...game });
  if (!side) return null;
  const mine = side === "away" ? sc.away : sc.home;
  const theirs = side === "away" ? sc.home : sc.away;

  if (market === "spread") {
    if (leg.line == null || quarter(leg.line)) return null;
    return fromMargin(mine + leg.line - theirs);
  }
  if (mine === theirs) {
    // Soccer moneyline is 3-way: a draw loses. Draw No Bet and US-sport ties push.
    return soccer && !dnb ? "lost" : "push";
  }
  return mine > theirs ? "won" : "lost";
}

/** American odds → decimal (−110 → 1.909, +150 → 2.5). */
export const decimal = (odds: number) => (odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds);

export interface GradeBet {
  type: "single" | "parlay";
  stake: number;
  legs: { result: LegResult; odds: number | null }[];
}

export interface BetGrade {
  status: "won" | "lost" | "push";
  /** Total returned, stake included, when it differs from stake + to_win (a parlay with a push). */
  payout: number | null;
}

/**
 * Settle a bet from its leg results. Null while it's still undecided.
 * A parlay loses as soon as one leg loses; a pushed leg drops out and the
 * parlay pays at the odds of the legs that won.
 */
export function gradeBet(bet: GradeBet): BetGrade | null {
  const rs = bet.legs.map((l) => l.result);
  if (!rs.length) return null;
  if (rs.includes("lost")) return { status: "lost", payout: null };
  if (rs.includes(null)) return null;
  if (rs.every((r) => r === "push")) return { status: "push", payout: null };
  if (bet.type === "single" || !rs.includes("push")) return { status: "won", payout: null };

  const won = bet.legs.filter((l) => l.result === "won");
  if (won.some((l) => l.odds == null)) return null; // can't price the reduced parlay
  const price = won.reduce((p, l) => p * decimal(l.odds!), 1);
  return { status: "won", payout: Math.round(bet.stake * price * 100) / 100 };
}
