// The Stats board for core tests: the core over the sixty workouts `npm
// run timing:stats` times (#131), and the whole board read the one way the
// screens read it, in two parts (#210).
import { createForge } from "../../app/js/core/forge.js";
import { SEED_LIBRARY } from "../../app/js/core/seed-library.js";
import { createMemoryStore } from "../../app/js/store/memory-store.js";
import { sixtyWorkouts } from "../../tools/timing/sixty-workouts.js";

/** @import { Forge } from "../../app/js/core/forge.js" */
/** @import { RangeId } from "../../app/js/core/dashboard.js" */

/** Every range the board offers. @type {RangeId[]} */
export const RANGES = ["4w", "12w", "1y"];

/**
 * The core over the sixty workouts, at noon on Sunday 25 Oct 2026, the
 * board on `range`.
 * @param {RangeId} range
 */
export function forgeOverSixty(range) {
  const seed = sixtyWorkouts("2026-10-25");
  const store = createMemoryStore({
    ...seed,
    settings: [{ ...seed.settings[0], dashboardRange: range }],
  });
  const now = () => new Date(2026, 9, 25, 12, 0);
  return createForge({ store, library: SEED_LIBRARY, now });
}

/**
 * Every card on the Stats board, as one object: its first part (the range
 * and the e1RM card) and the rest, from the same one read.
 * @param {Forge} forge
 */
export async function wholeBoard(forge) {
  const { rest, ...first } = await forge.dashboardInParts();
  return { ...first, ...(await rest()) };
}
