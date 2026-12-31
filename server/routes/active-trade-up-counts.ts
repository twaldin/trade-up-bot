import type pg from "pg";
import { BOARD_DELAY_SECONDS } from "../../shared/board-delay.js";
import { API_MAX_PER_COLLECTION_COMBO } from "./dn-diversity.js";
import { keepListingDisjoint, loadListingIds } from "./listing-disjoint.js";

/**
 * Redis key the API and the daemon share. `v2` because `active_profitable_trade_ups`
 * now counts separate trade-ups: a daemon still running older code keeps writing the
 * old number, and must not feed it to a page that labels it "profitable right now".
 */
export const GLOBAL_STATS_CACHE_KEY = "global_stats:v2";

/** Rows a visitor can still open: not sold, stale, or partial. */
export const ACTIVE_TRADE_UP_COUNT_SQL =
  "SELECT COUNT(*)::int AS total FROM trade_ups WHERE listing_status = 'active' AND is_theoretical = false";

/** Profitable rows a free visitor can open, in board order, with the board's cap per collection combo. */
const PROFITABLE_CANDIDATES_SQL = `
  SELECT id FROM (
    SELECT id, trade_up_score,
      ROW_NUMBER() OVER (PARTITION BY collection_names ORDER BY trade_up_score DESC NULLS LAST, id DESC) AS combo_rank
    FROM trade_ups
    WHERE listing_status = 'active' AND is_theoretical = false AND profit_cents > 0
      AND created_at <= NOW() - INTERVAL '${BOARD_DELAY_SECONDS} seconds'
  ) ranked
  WHERE combo_rank <= ${API_MAX_PER_COLLECTION_COMBO}
  ORDER BY trade_up_score DESC NULLS LAST, id DESC`;

/**
 * `profitable` counts trade-ups a buyer could complete side by side. Thousands of
 * profitable rows can be one listing set reshuffled, so rows that share a listing
 * count once, the way the default board shows them. The number is public, so rows
 * still inside the free delay are not counted: a visitor could not find them.
 */
export async function loadActiveTradeUpCounts(pool: pg.Pool): Promise<{ total: number; profitable: number }> {
  const [{ rows: [row] }, { rows: candidates }] = await Promise.all([
    pool.query<{ total: number }>(ACTIVE_TRADE_UP_COUNT_SQL),
    pool.query<{ id: number }>(PROFITABLE_CANDIDATES_SQL),
  ]);
  const ids = candidates.map((candidate) => Number(candidate.id));
  return {
    total: Number(row?.total) || 0,
    profitable: keepListingDisjoint(ids, await loadListingIds(pool, ids), ids.length).length,
  };
}

/** Meta description for /trade-ups. `counts` must be the active-only query. */
export function tradeUpsHubDescription(counts: { total: number; profitable: number }): string {
  const profitable = counts.profitable.toLocaleString("en-US");
  const total = counts.total.toLocaleString("en-US");
  const noun = counts.profitable === 1 ? "CS2 trade-up" : "CS2 trade-ups";
  return `${profitable} ${noun} with positive expected profit after fees right now, from ${total} listing combinations tracked.`;
}
