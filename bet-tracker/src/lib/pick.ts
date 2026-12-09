/**
 * Parse a pick string into the side and number used for grading.
 *   "Gonzaga -3.5"   (Spread)    -> { team: "Gonzaga", line: -3.5 }
 *   "Texas A&M +11"  (Spread)    -> { team: "Texas A&M", line: 11 }
 *   "Over 47.5"      (Total)     -> { team: "Over", line: 47.5 }
 *   "Kansas ML"      (Moneyline) -> { team: "Kansas", line: null }
 *   anything else                -> { team: pick, line: null }
 */
export type MarketKind = "spread" | "moneyline" | "total" | "dnb" | "other";

/**
 * What a sportsbook's market label means for grading. "Asian Handicap", "Run Line"
 * and "Puck Line" are spreads; a 3-way (European) handicap is not: its tie is a
 * separate outcome, so it's left for a hand grade.
 */
export function marketKind(market: string | null | undefined): MarketKind {
  const m = (market ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!m) return "other";
  if (/\b(3 way|three way|european)\b.*handicap|handicap.*\b(3 way|three way)\b/.test(m)) return "other";
  if (/draw no bet|\bdnb\b/.test(m)) return "dnb";
  if (/^(point )?spread$|handicap|^(run|puck) line$|^alt(ernate)? spread$/.test(m)) return "spread";
  if (/^(3 way |three way |2 way )?(money ?line|ml)$|^match (result|winner)$|^1x2$|^full time result$/.test(m)) return "moneyline";
  if (/^(game |match )?totals?( goals| points| runs)?$|^over ?under$|^alt(ernate)? totals?$/.test(m)) return "total";
  return "other";
}

/** A leg's market, inferred from its parsed line when no market was saved ("Real Betis -1"). */
export function legKind(leg: { market: string | null; team: string | null; line: number | null }): MarketKind {
  const k = marketKind(leg.market);
  if (k !== "other" || (leg.market ?? "").trim()) return k;
  if (leg.team === "Over" || leg.team === "Under") return leg.line != null ? "total" : "other";
  return leg.line != null ? "spread" : "other";
}

/** Labels books put after a line: "Real Betis -1 (Asian Handicap)". */
const TRAILING_LABEL = /\s*\((?:asian handicap|handicap|ah|spread|point spread|alt(?:ernate)?(?: line)?|2-way|reg(?:ular)? time|90 min(?:utes)?|full time|ft)\)\s*$/i;

export function parsePick(pick: string, market?: string | null): { team: string | null; line: number | null } {
  let p = pick.trim().replace(/[\u2212\u2013]/g, "-").replace(TRAILING_LABEL, "").trim();
  // Odds after the pick: "Real Betis -1 (+105)", "Kansas ML (-150)".
  p = p.replace(/\s*\(\s*[+-]\d{3,}\s*\)\s*$/, "");
  // "Real Betis (-1)" → "Real Betis -1"
  p = p.replace(/\(\s*([+-]?\d+(?:\.\d+)?|pk|pick|even)\s*\)\s*$/i, " $1").replace(/\s+/g, " ").trim();
  const kind = marketKind(market);
  const m = market ? (kind === "other" ? (market ?? "").toLowerCase() : kind) : "";

  const total = p.match(/^(over|under|o|u)\s*(\d+(?:\.\d+)?)$/i);
  if (total && (m === "total" || m === "")) {
    return { team: total[1].toLowerCase().startsWith("o") ? "Over" : "Under", line: Number(total[2]) };
  }

  if (m === "spread" || m === "") {
    // Unsigned lines only for a level line on an explicit spread: "Real Betis 0".
    // (Unsigned numbers are otherwise part of names: "Schalke 04", "Hannover 96".)
    const spread =
      p.match(/^(.*?)\s+([+-]\d+(?:\.\d+)?|pk|pick|even)$/i) ??
      (m === "spread" ? p.match(/^(.*?)\s+(0(?:\.0+)?)$/) : null);
    if (spread) {
      const raw = spread[2].toLowerCase();
      const line = raw === "pk" || raw === "pick" || raw === "even" ? 0 : Number(raw);
      return { team: spread[1].trim(), line };
    }
  }

  if (m === "moneyline") return { team: p.replace(/\s+(ml|moneyline)$/i, "").trim(), line: null };

  return { team: p || null, line: null };
}
