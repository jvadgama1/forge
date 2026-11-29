import { describe, expect, it } from "vitest";
import { MUSCLE_GROUPS } from "../../app/js/core/muscle-groups.js";
import { forgeOverSixty, wholeBoard } from "./board-fixture.js";

/** @import { RangeId } from "../../app/js/core/dashboard.js" */

// Every mark the Stats board draws agrees with the list behind it (#210;
// spec #209, stories 2–6): over the sixty workouts, for each range, each
// mark is opened through the core and its list's rows add up to the
// number on the card. Written against the board as it was before its
// marks moved onto shares, so it shows that move kept the agreement.

/**
 * The sum of a list's rows.
 * @param {{ value: number }[]} rows
 */
const sumOf = (rows) => rows.reduce((n, row) => n + row.value, 0);

/** @param {{ workoutId: string }[]} rows */
const idsOf = (rows) => rows.map((row) => row.workoutId);

describe.each(/** @type {RangeId[]} */ (["4w", "12w", "1y"]))(
  "every mark on the Stats board over sixty workouts, over %s",
  (range) => {
    it("lists, behind each muscle group's bar, workouts giving its hard sets a week", async () => {
      const forge = forgeOverSixty(range);
      const board = await wholeBoard(forge);
      const { muscleGroups, trainingWeeks } = board.hardSets;
      expect(muscleGroups).toHaveLength(MUSCLE_GROUPS.length);
      expect(muscleGroups.some((m) => m.perWeek > 0)).toBe(true);
      for (const bar of muscleGroups) {
        const behind = await forge.workoutsBehind({
          kind: "hard-sets",
          muscleGroup: bar.id,
          range,
        });
        assertKind(behind, "hard-sets");
        expect(behind.range, bar.id).toEqual(board.range);
        expect(sumOf(behind.workouts), bar.id).toBe(behind.total);
        expect(behind.trainingWeeks, bar.id).toBe(trainingWeeks);
        expect(behind.perWeek, bar.id).toBe(bar.perWeek);
        expect(
          behind.workouts.every((w) => w.value > 0),
          bar.id,
        ).toBe(true);
      }
    });

    it("lists, behind each day with a workout, that day's workouts and hard sets", async () => {
      const forge = forgeOverSixty(range);
      const { calendar } = await wholeBoard(forge);
      const trained = calendar.days.filter((d) => d.workoutIds.length > 0);
      expect(trained.length).toBe(calendar.trainingDays);
      expect(trained.length).toBeGreaterThan(0);
      for (const day of trained) {
        const behind = await forge.workoutsBehind({
          kind: "day",
          date: day.date,
        });
        expect(idsOf(behind.workouts), day.date).toEqual(day.workoutIds);
        expect(sumOf(behind.workouts), day.date).toBe(behind.total);
        expect(behind.total, day.date).toBe(day.hardSets);
      }
    });

    it("lists, behind each week's tonnage bar, that week's workouts and tonnage", async () => {
      const forge = forgeOverSixty(range);
      const { tonnage } = await wholeBoard(forge);
      expect(tonnage.weeks.some((w) => w.tonnage > 0)).toBe(true);
      for (const week of tonnage.weeks) {
        const behind = await forge.workoutsBehind({
          kind: "tonnage",
          week: week.start,
        });
        assertKind(behind, "tonnage");
        expect(behind.unit, week.start).toBe(tonnage.unit);
        expect(idsOf(behind.workouts), week.start).toEqual(
          week.workouts.map((w) => w.workoutId),
        );
        expect(sumOf(behind.workouts), week.start).toBe(behind.total);
        expect(behind.total, week.start).toBe(week.tonnage);
      }
    });

    it("lists, behind each region's part of each week, the workouts giving its hard sets", async () => {
      const forge = forgeOverSixty(range);
      const { regionSplit } = await wholeBoard(forge);
      const parts = regionSplit.weeks.flatMap((week) =>
        week.regions.map((part) => ({ week: week.start, part })),
      );
      expect(parts.some(({ part }) => part.hardSets > 0)).toBe(true);
      for (const { week, part } of parts) {
        const at = `${part.id} in the week of ${week}`;
        const behind = await forge.workoutsBehind({
          kind: "region",
          region: part.id,
          week,
        });
        expect(idsOf(behind.workouts), at).toEqual(part.workoutIds);
        expect(sumOf(behind.workouts), at).toBe(behind.total);
        expect(behind.total, at).toBe(part.hardSets);
      }
    });
  },
);

/**
 * Narrows a list to the kind of mark it was opened for.
 * @template {string} K
 * @template {{ kind: string }} B
 * @param {B} behind
 * @param {K} kind
 * @returns {asserts behind is Extract<B, { kind: K }>}
 */
function assertKind(behind, kind) {
  expect(behind.kind).toBe(kind);
}
