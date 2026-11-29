// The Stats board's own rules (spec #80; #82): its range, which workouts
// count, the e1RM headline, and the cards and the lists behind their marks.
// The Forge core reads the store once into the board's inputs and asks for
// the cards or a mark's list from them; no DOM or Firestore here.
//
// Each kind of mark is described once, in the mark-kind table below (spec
// #209): the marks it draws, which workouts a mark holds and each
// workout's share of it. A mark's total is the sum of its shares; its card
// only presents that total, and the list behind it is those shares, so the
// two agree by construction.

import { TYPE_RULES } from "./exercise-types.js";
import { MUSCLE_GROUPS, REGIONS, muscleGroup } from "./muscle-groups.js";
import { fromKg, inKg, plusBody } from "./units.js";

/** @import { Exercise, Load, MuscleGroup, Region, Workout, WorkoutSet } from "./types.js" */

/** @typedef {"4w" | "12w" | "1y"} RangeId */

/**
 * A mark on the board that stands for several workouts (#84): a muscle
 * group's hard-sets bar, in the range it was drawn for, or a calendar day
 * (#86).
 * @typedef {{ kind: "hard-sets", muscleGroup: MuscleGroup, range: RangeId }
 *   | { kind: "day", date: string }
 *   | { kind: "tonnage", week: string }
 *   | { kind: "region", region: Region, week: string }} Mark
 */

/**
 * The stretch of time the board covers: whole Monday-to-Sunday weeks,
 * ending with the current, partial week (spec #80, Rules: Range).
 * @typedef {{ id: RangeId, weeks: number, from: string, to: string }} Range
 */

/**
 * What the board's cards after the e1RM card, and the lists behind their
 * marks, are drawn from: chosen once per read of the store, so the two
 * can't be fed different workouts, ranges or units (spec #209).
 * @typedef {object} BoardInputs
 * @property {Workout[]} finished every finished workout, newest first
 * @property {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @property {(date: string) => Load | undefined} bodyWeightOn
 * @property {Load["unit"]} unit tonnage's display unit
 * @property {Range} range the board's range
 * @property {string} today YYYY-MM-DD
 */

/**
 * A kind of mark, described once (spec #209).
 * @template {Mark} M
 * @typedef {object} MarkKind
 * @property {(inputs: BoardInputs) => M[]} marks the marks it draws over
 *   the board's range, in its card's order
 * @property {(mark: M, inputs: BoardInputs) => Workout[]} holds the
 *   workouts a mark holds, newest first
 * @property {(workout: Workout, mark: M, inputs: BoardInputs) => number} share
 *   a workout's share of the mark
 * @property {boolean} leavesOutZero whether the list behind a mark leaves
 *   out a workout whose share is 0
 */

/** @typedef {Extract<Mark, { kind: "hard-sets" }>} HardSetsMark */

/** @type {Record<RangeId, number>} */
const WEEKS = { "4w": 4, "12w": 12, "1y": 52 };

/**
 * Whether text names a range, as a route may (#84).
 * @param {string | undefined} id
 * @returns {id is RangeId}
 */
export const isRangeId = (id) => id !== undefined && Object.hasOwn(WEEKS, id);

/** @type {RangeId} */
export const DEFAULT_RANGE = "12w";

const DAY = 86_400_000;

/**
 * A date's day count from the epoch, so date sums skip time zones and
 * daylight saving.
 * @param {string} date YYYY-MM-DD
 */
const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY;

/** @param {number} day */
const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/**
 * Whether a workout counts on the board (spec #80, Rules: Counted
 * workouts): finished, and dated in the range, back-dated or not.
 * @param {Range} range
 * @returns {(workout: Workout) => boolean}
 */
export const countsIn = (range) => (workout) =>
  Boolean(workout.finishedAt) &&
  workout.date >= range.from &&
  workout.date <= range.to;

/**
 * The e1RM card's headline (spec #80, Rules: e1RM trend): the latest point
 * as the hero, and the change since the range's first point over the whole
 * weeks between them; no change with one point.
 * @param {{ date: string, value: number }[]} points oldest first
 * @returns {{ latest?: number, change?: { value: number, weeks: number } }}
 */
export function e1rmHeadline(points) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return {};
  return {
    latest: last.value,
    ...(points.length > 1 && {
      change: {
        value: last.value - first.value,
        weeks: Math.floor((dayNumber(last.date) - dayNumber(first.date)) / 7),
      },
    }),
  };
}

/**
 * The Monday of a date's week.
 * @param {string} date YYYY-MM-DD
 */
function mondayOf(date) {
  const day = dayNumber(date);
  // The epoch's day 0 was a Thursday; Monday is 0 here.
  return dateOf(day - ((day + 3) % 7));
}

// The weekly hard-set target band (DESIGN.md § Dashboard; spec #80).
export const TARGET = { min: 10, max: 20 };

// The muscle groups by region, then in GLOSSARY.md's order within each.
const BY_REGION = REGIONS.flatMap((region) =>
  MUSCLE_GROUPS.filter((m) => m.region === region.id),
);

// The body heat map's level edges (spec #80, Rules: Body heat map levels):
// above 0 and under 5 is 1, from 5 is 2, from 10 to 20 (the band) is 3,
// over 20 is 4; none is 0.
export const BODY_MAP_EDGES = { low: 5, ...TARGET };

/**
 * A muscle group's level on the body heat map, 0 to 4, ordinal: more hard
 * sets, a higher level.
 * @param {number} perWeek
 */
function bodyLevelOf(perWeek) {
  if (perWeek === 0) return 0;
  if (perWeek < BODY_MAP_EDGES.low) return 1;
  if (perWeek < BODY_MAP_EDGES.min) return 2;
  // The band includes its top: 20 is in it.
  if (perWeek <= BODY_MAP_EDGES.max) return 3;
  return 4;
}

/**
 * Where a week's hard sets sit against the target band.
 * @param {number} perWeek
 * @returns {"under" | "in" | "over"}
 */
const bandOf = (perWeek) =>
  perWeek < TARGET.min ? "under" : perWeek > TARGET.max ? "over" : "in";

/**
 * Whether a set is a hard set (GLOSSARY: Hard set; the maintainer's
 * decision on #80): not a warm-up, not logged at RIR 4+ (4 means "4 or
 * more"; no RIR still counts), and not cardio. Drop sets count.
 * @param {WorkoutSet} set
 * @param {Exercise} exercise
 */
const isHardSet = (set, exercise) =>
  !set.warmUp &&
  (set.rir ?? 0) < 4 &&
  TYPE_RULES[exercise.type].kind !== "cardio";

/**
 * The board's inputs from one read of the store (spec #209), with
 * tonnage's display unit chosen from the finished workouts.
 * @param {Omit<BoardInputs, "unit">} read
 * @returns {BoardInputs}
 */
export const boardInputs = (read) => ({
  ...read,
  unit: displayUnit(read.finished),
});

/**
 * Each workout's hard sets by muscle group, kept for as long as its board
 * inputs are, since every muscle group's bar asks for the same workouts'.
 * @type {WeakMap<BoardInputs, WeakMap<Workout, Map<MuscleGroup, number>>>}
 */
const hardSetsMemo = new WeakMap();

/**
 * One workout's hard sets by muscle group, worked out once per board read.
 * @param {Workout} workout
 * @param {BoardInputs} inputs
 */
function hardSetsOf(workout, inputs) {
  let memo = hardSetsMemo.get(inputs);
  if (!memo) hardSetsMemo.set(inputs, (memo = new WeakMap()));
  let counts = memo.get(workout);
  if (!counts)
    memo.set(workout, (counts = hardSetsIn(workout, inputs.exerciseOf)));
  return counts;
}

/**
 * The kinds of mark that open the workouts behind them, each described
 * once (spec #209). #212 moves the calendar day, the week's tonnage and
 * the region's part of a week here.
 * @type {{ "hard-sets": MarkKind<HardSetsMark> }}
 */
const MARK_KINDS = {
  // A muscle group's bar (#84; spec #80, Rules: Hard sets): its workouts
  // are those counted in the range it was drawn in, and each one's share
  // is its hard sets for the muscle group, 1 a set for each primary and
  // 0.5 for each secondary. A workout with none isn't listed.
  "hard-sets": {
    marks: ({ range }) =>
      BY_REGION.map(({ id }) => ({
        kind: "hard-sets",
        muscleGroup: id,
        range: range.id,
      })),
    holds: (mark, { finished, today }) =>
      finished.filter(countsIn(rangeFor(mark.range, today))),
    share: (workout, mark, inputs) =>
      hardSetsOf(workout, inputs).get(mark.muscleGroup) ?? 0,
    leavesOutZero: true,
  },
};

/**
 * The shares behind a mark: each workout it holds with its share of it,
 * newest first, those with none left out if its kind says so.
 * @template {Mark} M
 * @param {MarkKind<M>} kind
 * @param {M} mark
 * @param {Workout[]} held the workouts the mark holds
 * @param {BoardInputs} inputs
 */
function sharesOf(kind, mark, held, inputs) {
  const each = held.map((w) => ({
    workoutId: w.id,
    date: w.date,
    gymId: w.gymId,
    value: kind.share(w, mark, inputs),
  }));
  return kind.leavesOutZero ? each.filter((w) => w.value > 0) : each;
}

/**
 * A mark's total: the sum of its shares.
 * @param {{ value: number }[]} shares
 */
const totalOf = (shares) => shares.reduce((n, w) => n + w.value, 0);

/**
 * Hard sets per week for every muscle group (spec #80, Rules: Hard sets,
 * Hard sets per week): each bar's total over the training weeks of the
 * counted workouts (GLOSSARY: Training week), so a break doesn't lower it,
 * with its band and its level on the body heat map.
 * @param {BoardInputs} inputs
 */
function hardSetsCard(inputs) {
  const kind = MARK_KINDS["hard-sets"];
  const marks = kind.marks(inputs);
  // Every bar holds the same workouts: those counted in the board's range.
  const held = marks[0] ? kind.holds(marks[0], inputs) : [];
  const trainingWeeks = trainingWeeksOf(held);
  return {
    trainingWeeks,
    muscleGroups: marks.map((mark) => {
      const { id, label, region } = muscleGroup(mark.muscleGroup);
      const perWeek = perWeekOf(
        totalOf(sharesOf(kind, mark, held, inputs)),
        trainingWeeks,
      );
      return {
        id,
        label,
        region,
        perWeek,
        band: bandOf(perWeek),
        level: bodyLevelOf(perWeek),
      };
    }),
  };
}

/**
 * The workouts behind a muscle group's bar (#84; spec #80, story 52), over
 * the range it was drawn in: its shares, their total, and that over the
 * training weeks, which is the bar's number.
 * @param {HardSetsMark} mark
 * @param {BoardInputs} inputs
 */
function hardSetsBehind(mark, inputs) {
  const kind = MARK_KINDS["hard-sets"];
  const held = kind.holds(mark, inputs);
  const workouts = sharesOf(kind, mark, held, inputs);
  const total = totalOf(workouts);
  const trainingWeeks = trainingWeeksOf(held);
  return {
    range: rangeFor(mark.range, inputs.today),
    workouts,
    total,
    trainingWeeks,
    perWeek: perWeekOf(total, trainingWeeks),
  };
}

/**
 * The board's cards after the e1RM card (spec #80), but the record
 * timeline, which the Forge core works out from history.
 * @param {BoardInputs} inputs
 */
export function boardCards(inputs) {
  const { exerciseOf, bodyWeightOn, range, today, unit } = inputs;
  const counted = inputs.finished.filter(countsIn(range));
  return {
    hardSets: hardSetsCard(inputs),
    calendar: calendarCard(counted, exerciseOf, range, today),
    tonnage: tonnageCard(counted, exerciseOf, bodyWeightOn, range, unit),
    regionSplit: regionSplitCard(counted, exerciseOf, range),
  };
}

/**
 * The workouts behind a mark on the board (#84; spec #80, stories 51–52),
 * newest first, each with its share; a muscle group's bar over the range
 * it was drawn in, so a reloaded list stays the same.
 * @param {Mark} mark
 * @param {BoardInputs} inputs
 */
export function listBehind(mark, inputs) {
  const { finished, exerciseOf } = inputs;
  if (mark.kind === "region") {
    const week = finished.filter((w) => inWeek(w.date, mark.week));
    return { kind: mark.kind, ...regionBehind(week, exerciseOf, mark.region) };
  }
  if (mark.kind === "tonnage") {
    const week = finished.filter((w) => inWeek(w.date, mark.week));
    return {
      kind: mark.kind,
      ...tonnageBehind(week, exerciseOf, inputs.bodyWeightOn, inputs.unit),
    };
  }
  if (mark.kind === "day") {
    const day = finished.filter((w) => w.date === mark.date);
    return { kind: mark.kind, ...dayBehind(day, exerciseOf) };
  }
  // A muscle group's bar, the one kind in the mark-kind table so far.
  return { kind: mark.kind, ...hardSetsBehind(mark, inputs) };
}

/**
 * The calendar card (#86; spec #80, Rules: Calendar levels): every day of
 * the range, Monday first, shaded by its hard sets across its workouts. A
 * day with a workout is level 1 at least, so a cardio-only day still shows
 * as trained; days after today are still to come.
 * @param {Workout[]} workouts the counted ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {Range} range
 * @param {string} today YYYY-MM-DD
 */
function calendarCard(workouts, exerciseOf, range, today) {
  /** @type {Map<string, Workout[]>} */
  const byDate = new Map();
  for (const w of workouts)
    byDate.set(w.date, [...(byDate.get(w.date) ?? []), w]);
  const days = [];
  for (let day = dayNumber(range.from); day <= dayNumber(range.to); day++) {
    const date = dateOf(day);
    const dayWorkouts = byDate.get(date) ?? [];
    const hardSets = dayWorkouts.reduce(
      (n, w) => n + hardSetCount(w, exerciseOf),
      0,
    );
    days.push({
      date,
      level: dayWorkouts.length === 0 ? 0 : levelOf(hardSets),
      hardSets,
      workoutIds: dayWorkouts.map((w) => w.id),
      future: date > today,
    });
  }
  return { workouts: workouts.length, trainingDays: byDate.size, days };
}

/**
 * The workouts behind a calendar day (#86), newest first, each with its
 * hard sets.
 * @param {Workout[]} workouts the day's finished ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 */
function dayBehind(workouts, exerciseOf) {
  const each = workouts.map((w) => ({
    workoutId: w.id,
    date: w.date,
    gymId: w.gymId,
    value: hardSetCount(w, exerciseOf),
  }));
  return { workouts: each, total: each.reduce((n, w) => n + w.value, 0) };
}

// The hard sets a day needs for each level above 1 on the calendar (spec
// #80, Rules: Calendar levels): 10 for 2, 20 for 3, 30 for 4.
export const CALENDAR_LEVELS = [10, 20, 30];

/**
 * A day with a workout's level on the heat-map ramp, 1 to 4.
 * @param {number} hardSets
 */
const levelOf = (hardSets) =>
  1 + CALENDAR_LEVELS.filter((least) => hardSets >= least).length;

/**
 * Each of a workout's exercises with its hard sets; exercises no longer in
 * the library are left out.
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @returns {[Exercise, number][]}
 */
function hardEntries(workout, exerciseOf) {
  /** @type {[Exercise, number][]} */
  const each = [];
  for (const { exerciseId, sets } of workout.entries) {
    const exercise = exerciseOf(exerciseId);
    if (exercise)
      each.push([exercise, sets.filter((s) => isHardSet(s, exercise)).length]);
  }
  return each;
}

/**
 * How many hard sets a workout has, each counted once whatever muscle
 * groups it works: the calendar's measure of a day (#86), where the
 * muscle-group weights would double-count a set.
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 */
const hardSetCount = (workout, exerciseOf) =>
  hardEntries(workout, exerciseOf).reduce((n, [, hard]) => n + hard, 0);

/**
 * One workout's hard sets by muscle group: 1 a set for each primary, 0.5
 * for each secondary.
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 */
function hardSetsIn(workout, exerciseOf) {
  /** @type {Map<MuscleGroup, number>} */
  const counts = new Map();
  /** @param {MuscleGroup} id @param {number} n */
  const add = (id, n) => counts.set(id, (counts.get(id) ?? 0) + n);
  for (const [exercise, hard] of hardEntries(workout, exerciseOf)) {
    for (const id of exercise.primary) add(id, hard);
    for (const id of exercise.secondary) add(id, hard * 0.5);
  }
  return counts;
}

/**
 * How many training weeks the workouts span (GLOSSARY: Training week).
 * @param {Workout[]} workouts
 */
const trainingWeeksOf = (workouts) =>
  new Set(workouts.map((w) => mondayOf(w.date))).size;

/**
 * A total per training week, to 0.1, so the number shown and its band
 * always agree.
 * @param {number} total
 * @param {number} trainingWeeks
 */
const perWeekOf = (total, trainingWeeks) =>
  trainingWeeks ? Math.round((total / trainingWeeks) * 10) / 10 : 0;

/**
 * The Mondays of the range's weeks, oldest first.
 * @param {Range} range
 */
function mondaysOf(range) {
  const mondays = [];
  for (let day = dayNumber(range.from); day <= dayNumber(range.to); day += 7)
    mondays.push(dateOf(day));
  return mondays;
}

/**
 * Whether a date falls in the week starting on `monday`.
 * @param {string} date YYYY-MM-DD
 * @param {string} monday YYYY-MM-DD
 */
const inWeek = (date, monday) => mondayOf(date) === monday;

/**
 * The unit tonnage is given in (spec #80, Rules: Tonnage): that of the most
 * recently logged set with a load, or lb with none.
 * @param {Workout[]} workouts
 * @returns {Load["unit"]}
 */
function displayUnit(workouts) {
  let latest = { loggedAt: "", unit: /** @type {Load["unit"]} */ ("lb") };
  for (const w of workouts)
    for (const { sets } of w.entries)
      for (const set of sets)
        if (set.load > 0 && set.loggedAt > latest.loggedAt) latest = set;
  return latest.unit;
}

/**
 * A workout's tonnage in kg (spec #80, Rules: Tonnage): load × reps over
 * its sets that aren't warm-ups, drop sets included. A bodyweight set's
 * load is the body weight on the day plus the added load (just the added
 * load without a body weight entry); an assisted set's is the body weight
 * less the assist, never below 0, and it's left out without a body weight.
 * Timed holds and cardio have none.
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {(date: string) => Load | undefined} bodyWeightOn
 */
function tonnageKg(workout, exerciseOf, bodyWeightOn) {
  const body = bodyWeightOn(workout.date);
  let kg = 0;
  for (const { exerciseId, sets } of workout.entries) {
    const type = exerciseOf(exerciseId)?.type;
    const rules = type && TYPE_RULES[type];
    if (!rules || rules.measure !== "reps") continue;
    for (const set of sets) {
      if (set.warmUp) continue;
      const load = rules.withBody
        ? inKg(body ? plusBody(set, body) : set)
        : rules.harder === "lighter"
          ? body && Math.max(0, inKg(body) - inKg(set))
          : inKg(set);
      if (load !== undefined) kg += load * (set.reps ?? 0);
    }
  }
  return kg;
}

/**
 * Each workout's tonnage in `unit`, whole; a week's is the sum of its
 * workouts', so the list behind its bar adds up to it.
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {(date: string) => Load | undefined} bodyWeightOn
 * @param {Load["unit"]} unit
 */
const tonnageOf = (workout, exerciseOf, bodyWeightOn, unit) =>
  Math.round(fromKg(tonnageKg(workout, exerciseOf, bodyWeightOn), unit));

/**
 * The tonnage card (#87; spec #80, stories 36–41): every week of the
 * range, Monday first, with each of its workouts' tonnage.
 * @param {Workout[]} workouts the counted ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {(date: string) => Load | undefined} bodyWeightOn
 * @param {Range} range
 * @param {Load["unit"]} unit
 */
function tonnageCard(workouts, exerciseOf, bodyWeightOn, range, unit) {
  const weeks = [];
  for (const start of mondaysOf(range)) {
    const each = workouts
      .filter((w) => inWeek(w.date, start))
      .map((w) => ({
        workoutId: w.id,
        date: w.date,
        tonnage: tonnageOf(w, exerciseOf, bodyWeightOn, unit),
      }));
    weeks.push({
      start,
      tonnage: each.reduce((n, w) => n + w.tonnage, 0),
      workouts: each,
    });
  }
  return { unit, weeks };
}

/**
 * The workouts behind a week's tonnage bar (#87), newest first, each with
 * its tonnage.
 * @param {Workout[]} workouts the week's finished ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {(date: string) => Load | undefined} bodyWeightOn
 * @param {Load["unit"]} unit
 */
function tonnageBehind(workouts, exerciseOf, bodyWeightOn, unit) {
  const each = workouts.map((w) => ({
    workoutId: w.id,
    date: w.date,
    gymId: w.gymId,
    value: tonnageOf(w, exerciseOf, bodyWeightOn, unit),
  }));
  return { unit, workouts: each, total: each.reduce((n, w) => n + w.value, 0) };
}

/**
 * One workout's hard sets by region: its muscle groups' hard sets, each
 * counted toward the region it's in (spec #80, Rules: Region split).
 * @param {Workout} workout
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 */
function regionHardSets(workout, exerciseOf) {
  /** @type {Map<Region, number>} */
  const byRegion = new Map();
  for (const [id, n] of hardSetsIn(workout, exerciseOf)) {
    const { region } = muscleGroup(id);
    byRegion.set(region, (byRegion.get(region) ?? 0) + n);
  }
  return byRegion;
}

/**
 * The region split card (#88; spec #80, stories 42–44): every week of the
 * range, Monday first, with its hard sets by region in the fixed order
 * Push, Pull, Legs, Core; a week with no workouts is present and empty.
 * @param {Workout[]} workouts the counted ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {Range} range
 */
function regionSplitCard(workouts, exerciseOf, range) {
  const weeks = [];
  for (const start of mondaysOf(range)) {
    const weekWorkouts = workouts.filter((w) => inWeek(w.date, start));
    const each = weekWorkouts.map((w) => ({
      id: w.id,
      byRegion: regionHardSets(w, exerciseOf),
    }));
    // Each region's hard sets, and the workouts that gave them, so its part
    // of the bar opens them (#84).
    const regions = REGIONS.map(({ id, label }) => {
      const giving = each.filter((w) => (w.byRegion.get(id) ?? 0) > 0);
      return {
        id,
        label,
        hardSets: giving.reduce((n, w) => n + (w.byRegion.get(id) ?? 0), 0),
        workoutIds: giving.map((w) => w.id),
      };
    });
    weeks.push({
      start,
      regions,
      total: regions.reduce((n, r) => n + r.hardSets, 0),
    });
  }
  return { weeks };
}

/**
 * The workouts behind a region's part of a week (#88), newest first, each
 * with its hard sets in that region; those with none are left out.
 * @param {Workout[]} workouts the week's finished ones, newest first
 * @param {(exerciseId: string) => Exercise | undefined} exerciseOf
 * @param {Region} region
 */
function regionBehind(workouts, exerciseOf, region) {
  const each = workouts
    .map((w) => ({
      workoutId: w.id,
      date: w.date,
      gymId: w.gymId,
      value: regionHardSets(w, exerciseOf).get(region) ?? 0,
    }))
    .filter((w) => w.value > 0);
  return { workouts: each, total: each.reduce((n, w) => n + w.value, 0) };
}

/**
 * The range ending with the week that holds `today`.
 * @param {RangeId} id
 * @param {string} today YYYY-MM-DD
 * @returns {Range}
 */
export function rangeFor(id, today) {
  const monday = dayNumber(mondayOf(today));
  const weeks = WEEKS[id];
  return {
    id,
    weeks,
    from: dateOf(monday - (weeks - 1) * 7),
    to: dateOf(monday + 6),
  };
}
