import { describe, expect, it } from "vitest";
import { forgeOverSixty, wholeBoard } from "./board-fixture.js";

/** @import { RangeId } from "../../app/js/core/dashboard.js" */

// The Stats board's numbers over the sixty workouts `npm run timing:stats`
// times (#131), pinned as the board drew them before it was made faster, so
// a change for speed can't change what any card shows. The board is read
// in its two parts, as the screens read it, and put back together (#210).

describe("the Stats board over sixty workouts (#131)", () => {
  it.each(/** @type {RangeId[]} */ (["4w", "12w", "1y"]))(
    "shows the numbers it always has, over %s",
    async (range) => {
      expect(await wholeBoard(forgeOverSixty(range))).toMatchSnapshot();
    },
  );
});

describe("the board in two parts (#131)", () => {
  it.each(/** @type {RangeId[]} */ (["4w", "12w", "1y"]))(
    "gives the range and the e1RM card first and the other cards after, over %s",
    async (range) => {
      const { rest, ...first } = await forgeOverSixty(range).dashboardInParts();
      expect(Object.keys(first).sort()).toEqual(["e1rm", "range"]);
      expect(Object.keys(await rest()).sort()).toEqual([
        "calendar",
        "hardSets",
        "records",
        "regionSplit",
        "tonnage",
      ]);
    },
  );
});
