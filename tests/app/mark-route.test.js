import { describe, expect, it } from "vitest";
import { MUSCLE_GROUPS, REGIONS } from "../../app/js/core/muscle-groups.js";
import { markId, parseMark } from "../../app/js/screens/mark.js";
import { RANGES } from "../core/board-fixture.js";

/** @import { Mark } from "../../app/js/core/dashboard.js" */

// A mark on the Stats board written as a route segment reads back as the
// same mark (#210; spec #209, story 24), so a link to it, a reload or a
// wide screen's side list opens the list it was drawn for.

// Marks of every kind, keyed by kind, so a new kind of mark can't be left
// out: the type check fails until it has some here.
/** @type {{ [K in Mark["kind"]]: Extract<Mark, { kind: K }>[] }} */
const BY_KIND = {
  "hard-sets": MUSCLE_GROUPS.flatMap(({ id }) =>
    RANGES.map((range) => ({
      kind: /** @type {const} */ ("hard-sets"),
      muscleGroup: id,
      range,
    })),
  ),
  day: [{ kind: "day", date: "2026-10-20" }],
  tonnage: [{ kind: "tonnage", week: "2026-10-19" }],
  region: REGIONS.map(({ id }) => ({
    kind: /** @type {const} */ ("region"),
    region: id,
    week: "2026-10-19",
  })),
};

/** @type {Mark[]} */
const MARKS = Object.values(BY_KIND).flat();

describe("a Stats board mark as a route segment", () => {
  it.each(MARKS.map((mark) => [markId(mark), mark]))(
    "reads %s back as the mark it was written from",
    (segment, mark) => {
      expect(parseMark(segment)).toEqual(mark);
    },
  );

  it("is written as its kind, then its parts", () => {
    expect(
      markId({ kind: "hard-sets", muscleGroup: "chest", range: "12w" }),
    ).toBe("hard-sets:chest:12w");
    expect(markId({ kind: "day", date: "2026-10-20" })).toBe("day:2026-10-20");
    expect(markId({ kind: "tonnage", week: "2026-10-19" })).toBe(
      "tonnage:2026-10-19",
    );
    expect(markId({ kind: "region", region: "push", week: "2026-10-19" })).toBe(
      "region:push:2026-10-19",
    );
  });

  it.each([
    undefined,
    "",
    "chest",
    "e1rm:bench-press",
    "hard-sets",
    "hard-sets:chest",
    "hard-sets:arms:12w",
    "hard-sets:chest:6w",
    "hard-sets:12w:chest",
    "day",
    "day:",
    "day:20 Oct",
    "day:2026-10-2",
    "tonnage:",
    "tonnage:last-week",
    "region:push",
    "region:arms:2026-10-19",
    "region:2026-10-19:push",
    "Day:2026-10-20",
    // More parts than the kind writes (#213).
    "hard-sets:chest:12w:junk",
    "day:2026-10-20:junk",
    "day:2026-10-20:",
    "tonnage:2026-10-19:junk",
    "region:push:2026-10-19:junk",
    // Dates of the right shape that aren't on the calendar (#213).
    "day:2026-13-45",
    "day:2026-02-30",
    "day:2027-02-29",
    "day:2026-00-10",
    "tonnage:2026-13-45",
    "region:push:2026-02-30",
    // A board week starts on a Monday (#213): a Tuesday and a Sunday.
    "tonnage:2026-10-20",
    "region:push:2026-10-25",
  ])("reads a malformed segment, %j, as no mark", (segment) => {
    expect(parseMark(segment)).toBeUndefined();
  });

  it.each(["2028-02-29", "2026-12-31", "2026-10-25"])(
    "reads a day on the calendar, %s, as a day mark",
    (date) => {
      expect(parseMark(`day:${date}`)).toEqual({ kind: "day", date });
    },
  );
});
