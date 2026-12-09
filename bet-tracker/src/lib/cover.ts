import { pickedSide, type StoredGame } from "./match";
import { isDrawPick, settleScore, type GradeGame } from "./grade";
import { isSoccer } from "./scoreboard";
import { legKind } from "./pick";

export interface CoverInput {
  pick: string;
  market: string | null;
  team: string | null;
  line: number | null;
  away: string | null;
  home: string | null;
}

export interface GameScore extends StoredGame {
  away_score: number | null;
  home_score: number | null;
  state: "pre" | "in" | "post" | null;
}

export interface Cover {
  /** > 0 winning, < 0 losing, 0 push — the leg's margin against its line. */
  margin: number;
  text: string;
  tone: "pos" | "neg" | "";
}

const n = (x: number) => String(Math.round(Math.abs(x) * 10) / 10);

/**
 * Margin against the line from the current (or final) score.
 * Spread: picked score + line − opponent. Total: combined vs line for Over/Under.
 * Moneyline: picked score − opponent. Props and anything unparsed return null.
 */
export function cover(leg: CoverInput, game: GradeGame | null | undefined): Cover | null {
  if (!game || (game.state !== "in" && game.state !== "post")) return null;
  // Soccer settles on 90 minutes, so extra-time goals don't count.
  const sc = settleScore(game);
  if (!sc) return null;
  const away_score = sc.away;
  const home_score = sc.home;
  const final = game.state === "post";
  const soccer = isSoccer(game.league);
  const et = soccer && !!game.extra_time;
  const market = legKind(leg);
  const tone = (m: number): Cover["tone"] => (m > 0 ? "pos" : m < 0 ? "neg" : "");

  if (market === "total" || leg.team === "Over" || leg.team === "Under") {
    if (leg.line == null || (leg.team !== "Over" && leg.team !== "Under")) return null;
    const total = away_score + home_score;
    const over = leg.team === "Over";
    const m = over ? total - leg.line : leg.line - total;
    const text =
      m === 0 ? "push" :
      m > 0 ? `${final ? "covered" : "covering"} by ${n(m)}` :
      final ? `missed by ${n(m)}` :
      over ? `needs ${n(m)}` : `over by ${n(m)}`;
    return { margin: m, text: `${leg.pick}: ${text}${et ? " (90')" : ""}`, tone: tone(m) };
  }

  if (market !== "spread" && market !== "moneyline") return null;

  const at90 = et ? (final ? " at 90'" : " (90')") : "";
  if (isDrawPick(leg.team)) {
    if (!soccer || market !== "moneyline") return null;
    const level = away_score === home_score;
    const text = level ? (final ? "drawn" : "level") : final ? "not a draw" : "not level";
    return { margin: level ? 1 : -1, text: `${leg.pick}: ${text}${at90}`, tone: level ? "pos" : "neg" };
  }

  const s = pickedSide(leg, game);
  if (!s) return null;
  const mine = s === "away" ? away_score : home_score;
  const theirs = s === "away" ? home_score : away_score;

  if (market === "spread") {
    if (leg.line == null) return null;
    const m = mine + leg.line - theirs;
    const text =
      m === 0 ? "push" :
      m > 0 ? `${final ? "covered" : "covering"} by ${n(m)}` :
      final ? `missed by ${n(m)}` : `needs ${n(m)}`;
    return { margin: m, text: `${leg.pick}: ${text}${at90}`, tone: tone(m) };
  }

  const m = mine - theirs;
  // 3-way soccer moneyline: a draw loses.
  if (m === 0 && soccer) {
    return { margin: -1, text: `${leg.team ?? leg.pick}: ${final ? "drew (draw loses)" : "level, draw loses"}${at90}`, tone: "neg" };
  }
  const text =
    m === 0 ? (final ? "tie" : "tied") :
    m > 0 ? `${final ? "won" : "leading"} by ${n(m)}` :
    `${final ? "lost" : "trailing"} by ${n(m)}`;
  return { margin: m, text: `${leg.team ?? leg.pick}: ${text}${at90}`, tone: tone(m) };
}
