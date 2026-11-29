import { assert, describe, expect, it } from "vitest";
import { createForge } from "../../app/js/core/forge.js";
import { createMemoryStore } from "../../app/js/store/memory-store.js";
import { wholeBoard } from "./board-fixture.js";
import { library as strength } from "./library-fixture.js";

/** @import { Workout, WorkoutSet } from "../../app/js/core/types.js" */

/**
 * The strength fixture, an assisted exercise (no e1RM), a bodyweight one
 * (its e1RM counts the body weight on the day), a timed hold and cardio, as
 * in #19.
 */
const library = [
  ...strength,
  /** @type {import("../../app/js/core/types.js").Exercise} */ ({
    id: "assisted-dip",
    name: "Assisted Dip",
    type: "assisted",
    primary: ["triceps"],
    secondary: ["chest"],
    body: "upper",
  }),
  /** @type {import("../../app/js/core/types.js").Exercise} */ ({
    id: "pull-up",
    name: "Pull-up",
    type: "bodyweight-reps",
    primary: ["lats-upper-back"],
    secondary: ["biceps"],
    body: "upper",
  }),
  /** @type {import("../../app/js/core/types.js").Exercise} */ ({
    id: "plank",
    name: "Plank",
    type: "timed",
    primary: ["abs"],
    secondary: [],
    body: "upper",
  }),
  /** @type {import("../../app/js/core/types.js").Exercise} */ ({
    id: "treadmill",
    name: "Treadmill",
    type: "cardio",
    primary: ["quads"],
    secondary: [],
    body: "lower",
  }),
];

/**
 * `n` working sets of 100 lb × 10.
 * @param {number} n
 * @param {Partial<WorkoutSet>} [more]
 */
const sets = (n, more = {}) =>
  Array.from({ length: n }, () => set(100, 10, more));

/**
 * A muscle group's row on the hard-sets card.
 * @param {Awaited<ReturnType<typeof wholeBoard>>} board
 * @param {string} id
 */
const muscleGroup = (board, id) =>
  board.hardSets.muscleGroups.find((m) => m.id === id);

/**
 * A set of `load` lb × `reps`, with optional flags.
 * @param {number} load
 * @param {number} reps
 * @param {Partial<WorkoutSet>} [more]
 * @returns {WorkoutSet}
 */
const set = (load, reps, more = {}) => ({
  load,
  unit: "lb",
  reps,
  loggedAt: "2026-10-01T18:00:00.000Z",
  ...more,
});

/**
 * A finished workout on `date` with one exercise's sets.
 * @param {string} id
 * @param {string} date YYYY-MM-DD
 * @param {string} exerciseId
 * @param {WorkoutSet[]} sets
 * @param {string} [startedAt] defaults to 18:00 UTC that date
 * @returns {Workout}
 */
const past = (
  id,
  date,
  exerciseId,
  sets,
  startedAt = `${date}T18:00:00.000Z`,
) => ({
  id,
  date,
  startedAt,
  finishedAt: startedAt.replace("T18", "T19"),
  gymId: "gym",
  entries: [{ exerciseId, sets }],
});

/**
 * The same workout, still in progress.
 * @param {Workout} workout
 * @returns {Workout}
 */
// eslint-disable-next-line no-unused-vars -- left out on purpose
const inProgress = ({ finishedAt, ...workout }) => workout;

/**
 * Points with values to 2 decimal places: loads compare through kg, so a
 * worked 180 comes back as 179.99999999999997.
 * @param {{ value: number }[] | undefined} points
 */
const toCents = (points) =>
  points?.map((p) => ({ ...p, value: Math.round(p.value * 100) / 100 }));

/**
 * The core over a store holding `workouts`, on Wednesday 28 Oct 2026 at
 * 18:00, in the week of Monday 26 Oct to Sunday 1 Nov.
 * @param {Workout[]} workouts
 */
async function withWorkouts(...workouts) {
  const store = createMemoryStore();
  for (const w of workouts) await store.put("workouts", w);
  const now = () => new Date(2026, 9, 28, 18, 0);
  return { f: createForge({ store, library, now }), store, now };
}

describe("dashboard range (spec #80; #82)", () => {
  it("covers 12 whole Monday-to-Sunday weeks by default, ending with the current week", async () => {
    const { f } = await withWorkouts();
    expect((await wholeBoard(f)).range).toEqual({
      id: "12w",
      weeks: 12,
      from: "2026-08-10",
      to: "2026-11-01",
    });
  });

  it("covers 4 weeks or a year when chosen", async () => {
    const { f } = await withWorkouts();
    await f.chooseDashboard({ range: "4w" });
    expect((await wholeBoard(f)).range).toEqual({
      id: "4w",
      weeks: 4,
      from: "2026-10-05",
      to: "2026-11-01",
    });
    await f.chooseDashboard({ range: "1y" });
    expect((await wholeBoard(f)).range).toEqual({
      id: "1y",
      weeks: 52,
      from: "2025-11-03",
      to: "2026-11-01",
    });
  });

  it("counts workouts from the first day of 4 weeks or a year back", async () => {
    const { f } = await withWorkouts(
      past("1y-out", "2025-11-02", "bench-press", [set(150, 6)]),
      past("1y-in", "2025-11-03", "bench-press", [set(150, 6)]),
      past("4w-out", "2026-10-04", "bench-press", [set(150, 6)]),
      past("4w-in", "2026-10-05", "bench-press", [set(150, 6)]),
    );
    const shown = async () =>
      (await wholeBoard(f)).e1rm?.points.map((p) => p.workoutId);
    await f.chooseDashboard({ range: "4w" });
    expect(await shown()).toEqual(["4w-in"]);
    await f.chooseDashboard({ range: "1y" });
    expect(await shown()).toEqual(["1y-in", "4w-out", "4w-in"]);
  });

  it("remembers the range chosen, on every device", async () => {
    const { f, store, now } = await withWorkouts();
    await f.chooseDashboard({ range: "4w" });
    const later = createForge({ store, library, now });
    expect((await wholeBoard(later)).range.id).toBe("4w");
  });

  it("starts the week on Monday, so a Monday or a Sunday today keeps its week", async () => {
    const store = createMemoryStore();
    const on = (/** @type {number} */ day) =>
      createForge({ store, library, now: () => new Date(2026, 9, day, 9) });
    expect((await wholeBoard(on(26))).range.to).toBe("2026-11-01");
    expect((await wholeBoard(on(25))).range.to).toBe("2026-10-25");
  });
});

describe("dashboard e1RM trend (spec #80; #82)", () => {
  it("shows each finished workout's best e1RM in the range, back-dated ones on their own date", async () => {
    const { f } = await withWorkouts(
      past("before", "2026-08-09", "bench-press", [set(200, 5)]),
      past("first-day", "2026-08-10", "bench-press", [set(150, 6)]),
      past("oct-1", "2026-10-01", "bench-press", [
        set(100, 12, { warmUp: true }),
        set(150, 9),
        set(150, 7),
      ]),
      // Logged on Oct 27 for Oct 5.
      past(
        "back-dated",
        "2026-10-05",
        "bench-press",
        [set(165, 6)],
        "2026-10-27T18:00:00.000Z",
      ),
      inProgress(past("today", "2026-10-28", "bench-press", [set(225, 5)])),
    );
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.exerciseId).toBe("bench-press");
    expect(e1rm?.unit).toBe("lb");
    expect(toCents(e1rm?.points)).toEqual([
      { workoutId: "first-day", date: "2026-08-10", value: 180 },
      { workoutId: "oct-1", date: "2026-10-01", value: 195 },
      { workoutId: "back-dated", date: "2026-10-05", value: 198 },
    ]);
  });

  it("leads with the latest e1RM and the change since the range's first, in whole weeks", async () => {
    const { f } = await withWorkouts(
      past("aug-10", "2026-08-10", "bench-press", [set(150, 6)]), // 180
      past("oct-1", "2026-10-01", "bench-press", [set(150, 9)]), // 195
      past("oct-5", "2026-10-05", "bench-press", [set(165, 6)]), // 198
    );
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.latest).toBeCloseTo(198, 2);
    expect(e1rm?.change?.value).toBeCloseTo(18, 2);
    expect(e1rm?.change?.weeks).toBe(8); // Aug 10 to Oct 5: 56 days
  });

  it("has no change with only one workout in the range", async () => {
    const { f } = await withWorkouts(
      past("aug-3", "2026-08-03", "bench-press", [set(150, 6)]),
      past("oct-5", "2026-10-05", "bench-press", [set(165, 6)]),
    );
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.latest).toBeCloseTo(198, 2);
    expect(e1rm?.change).toBeUndefined();
  });

  it("offers the exercises with an e1RM from finished workouts, by name", async () => {
    const { f } = await withWorkouts(
      past("old", "2025-01-06", "lat-pulldown", [set(120, 10)]),
      past("dips", "2026-10-20", "assisted-dip", [set(40, 8)]),
      past("warm-up only", "2026-10-21", "leg-press", [
        set(200, 10, { warmUp: true }),
      ]),
      past("bench", "2026-10-22", "bench-press", [set(150, 6)]),
      inProgress(
        past("today", "2026-10-28", "incline-db-press", [set(50, 10)]),
      ),
    );
    expect((await wholeBoard(f)).e1rm?.choices).toEqual([
      { id: "bench-press", name: "Bench Press" },
      { id: "lat-pulldown", name: "Lat Pulldown" },
    ]);
  });

  it("starts on the exercise with an e1RM done most recently", async () => {
    const { f } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(150, 6)]),
      past("legs", "2026-10-22", "leg-press", [set(300, 10)]),
      past("dips", "2026-10-23", "assisted-dip", [set(40, 8)]),
    );
    expect((await wholeBoard(f)).e1rm?.exerciseId).toBe("leg-press");
  });

  it("remembers the exercise chosen, on every device", async () => {
    const { f, store, now } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(150, 6)]),
      past("legs", "2026-10-22", "leg-press", [set(300, 10)]),
    );
    await f.chooseDashboard({ exerciseId: "bench-press" });
    const later = createForge({ store, library, now });
    expect((await wholeBoard(later)).e1rm?.exerciseId).toBe("bench-press");
  });

  it("falls back to the most recent when the one chosen no longer has an e1RM", async () => {
    const { f, store } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(150, 6)]),
      past("legs", "2026-10-22", "leg-press", [set(300, 10)]),
    );
    await f.chooseDashboard({ exerciseId: "bench-press" });
    await store.remove("workouts", "bench");
    expect((await wholeBoard(f)).e1rm?.exerciseId).toBe("leg-press");
  });

  it("keeps a chosen exercise with nothing in the range, with no points to draw", async () => {
    const { f } = await withWorkouts(
      past("bench", "2026-03-02", "bench-press", [set(150, 6)]),
      past("legs", "2026-10-22", "leg-press", [set(300, 10)]),
    );
    await f.chooseDashboard({ exerciseId: "bench-press" });
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.exerciseId).toBe("bench-press");
    expect(e1rm?.points).toEqual([]);
    expect(e1rm?.latest).toBeUndefined();
  });

  it("has no e1RM card until a finished workout has an e1RM", async () => {
    const { f } = await withWorkouts(
      past("dips", "2026-10-23", "assisted-dip", [set(40, 8)]),
      inProgress(past("today", "2026-10-28", "bench-press", [set(150, 6)])),
    );
    expect((await wholeBoard(f)).e1rm).toBeUndefined();
  });

  it("counts the body weight on the day for a bodyweight exercise", async () => {
    const { f } = await withWorkouts(
      past("pull-ups", "2026-10-20", "pull-up", [set(20, 6)]),
    );
    await f.addBodyWeight({ date: "2026-10-01", load: 180, unit: "lb" });
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.latest).toBeCloseTo(240, 2); // (180 + 20) × (1 + 6/30)
    expect(toCents(e1rm?.points)).toEqual([
      { workoutId: "pull-ups", date: "2026-10-20", value: 240 },
    ]);
  });

  it("starts on the most recently logged exercise with an e1RM in the latest workout", async () => {
    const { f } = await withWorkouts(
      {
        ...past("today", "2026-10-27", "bench-press", []),
        entries: [
          // Only warm-ups today, though bench had an e1RM last month.
          {
            exerciseId: "bench-press",
            sets: [set(95, 10, { warmUp: true })],
          },
          {
            exerciseId: "lat-pulldown",
            sets: [set(120, 10, { loggedAt: "2026-10-27T18:10:00.000Z" })],
          },
          {
            exerciseId: "leg-press",
            sets: [set(300, 10, { loggedAt: "2026-10-27T18:40:00.000Z" })],
          },
        ],
      },
      past("last month", "2026-09-29", "bench-press", [set(150, 6)]),
    );
    expect((await wholeBoard(f)).e1rm?.exerciseId).toBe("leg-press");
  });

  it("offers no exercise that is no longer in the library", async () => {
    const { f } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(150, 6)]),
      past("gone", "2026-10-22", "deleted-exercise", [set(100, 8)]),
    );
    await f.chooseDashboard({ exerciseId: "deleted-exercise" });
    const { e1rm } = await wholeBoard(f);
    expect(e1rm?.exerciseId).toBe("bench-press");
    expect(e1rm?.choices.map((c) => c.id)).toEqual(["bench-press"]);
  });

  it("names the exercise shown", async () => {
    const { f } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(150, 6)]),
    );
    expect((await wholeBoard(f)).e1rm?.name).toBe("Bench Press");
  });
});

describe("dashboard hard sets (spec #80; #83)", () => {
  it("counts a set 1 for each primary muscle group and 0.5 for each secondary", async () => {
    // Bench Press: chest primary; triceps and front delts secondary.
    const { f } = await withWorkouts(
      past("bench", "2026-10-27", "bench-press", sets(4)),
    );
    const board = await wholeBoard(f);
    expect(muscleGroup(board, "chest")?.perWeek).toBe(4);
    expect(muscleGroup(board, "triceps")?.perWeek).toBe(2);
    expect(muscleGroup(board, "front-delts")?.perWeek).toBe(2);
    expect(muscleGroup(board, "quads")?.perWeek).toBe(0);
  });

  it("leaves out warm-ups, sets logged at RIR 4+ and cardio, as decided on #80", async () => {
    const { f } = await withWorkouts({
      ...past("mixed", "2026-10-27", "triceps-pushdown", []),
      entries: [
        {
          exerciseId: "triceps-pushdown",
          sets: [
            set(40, 12, { warmUp: true }), // out
            set(60, 10, { rir: 4 }), // out: 4 means 4 or more
            set(60, 10, { rir: 3 }), // in
            set(60, 10), // in: no RIR recorded
            set(40, 15, { drop: true }), // in: not a warm-up
          ],
        },
        // A timed hold has no RIR and counts.
        { exerciseId: "plank", sets: [{ ...set(0, 0), seconds: 60 }] },
        // Cardio never counts, though tagged with quads.
        { exerciseId: "treadmill", sets: [{ ...set(0, 0), seconds: 600 }] },
      ],
    });
    const board = await wholeBoard(f);
    expect(muscleGroup(board, "triceps")?.perWeek).toBe(3);
    expect(muscleGroup(board, "abs")?.perWeek).toBe(1);
    expect(muscleGroup(board, "quads")?.perWeek).toBe(0);
  });

  it("averages over the weeks with a workout, so a break doesn't lower it", async () => {
    // Three training weeks in twelve, with nine weeks off between them.
    const { f } = await withWorkouts(
      past("aug", "2026-08-11", "bench-press", sets(3)),
      past("oct-20", "2026-10-20", "bench-press", sets(3)),
      past("oct-22", "2026-10-22", "bench-press", sets(2)), // same week
      past("oct-27", "2026-10-27", "bench-press", sets(2)),
    );
    const board = await wholeBoard(f);
    expect(board.hardSets.trainingWeeks).toBe(3);
    expect(muscleGroup(board, "chest")?.perWeek).toBe(3.3); // 10 / 3, to 0.1
  });

  it("lists all 17 muscle groups by region, those with none at 0", async () => {
    const { f } = await withWorkouts();
    const { muscleGroups } = (await wholeBoard(f)).hardSets;
    expect(muscleGroups.map((m) => [m.region, m.id])).toEqual([
      ["push", "chest"],
      ["push", "front-delts"],
      ["push", "side-delts"],
      ["push", "triceps"],
      ["pull", "rear-delts"],
      ["pull", "biceps"],
      ["pull", "forearms"],
      ["pull", "lats-upper-back"],
      ["pull", "traps"],
      ["legs", "glutes"],
      ["legs", "quads"],
      ["legs", "hamstrings"],
      ["legs", "adductors"],
      ["legs", "calves"],
      ["core", "lower-back"],
      ["core", "abs"],
      ["core", "obliques"],
    ]);
    expect(muscleGroups.every((m) => m.perWeek === 0)).toBe(true);
  });

  it("says whether each is under, in or over the 10-20 band", async () => {
    /** @param {Workout[]} workouts */
    const band = async (...workouts) =>
      muscleGroup(
        await wholeBoard((await withWorkouts(...workouts)).f),
        "triceps",
      )?.band;
    // Triceps Pushdown works only the triceps; two weeks halve a total.
    const twoWeeks = (/** @type {number} */ a, /** @type {number} */ b) => [
      past("w1", "2026-10-20", "triceps-pushdown", sets(a)),
      past("w2", "2026-10-27", "triceps-pushdown", sets(b)),
    ];
    expect(await band(...twoWeeks(10, 9))).toBe("under"); // 9.5
    expect(await band(...twoWeeks(10, 10))).toBe("in"); // 10
    expect(await band(...twoWeeks(20, 20))).toBe("in"); // 20
    expect(await band(...twoWeeks(21, 20))).toBe("over"); // 20.5
  });
});

describe("workouts behind a mark (spec #80; #84)", () => {
  it("lists the workouts behind a muscle group's bar, newest first, with the hard sets each gave", async () => {
    const { f } = await withWorkouts(
      past("old", "2026-08-03", "bench-press", sets(5)), // before the range
      past("oct-20", "2026-10-20", "bench-press", sets(4)), // chest 4
      {
        ...past("oct-22", "2026-10-22", "incline-db-press", sets(3)),
        entries: [
          { exerciseId: "incline-db-press", sets: sets(3) }, // chest 3
          { exerciseId: "assisted-dip", sets: sets(1) }, // chest 0.5
        ],
      },
      past("oct-27", "2026-10-27", "lat-pulldown", sets(5)), // no chest
      inProgress(past("today", "2026-10-28", "bench-press", sets(3))),
    );
    const behind = await f.workoutsBehind({
      kind: "hard-sets",
      muscleGroup: "chest",
      range: "12w",
    });
    assert(behind.kind === "hard-sets");
    expect(behind.workouts).toEqual([
      {
        workoutId: "oct-22",
        date: "2026-10-22",
        gymId: "gym",
        title: "Freestyle",
        value: 3.5,
      },
      {
        workoutId: "oct-20",
        date: "2026-10-20",
        gymId: "gym",
        title: "Freestyle",
        value: 4,
      },
    ]);
    expect(behind.total).toBe(7.5);
    expect(behind.trainingWeeks).toBe(2); // Oct 19 and Oct 26 weeks
    expect(behind.perWeek).toBe(3.8); // 7.5 / 2, as the bar shows
    expect(muscleGroup(await wholeBoard(f), "chest")?.perWeek).toBe(3.8);
  });

  it("covers the range the mark was made in", async () => {
    const { f } = await withWorkouts(
      past("sep", "2026-09-15", "bench-press", sets(4)),
      past("oct", "2026-10-20", "bench-press", sets(4)),
    );
    const behind = await f.workoutsBehind({
      kind: "hard-sets",
      muscleGroup: "chest",
      range: "4w",
    });
    assert(behind.kind === "hard-sets");
    expect(behind.range.id).toBe("4w");
    expect(behind.workouts.map((w) => w.workoutId)).toEqual(["oct"]);
  });
});

describe("dashboard calendar (spec #80; #86)", () => {
  /**
   * A day on the calendar card.
   * @param {Awaited<ReturnType<typeof wholeBoard>>} board
   * @param {string} date
   */
  const day = (board, date) => board.calendar.days.find((d) => d.date === date);

  it("shades each day by its hard sets, a cardio-only day as trained", async () => {
    const { f } = await withWorkouts(
      past("9", "2026-10-01", "bench-press", sets(9)),
      past("10", "2026-10-02", "bench-press", sets(10)),
      past("19", "2026-10-05", "bench-press", sets(19)),
      past("20", "2026-10-06", "bench-press", sets(20)),
      past("29", "2026-10-07", "bench-press", sets(29)),
      past("30", "2026-10-08", "bench-press", sets(30)),
      past("cardio", "2026-10-09", "treadmill", [
        { ...set(0, 0), seconds: 1200 },
      ]),
    );
    const board = await wholeBoard(f);
    expect(day(board, "2026-10-03")?.level).toBe(0); // no workout
    expect(day(board, "2026-10-01")?.level).toBe(1);
    expect(day(board, "2026-10-02")?.level).toBe(2);
    expect(day(board, "2026-10-05")?.level).toBe(2);
    expect(day(board, "2026-10-06")?.level).toBe(3);
    expect(day(board, "2026-10-07")?.level).toBe(3);
    expect(day(board, "2026-10-08")?.level).toBe(4);
    expect(day(board, "2026-10-09")).toMatchObject({ level: 1, hardSets: 0 });
  });

  it("counts a set once, whatever muscle groups it works", async () => {
    // Bench Press: chest primary, two secondaries; still 4 hard sets.
    const { f } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", sets(4)),
    );
    expect(day(await wholeBoard(f), "2026-10-20")?.hardSets).toBe(4);
  });

  it("adds up a day's two workouts", async () => {
    const { f } = await withWorkouts(
      past(
        "am",
        "2026-10-20",
        "bench-press",
        sets(6),
        "2026-10-20T07:00:00.000Z",
      ),
      past("pm", "2026-10-20", "leg-press", sets(5)),
    );
    expect(day(await wholeBoard(f), "2026-10-20")).toMatchObject({
      level: 2,
      hardSets: 11,
      workoutIds: ["pm", "am"],
    });
  });

  it("has every day of the range, Monday first, the rest of this week to come", async () => {
    const { f } = await withWorkouts();
    const { days } = (await wholeBoard(f)).calendar;
    expect(days).toHaveLength(84); // 12 weeks
    expect(days[0].date).toBe("2026-08-10"); // a Monday
    expect(days.at(-1)?.date).toBe("2026-11-01");
    expect(days.find((d) => d.date === "2026-10-28")?.future).toBe(false);
    expect(days.find((d) => d.date === "2026-10-29")?.future).toBe(true);
  });

  it("counts the finished workouts in the range, and the days they're on", async () => {
    const { f } = await withWorkouts(
      past("before", "2026-08-09", "bench-press", sets(3)),
      past("a", "2026-09-01", "bench-press", sets(3)),
      past("b", "2026-10-20", "bench-press", sets(3)),
      past("c", "2026-10-20", "leg-press", sets(3), "2026-10-20T07:00:00.000Z"),
      inProgress(past("today", "2026-10-28", "bench-press", sets(3))),
    );
    const { calendar } = await wholeBoard(f);
    expect(calendar.workouts).toBe(3);
    expect(calendar.trainingDays).toBe(2);
  });

  it("lists a day's workouts behind its square, each with its hard sets", async () => {
    const { f } = await withWorkouts(
      past(
        "am",
        "2026-10-20",
        "bench-press",
        sets(6),
        "2026-10-20T07:00:00.000Z",
      ),
      past("pm", "2026-10-20", "leg-press", sets(5)),
      past("other day", "2026-10-21", "leg-press", sets(5)),
    );
    const behind = await f.workoutsBehind({ kind: "day", date: "2026-10-20" });
    expect(behind.workouts.map((w) => [w.workoutId, w.value])).toEqual([
      ["pm", 5],
      ["am", 6],
    ]);
    expect(behind.total).toBe(11);
  });

  it("lists every workout of a day behind its square, a cardio-only one at 0 hard sets", async () => {
    const { f } = await withWorkouts(
      past(
        "bench",
        "2026-10-20",
        "bench-press",
        sets(3),
        "2026-10-20T07:00:00.000Z",
      ),
      past("cardio", "2026-10-20", "treadmill", [
        { ...set(0, 0), seconds: 1200 },
      ]),
    );
    const behind = await f.workoutsBehind({ kind: "day", date: "2026-10-20" });
    expect(behind.workouts.map((w) => [w.workoutId, w.value])).toEqual([
      ["cardio", 0],
      ["bench", 3],
    ]);
    expect(behind.total).toBe(3);
  });
});

describe("dashboard tonnage (spec #80; #87)", () => {
  /**
   * The tonnage card's week starting on `monday`.
   * @param {Awaited<ReturnType<typeof wholeBoard>>} board
   * @param {string} monday
   */
  const week = (board, monday) =>
    board.tonnage.weeks.find((w) => w.start === monday);

  it("counts load × reps for each exercise type, as its load is", async () => {
    const { f } = await withWorkouts({
      ...past("mixed", "2026-10-20", "bench-press", []),
      entries: [
        {
          exerciseId: "bench-press",
          sets: [
            set(50, 10, { warmUp: true }), // out
            set(100, 10), // 1000
            set(80, 8, { drop: true }), // 640: a drop set is work
          ],
        },
        { exerciseId: "pull-up", sets: [set(20, 5)] }, // (180 + 20) × 5 = 1000
        { exerciseId: "assisted-dip", sets: [set(40, 10)] }, // (180 − 40) × 10 = 1400
        // A timed hold with a load, and cardio, have none.
        { exerciseId: "plank", sets: [{ ...set(25, 10), seconds: 60 }] },
        { exerciseId: "treadmill", sets: [{ ...set(5, 10), seconds: 600 }] },
      ],
    });
    await f.addBodyWeight({ date: "2026-10-01", load: 180, unit: "lb" });
    const board = await wholeBoard(f);
    expect(board.tonnage.unit).toBe("lb");
    expect(week(board, "2026-10-19")).toEqual({
      start: "2026-10-19",
      tonnage: 4040,
      workouts: [{ workoutId: "mixed", date: "2026-10-20", tonnage: 4040 }],
    });
  });

  it("counts only the added load of a bodyweight set, and no assisted set, without a body weight", async () => {
    const { f } = await withWorkouts({
      ...past("no body weight", "2026-10-20", "pull-up", []),
      entries: [
        { exerciseId: "pull-up", sets: [set(20, 5)] }, // 100
        { exerciseId: "assisted-dip", sets: [set(40, 10)] }, // left out
      ],
    });
    expect(week(await wholeBoard(f), "2026-10-19")?.tonnage).toBe(100);
  });

  it("gives every week in one unit: the one most recently logged", async () => {
    const { f } = await withWorkouts(
      past("lb", "2026-10-13", "bench-press", [set(100, 10)]), // 1000 lb
      past("kg", "2026-10-20", "bench-press", [
        set(50, 10, { unit: "kg", loggedAt: "2026-10-20T18:30:00.000Z" }),
      ]), // 500 kg
    );
    const board = await wholeBoard(f);
    expect(board.tonnage.unit).toBe("kg");
    expect(week(board, "2026-10-12")?.tonnage).toBe(454); // 1000 lb ≈ 453.6 kg
    expect(week(board, "2026-10-19")?.tonnage).toBe(500);
  });

  it("has every week of the range, its workouts adding up to its bar", async () => {
    const { f } = await withWorkouts(
      past("a", "2026-10-20", "bench-press", [set(100, 10), set(100, 9)]), // 1900
      past("b", "2026-10-22", "leg-press", [set(200, 10)]), // 2000
    );
    const { weeks } = (await wholeBoard(f)).tonnage;
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toEqual({ start: "2026-08-10", tonnage: 0, workouts: [] });
    const busy = weeks.find((w) => w.start === "2026-10-19");
    expect(busy?.workouts.map((w) => [w.workoutId, w.tonnage])).toEqual([
      ["b", 2000],
      ["a", 1900],
    ]);
    expect(busy?.tonnage).toBe(3900);
  });

  it("lists a week's workouts behind its bar, each with its tonnage", async () => {
    const { f } = await withWorkouts(
      past("a", "2026-10-20", "bench-press", [set(100, 10)]),
      past("b", "2026-10-22", "leg-press", [set(200, 10)]),
      past("next week", "2026-10-27", "leg-press", [set(200, 10)]),
    );
    const behind = await f.workoutsBehind({
      kind: "tonnage",
      week: "2026-10-19",
    });
    assert(behind.kind === "tonnage");
    expect(behind.unit).toBe("lb");
    expect(behind.workouts.map((w) => [w.workoutId, w.value])).toEqual([
      ["b", 2000],
      ["a", 1000],
    ]);
    expect(behind.total).toBe(3000);
  });

  it("lists every workout of a week behind its bar, one with no tonnage at 0", async () => {
    const { f } = await withWorkouts(
      past("bench", "2026-10-20", "bench-press", [set(100, 10)]),
      past("cardio", "2026-10-22", "treadmill", [
        { ...set(0, 0), seconds: 1200 },
      ]),
    );
    const behind = await f.workoutsBehind({
      kind: "tonnage",
      week: "2026-10-19",
    });
    expect(behind.workouts.map((w) => [w.workoutId, w.value])).toEqual([
      ["cardio", 0],
      ["bench", 1000],
    ]);
    expect(behind.total).toBe(1000);
  });

  it("counts the body weight on the day: the latest entry on or before it, in any unit", async () => {
    const { f } = await withWorkouts(
      past("oct-13", "2026-10-13", "pull-up", [set(0, 10)]),
      past("oct-20", "2026-10-20", "pull-up", [set(0, 10)]),
    );
    await f.addBodyWeight({ date: "2026-10-01", load: 170, unit: "lb" });
    await f.addBodyWeight({ date: "2026-10-15", load: 80, unit: "kg" }); // ≈ 176.4 lb
    await f.addBodyWeight({ date: "2026-10-25", load: 200, unit: "lb" }); // after both
    const board = await wholeBoard(f);
    expect(week(board, "2026-10-12")?.tonnage).toBe(1700); // 170 × 10
    expect(week(board, "2026-10-19")?.tonnage).toBe(1764); // 80 kg ≈ 176.37 lb × 10
  });

  it("never counts an assisted set below 0", async () => {
    const { f } = await withWorkouts(
      past("heavy assist", "2026-10-20", "assisted-dip", [set(200, 10)]),
    );
    await f.addBodyWeight({ date: "2026-10-01", load: 180, unit: "lb" });
    expect(week(await wholeBoard(f), "2026-10-19")?.tonnage).toBe(0);
  });
});

describe("dashboard region split (spec #80; #88)", () => {
  /** A week of all four regions' work, Oct 19. */
  const week = () => ({
    ...past("oct-20", "2026-10-20", "bench-press", []),
    entries: [
      { exerciseId: "bench-press", sets: sets(4) }, // push: chest 4, triceps 2, front delts 2
      { exerciseId: "lat-pulldown", sets: sets(4) }, // pull: lats 4, biceps 2
      { exerciseId: "leg-press", sets: sets(2) }, // legs: quads 2, glutes 1
      {
        exerciseId: "plank",
        sets: [
          { ...set(0, 0), seconds: 60 },
          { ...set(0, 0), seconds: 60 },
        ],
      }, // core: abs 2
    ],
  });

  it("stacks each week's hard sets by region, in the fixed order", async () => {
    const { f } = await withWorkouts(week());
    const oct19 = (await wholeBoard(f)).regionSplit.weeks.find(
      (w) => w.start === "2026-10-19",
    );
    expect(oct19?.regions).toEqual([
      { id: "push", label: "Push", hardSets: 8, workoutIds: ["oct-20"] },
      { id: "pull", label: "Pull", hardSets: 6, workoutIds: ["oct-20"] },
      { id: "legs", label: "Legs", hardSets: 3, workoutIds: ["oct-20"] },
      { id: "core", label: "Core", hardSets: 2, workoutIds: ["oct-20"] },
    ]);
    expect(oct19?.total).toBe(19); // 8 + 6 + 3 + 2
  });

  it("adds up to the week's hard sets by muscle group", async () => {
    const board = await wholeBoard((await withWorkouts(week())).f);
    // One training week, so each muscle group's per-week number is its week.
    const byMuscleGroup = board.hardSets.muscleGroups.reduce(
      (n, m) => n + m.perWeek,
      0,
    );
    expect(byMuscleGroup).toBe(19);
    expect(
      board.regionSplit.weeks.find((w) => w.start === "2026-10-19")?.total,
    ).toBe(byMuscleGroup);
  });

  it("keeps each week's workouts in its own bar", async () => {
    const { f } = await withWorkouts(
      past("oct-20", "2026-10-20", "bench-press", sets(4)), // push 8
      past("oct-27", "2026-10-27", "triceps-pushdown", sets(3)), // push 3
    );
    const { weeks } = (await wholeBoard(f)).regionSplit;
    const push = (/** @type {string} */ monday) =>
      weeks.find((w) => w.start === monday)?.regions[0].hardSets;
    expect(push("2026-10-19")).toBe(8);
    expect(push("2026-10-26")).toBe(3);
  });

  it("has every week of the range, those with no workouts empty", async () => {
    const { f } = await withWorkouts(week());
    const { weeks } = (await wholeBoard(f)).regionSplit;
    expect(weeks).toHaveLength(12);
    expect(weeks[0].start).toBe("2026-08-10");
    expect(weeks[0].total).toBe(0);
    expect(weeks[0].regions.map((r) => r.hardSets)).toEqual([0, 0, 0, 0]);
  });

  it("lists the workouts behind a region's part of a week, each with its hard sets there", async () => {
    const { f } = await withWorkouts(
      week(),
      past("oct-22", "2026-10-22", "triceps-pushdown", sets(3)), // push 3
      past("oct-23", "2026-10-23", "leg-press", sets(3)), // no push
      past("next week", "2026-10-27", "bench-press", sets(3)),
    );
    const behind = await f.workoutsBehind({
      kind: "region",
      region: "push",
      week: "2026-10-19",
    });
    expect(behind.workouts.map((w) => [w.workoutId, w.value])).toEqual([
      ["oct-22", 3],
      ["oct-20", 8],
    ]);
    expect(behind.total).toBe(11);
  });
});

describe("dashboard record timeline (spec #80; #89)", () => {
  /**
   * The timeline's rows, briefly: date, exercise, set, kinds beaten.
   * @param {Awaited<ReturnType<typeof wholeBoard>>} board
   */
  const rows = (board) =>
    board.records.map((r) => [
      r.date,
      r.exerciseId,
      `${r.set.load}x${r.set.reps}`,
      r.kinds,
    ]);

  it("lists the records each set beat, newest workout first, none in an exercise's first workout", async () => {
    const { f } = await withWorkouts(
      // First workout with bench: every set would beat nothing, so none.
      past("sep-1", "2026-09-01", "bench-press", [set(135, 10)]), // e1RM 180
      past("sep-8", "2026-09-08", "bench-press", [set(140, 8)]), // heavier; e1RM 177.3
      past("sep-15", "2026-09-15", "bench-press", [
        set(140, 8), // matches both: not a record
        set(140, 9), // e1RM 182 beats 180; 9 reps at 140 beats 8
      ]),
    );
    expect(rows(await wholeBoard(f))).toEqual([
      ["2026-09-15", "bench-press", "140x9", ["e1rm", "reps"]],
      ["2026-09-08", "bench-press", "140x8", ["heaviest"]],
    ]);
    // The celebration says the same of each workout's last set.
    const said = async (/** @type {string} */ id) => {
      const w = await f.getWorkout(id);
      if (!w) throw new Error(id);
      return f.recordsSetBy(w, "bench-press");
    };
    expect(await said("sep-1")).toEqual([]);
    expect(await said("sep-8")).toEqual(["heaviest"]);
    expect(await said("sep-15")).toEqual(["e1rm", "reps"]);
  });

  it("agrees with the celebration for the same sets", async () => {
    const { f } = await withWorkouts(
      past("sep-1", "2026-09-01", "bench-press", [set(135, 10)]),
    );
    const work = await f.createGym("Work");
    const today = await f.startWorkout(work.id);
    await f.addExercise(today.id, "bench-press");
    const celebrated = [];
    for (const s of [
      { load: 140, reps: 8 },
      { load: 140, reps: 9 },
      { load: 100, reps: 10, warmUp: true },
    ]) {
      const w = await f.logSet(today.id, "bench-press", s);
      celebrated.push(await f.recordsSetBy(w, "bench-press"));
    }
    expect(celebrated).toEqual([["heaviest"], ["e1rm", "reps"], []]);
    await f.finishWorkout(today.id);
    expect(rows(await wholeBoard(f))).toEqual([
      ["2026-10-28", "bench-press", "140x8", ["heaviest"]],
      ["2026-10-28", "bench-press", "140x9", ["e1rm", "reps"]],
    ]);
  });

  it("follows a workout corrected after the fact", async () => {
    const { f } = await withWorkouts(
      past("sep-1", "2026-09-01", "bench-press", [set(135, 10)]),
      past("sep-8", "2026-09-08", "bench-press", [set(140, 8)]),
      past("sep-15", "2026-09-15", "bench-press", [set(140, 8), set(140, 9)]),
    );
    await f.editSet(
      { workoutId: "sep-8", exerciseId: "bench-press", index: 0 },
      { load: 130, reps: 8 },
    );
    expect(rows(await wholeBoard(f))).toEqual([
      ["2026-09-15", "bench-press", "140x8", ["heaviest"]],
      ["2026-09-15", "bench-press", "140x9", ["e1rm", "reps"]],
    ]);
    const sep8 = await f.getWorkout("sep-8");
    if (!sep8) throw new Error("no sep-8");
    expect(await f.recordsSetBy(sep8, "bench-press")).toEqual([]);
  });

  it("judges a set in a back-dated workout against the workouts before it, as the board does", async () => {
    const { f } = await withWorkouts(
      past("oct-1", "2026-10-01", "bench-press", [set(140, 8)]), // e1RM 177.3
    );
    const work = await f.createGym("Work");
    // Logged today for Sep 1, before any bench workout: its first, so none.
    const back = await f.startWorkout(work.id, { date: "2026-09-01" });
    await f.addExercise(back.id, "bench-press");
    const w = await f.logSet(back.id, "bench-press", { load: 135, reps: 10 }); // e1RM 180
    expect(await f.recordsSetBy(w, "bench-press")).toEqual([]);
    await f.finishWorkout(back.id);
    // Oct 1 now follows it: heavier (140 > 135), but no better e1RM (177 < 180).
    expect(rows(await wholeBoard(f))).toEqual([
      ["2026-10-01", "bench-press", "140x8", ["heaviest"]],
    ]);
  });

  it("names the exercise, and leaves out records set before the range", async () => {
    const { f } = await withWorkouts(
      past("jun-1", "2026-06-01", "bench-press", [set(135, 10)]),
      past("jun-8", "2026-06-08", "bench-press", [set(140, 10)]), // before Aug 10
      past("oct-1", "2026-10-01", "bench-press", [set(145, 10)]),
    );
    const { records } = await wholeBoard(f);
    expect(records.map((r) => [r.workoutId, r.name])).toEqual([
      ["oct-1", "Bench Press"],
    ]);
  });

  it("doesn't count matching the best e1RM in lb as beating it", async () => {
    // 50 lb × 10 every week: e1RM 66.67 lb each time, compared through kg.
    const { f } = await withWorkouts(
      past("w1", "2026-10-06", "incline-db-press", [set(50, 10)]),
      past("w2", "2026-10-13", "incline-db-press", [set(50, 10)]),
      past("w3", "2026-10-20", "incline-db-press", [set(50, 10), set(50, 10)]),
    );
    expect((await wholeBoard(f)).records).toEqual([]);
    const w3 = await f.getWorkout("w3");
    if (!w3) throw new Error("no w3");
    expect(await f.recordsSetBy(w3, "incline-db-press")).toEqual([]);
  });
});

describe("dashboard body heat map (spec #80; #85)", () => {
  it("shades each muscle group by its hard sets per week, at fixed levels", async () => {
    /** @param {number} total triceps sets over two training weeks */
    const level = async (total) => {
      const first = Math.ceil(total / 2);
      const workouts = [
        past("w1", "2026-10-20", "triceps-pushdown", sets(first)),
        past("w2", "2026-10-27", "triceps-pushdown", sets(total - first)),
        // Keeps two training weeks when the triceps have none.
        past("legs", "2026-10-21", "leg-press", sets(1)),
        past("legs2", "2026-10-28", "leg-press", sets(1)),
      ].filter((w) => w.entries[0].sets.length > 0);
      const board = await wholeBoard((await withWorkouts(...workouts)).f);
      return muscleGroup(board, "triceps")?.level;
    };
    expect(await level(0)).toBe(0); // 0
    expect(await level(9)).toBe(1); // 4.5
    expect(await level(10)).toBe(2); // 5
    expect(await level(19)).toBe(2); // 9.5
    expect(await level(20)).toBe(3); // 10
    expect(await level(40)).toBe(3); // 20
    expect(await level(41)).toBe(4); // 20.5
  });
});
