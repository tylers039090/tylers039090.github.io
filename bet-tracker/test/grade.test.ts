import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseScoreboard, toGameRow, type EspnGame } from "../src/lib/scoreboard";
import { matchGame } from "../src/lib/match";
import { cover } from "../src/lib/cover";
import { gradeBet, gradeLeg } from "../src/lib/grade";
import { parsePick } from "../src/lib/pick";
import { betNet } from "../src/lib/format";
import { settleBets } from "../src/lib/live";
import { fakeAdmin, type Tables } from "./fake-db";

const SOCCER = "soccer/all";
const soccer = parseScoreboard(
  JSON.parse(readFileSync(new URL("./fixtures/espn-soccer.json", import.meta.url), "utf8")),
  SOCCER,
);
const byId = (id: string) => soccer.find((g) => g.id === id)!;
const row = (g: EspnGame) => toGameRow(g);
const leg = (pick: string, market: string, away: string | null, home: string | null) => ({
  pick, market, away, home, ...parsePick(pick, market),
});

const ARS_TOT = "401879209";  // Arsenal @ Tottenham, Dec 6: 1-1
const LEV_RBL = "401932936";  // RB Leipzig @ Leverkusen: 3-3 at 90', 5-4 after extra time
const BOCA = "401936657";     // Gimnasia @ Boca: 0-0 at 90', Boca won 1-0 in extra time
const DAL_POR = "401933721";  // FC Dallas @ Portland: 2-2, Dallas won on penalties

// ── 90-minute score ──────────────────────────────────────────────────────

test("soccer: ESPN's score includes extra time; the 90-minute score is rebuilt from the goals", () => {
  const ars = byId(ARS_TOT);
  assert.deepEqual([ars.away.score, ars.home.score, ars.away.reg, ars.home.reg, ars.extraTime], [1, 1, 1, 1, false]);
  const lev = byId(LEV_RBL);
  assert.deepEqual([lev.away.score, lev.home.score], [5, 4]);
  assert.deepEqual([lev.away.reg, lev.home.reg, lev.extraTime], [3, 3, true]);
  const boca = byId(BOCA);
  assert.deepEqual([boca.away.reg, boca.home.reg], [0, 0]);
  const pens = byId(DAL_POR);
  assert.deepEqual([pens.away.score, pens.home.score, pens.away.reg, pens.home.reg], [2, 2, 2, 2], "shootout goals don't count");
});

test("extra time with no goal timeline: no 90-minute score, so it's left for a hand grade", () => {
  const ev = JSON.parse(readFileSync(new URL("./fixtures/espn-soccer.json", import.meta.url), "utf8"));
  const lev = ev.events.find((e: { id: string }) => e.id === LEV_RBL);
  lev.competitions[0].details = [];
  const g = parseScoreboard({ events: [lev] }, SOCCER)[0];
  assert.equal(g.away.reg, null);
  assert.equal(gradeLeg(leg("Over 2.5", "Total", "RB Leipzig", "Leverkusen"), { ...row(g), state: "post" }), null);
});

// ── names ────────────────────────────────────────────────────────────────

test("soccer names: accents, hyphens, FC and short forms", () => {
  const t = soccer.map((g) => ({ id: g.id, away: g.away, home: g.home }));
  assert.equal(matchGame("Arsenal", "Tottenham", t)?.id, ARS_TOT);
  assert.equal(matchGame("Tottenham Hotspur", "Arsenal", t)?.id, ARS_TOT, "either order");
  assert.equal(matchGame("Atletico Madrid", "Elche CF", t)?.id, "401882793");
  assert.equal(matchGame("Lorient", "Paris Saint Germain", t)?.id, "401876387");
  assert.equal(matchGame("Lorient", "PSG", t)?.id, "401876387");
  assert.equal(matchGame("Dallas", "Portland Timbers", t)?.id, DAL_POR);
  assert.equal(matchGame("RB Leipzig", "Bayer Leverkusen", t)?.id, LEV_RBL);
});

// ── grading ──────────────────────────────────────────────────────────────

test("Arsenal 3-way moneyline at Tottenham, 1-1: a draw loses", () => {
  const g = row(byId(ARS_TOT));
  assert.equal(gradeLeg(leg("Arsenal", "Moneyline", "Arsenal", "Tottenham"), g), "lost");
  assert.equal(gradeLeg(leg("Arsenal ML", "Moneyline", null, null), g), "lost");
  assert.equal(gradeLeg(leg("Tottenham", "Moneyline", "Arsenal", "Tottenham"), g), "lost");
  assert.equal(gradeLeg(leg("Draw", "Moneyline", "Arsenal", "Tottenham"), g), "won");
  assert.equal(gradeLeg(leg("Arsenal", "Draw No Bet", "Arsenal", "Tottenham"), g), "push");
  assert.equal(gradeLeg(leg("Under 2.5", "Total", "Arsenal", "Tottenham"), g), "won");
  assert.equal(gradeLeg(leg("Arsenal +0.5", "Spread", "Arsenal", "Tottenham"), g), "won");
  assert.equal(gradeLeg(leg("Arsenal -0.25", "Spread", "Arsenal", "Tottenham"), g), null, "quarter lines go by hand");
  assert.equal(cover(leg("Arsenal", "Moneyline", "Arsenal", "Tottenham"), g)!.text, "Arsenal: drew (draw loses)");
  assert.equal(cover(leg("Draw", "Moneyline", "Arsenal", "Tottenham"), g)!.text, "Draw: drawn");
});

test("extra-time goals don't count: Leipzig won 5-4 AET but the bet saw a 3-3 draw", () => {
  const g = row(byId(LEV_RBL));
  assert.equal(gradeLeg(leg("RB Leipzig", "Moneyline", "RB Leipzig", "Bayer Leverkusen"), g), "lost");
  assert.equal(gradeLeg(leg("Draw", "Moneyline", "RB Leipzig", "Bayer Leverkusen"), g), "won");
  assert.equal(gradeLeg(leg("Over 6.5", "Total", "RB Leipzig", "Bayer Leverkusen"), g), "lost", "6 goals at 90', not 9");
  assert.equal(cover(leg("RB Leipzig", "Moneyline", "RB Leipzig", "Bayer Leverkusen"), g)!.text, "RB Leipzig: drew (draw loses) at 90'");
  assert.equal(gradeLeg(leg("Boca Juniors", "Moneyline", "Gimnasia La Plata", "Boca Juniors"), row(byId(BOCA))), "lost");
  assert.equal(gradeLeg(leg("FC Dallas", "Moneyline", "FC Dallas", "Portland Timbers"), row(byId(DAL_POR))), "lost", "won on pens, drew at 90'");
});

test("US sports: a tie on the moneyline pushes; unsettled games and props aren't graded", () => {
  const nfl = { league: "football/nfl", away: "Seattle Seahawks", home: "Arizona Cardinals", away_score: 20, home_score: 20, state: "post" as const };
  assert.equal(gradeLeg(leg("Seattle", "Moneyline", "Seattle", "Arizona"), nfl), "push");
  assert.equal(gradeLeg(leg("Seattle -3", "Spread", "Seattle", "Arizona"), { ...nfl, away_score: 23 }), "push");
  assert.equal(gradeLeg(leg("Seattle -3", "Spread", "Seattle", "Arizona"), { ...nfl, away_score: 24 }), "won");
  assert.equal(gradeLeg(leg("Seattle -3", "Spread", "Seattle", "Arizona"), { ...nfl, state: "in" }), null);
  assert.equal(gradeLeg(leg("Draw", "Moneyline", "Seattle", "Arizona"), nfl), null);
  assert.equal(gradeLeg(leg("Geno Smith 250+ yds", "Prop", "Seattle", "Arizona"), nfl), null);
});

test("bet grading: singles, parlays, and a parlay with a pushed leg pays at the reduced odds", () => {
  const L = (result: "won" | "lost" | "push" | null, odds: number | null = -110) => ({ result, odds });
  assert.deepEqual(gradeBet({ type: "single", stake: 10, legs: [L("lost")] }), { status: "lost", payout: null });
  assert.equal(gradeBet({ type: "single", stake: 10, legs: [L(null)] }), null);
  assert.deepEqual(gradeBet({ type: "parlay", stake: 10, legs: [L("lost"), L(null)] }), { status: "lost", payout: null }, "one loss ends a parlay");
  assert.equal(gradeBet({ type: "parlay", stake: 10, legs: [L("won"), L(null)] }), null);
  assert.deepEqual(gradeBet({ type: "parlay", stake: 10, legs: [L("push"), L("push")] }), { status: "push", payout: null });
  assert.deepEqual(gradeBet({ type: "parlay", stake: 10, legs: [L("won"), L("won")] }), { status: "won", payout: null });

  const reduced = gradeBet({ type: "parlay", stake: 10, legs: [L("won", -110), L("push"), L("won", 150)] })!;
  assert.equal(reduced.status, "won");
  assert.equal(reduced.payout, 47.73); // 10 × 1.909 × 2.5
  assert.equal(betNet({ status: "won", stake: 10, to_win: 99, payout: reduced.payout }), 37.73);
  assert.equal(gradeBet({ type: "parlay", stake: 10, legs: [L("won", null), L("push")] }), null, "no leg odds: grade by hand");
});

test("Real Betis spreads that land on the number push, however the line is written", () => {
  // ESPN: Real Betis 6, Atlético Madrid 5 (Dec 6); Como 0, Real Betis 0 (Dec 9).
  const atm = { league: SOCCER, away: "Real Betis", home: "Atlético Madrid", away_short: "Betis", home_short: "Atlético", away_score: 6, home_score: 5, state: "post" as const };
  const como = { league: SOCCER, away: "Como", home: "Real Betis", away_short: "Como", home_short: "Betis", away_score: 0, home_score: 0, state: "post" as const };
  for (const [pick, market] of [
    ["Real Betis -1", "Spread"], ["Real Betis -1.0", "Spread"], ["Real Betis (-1)", "Spread"],
    ["Real Betis −1", "Spread"], ["Betis -1", "Spread"], ["Real Betis -1 (Asian Handicap)", "Spread"],
    ["Real Betis -1 (+105)", "Spread"], ["Real Betis -1", "Asian Handicap"], ["Real Betis -1", "Handicap"],
    ["Atletico Madrid +1", "Spread"], ["Real Betis -1", ""],
  ]) {
    assert.equal(gradeLeg(leg(pick, market, "Real Betis", "Atletico Madrid"), atm), "push", `${pick} [${market}]`);
  }
  for (const pick of ["Real Betis 0", "Real Betis 0.0", "Real Betis (0)", "Real Betis +0", "Real Betis PK", "Como 0"]) {
    assert.equal(gradeLeg(leg(pick, "Spread", "Como", "Real Betis"), como), "push", pick);
  }
  assert.equal(cover(leg("Real Betis (-1)", "Spread", "Real Betis", "Atletico Madrid"), atm)!.text, "Real Betis (-1): push");
  assert.equal(gradeLeg(leg("Real Betis -1.5", "Spread", "Real Betis", "Atletico Madrid"), atm), "lost");
  assert.equal(gradeLeg(leg("Real Betis -0.5", "Spread", "Real Betis", "Atletico Madrid"), atm), "won");
  assert.equal(gradeLeg(leg("Real Betis -1", "3-Way Handicap", "Real Betis", "Atletico Madrid"), atm), null, "3-way handicap: by hand");
});

test("pick parsing keeps numbers that belong to names", () => {
  assert.deepEqual(parsePick("Schalke 04", "Moneyline"), { team: "Schalke 04", line: null });
  assert.deepEqual(parsePick("Hannover 96 +1", "Spread"), { team: "Hannover 96", line: 1 });
  assert.deepEqual(parsePick("Kansas ML (-150)", "Moneyline"), { team: "Kansas", line: null });
  assert.deepEqual(parsePick("Over 2.5 (+110)", "Total"), { team: "Over", line: 2.5 });
});

// ── auto-settle ──────────────────────────────────────────────────────────

function seed(): Tables {
  const bet = (id: string, extra: Record<string, unknown> = {}) => ({
    id, user_id: "u1", date: "2026-12-06", sport: "Soccer", status: "open", is_future: false,
    type: "single", stake: 25, odds: 120, to_win: 30, no_auto: false, settled_by: null, payout: null, ...extra,
  });
  const l = (id: string, bet_id: string, pick: string, market: string, game_id: string | null, extra: Record<string, unknown> = {}) => ({
    id, bet_id, ...leg(pick, market, "Arsenal", "Tottenham"), game_id, odds: null, result: null, ...extra,
  });
  return {
    bets: [
      bet("b-ars"),
      bet("b-draw"),
      bet("b-undone", { no_auto: true }),
      bet("b-par", { type: "parlay" }),
      bet("b-won", { status: "won", settled_by: "manual" }),
    ],
    legs: [
      l("l-ars", "b-ars", "Arsenal", "Moneyline", ARS_TOT),
      l("l-draw", "b-draw", "Draw", "Moneyline", ARS_TOT),
      l("l-undone", "b-undone", "Arsenal", "Moneyline", ARS_TOT),
      l("l-par1", "b-par", "Under 2.5", "Total", ARS_TOT, { odds: -120 }),
      l("l-par2", "b-par", "Leeds", "Moneyline", null, { away: "Leeds", home: "Everton" }),
      l("l-won", "b-won", "Arsenal", "Moneyline", ARS_TOT),
    ],
    futures_info: [],
    games: [{ ...row(byId(ARS_TOT)) }],
    poller_state: [{ id: 1 }],
  };
}

test("auto-settle: the Arsenal bet is graded lost from the final, and a Draw bet won", async () => {
  const db = seed();
  const { client } = fakeAdmin(db);
  const r = await settleBets(client);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.settled.sort(), ["b-ars", "b-draw"]);
  const bet = (id: string) => db.bets.find((b) => b.id === id)!;
  const legOf = (id: string) => db.legs.find((x) => x.id === id)!;
  assert.deepEqual([bet("b-ars").status, bet("b-ars").settled_by, legOf("l-ars").result], ["lost", "auto", "lost"]);
  assert.deepEqual([bet("b-draw").status, legOf("l-draw").result], ["won", "won"]);
  assert.equal(bet("b-undone").status, "open", "reopened after an auto-grade: left for a hand grade");
  assert.equal(legOf("l-undone").result, null);
  assert.equal(bet("b-par").status, "open", "parlay waits for its other leg");
  assert.equal(legOf("l-par1").result, "won", "but the finished leg shows its result");
  assert.equal(legOf("l-won").result, null, "settled bets are left alone");

  const again = await settleBets(client);
  assert.deepEqual(again.settled, [], "nothing graded twice");
});

test("auto-settle skips games that aren't final", async () => {
  const db = seed();
  db.games[0] = { ...db.games[0], state: "in", detail: "74'" };
  const { client } = fakeAdmin(db);
  const r = await settleBets(client);
  assert.deepEqual(r.settled, []);
  assert.equal(db.bets[0].status, "open");
});
