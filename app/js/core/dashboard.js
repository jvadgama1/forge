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
import {
  MUSCLE_GROUPS,
  REGIONS,
  muscleGroup,
  region as regionOf,
} from "./muscle-groups.js";
import { fromKg, inKg, plusBody } from "./units.js";

/** @import { Exercise, Load, MuscleGroup, Region, Workout, WorkoutSet } from "./types.js" */

/** @typedef {"4w" | "12w" | "1y"} RangeId */

/**
 * A mark on the board that stands for several workouts (#84): a muscle
 * group's hard-sets bar, in the range it was drawn for, a calendar day
 * (#86), a week's tonnage bar (#87) or a region's part of a week (#88).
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
 * @template {object} [About={}]
 * @typedef {object} MarkKind
 * @property {(inputs: BoardInputs) => M[]} marks the marks it draws over
 *   the board's range, in its card's order
 * @property {(mark: M, inputs: BoardInputs) => Workout[]} holds the
 *   workouts a mark holds, newest first
 * @property {(workout: Workout, mark: M, inputs: BoardInputs) => number} share
 *   a workout's share of the mark
 * @property {boolean} leavesOutZero whether the list behind a mark leaves
 *   out a workout whose share is 0
 * @property {(mark: M, held: Workout[], total: number, inputs: BoardInputs) => About} [about]
 *   what else the list behind a mark gives, beside its shares and total
 */

/** @typedef {Extract<Mark, { kind: "hard-sets" }>} HardSetsMark */
/** @typedef {Extract<Mark, { kind: "day" }>} DayMark */
/** @typedef {Extract<Mark, { kind: "tonnage" }>} TonnageMark */
/** @typedef {Extract<Mark, { kind: "region" }>} RegionMark */

/**
 * What the list behind a muscle group's bar gives beside its shares: the
 * range it was drawn in, and its total over that range's training weeks,
 * which is the bar's number.
 * @typedef {{ range: Range, trainingWeeks: number, perWeek: number }} HardSetsAbout
 */

/**
 * What the list behind a week's tonnage bar gives beside its shares: the
 * board's one display unit.
 * @typedef {{ unit: Load["unit"] }} TonnageAbout
 */

/**
 * One workout's share of a mark, as the list behind the mark gives it.
 * @typedef {{ workoutId: string, date: string, gymId: string, value: number }} Share
 */

/**
 * The list behind a mark (#84): its shares, newest first, their total, and
 * what else its kind gives.
 * @typedef {{ workouts: Share[], total: number } & (
 *   | ({ kind: "hard-sets" } & HardSetsAbout)
 *   | { kind: "day" }
 *   | ({ kind: "tonnage" } & TonnageAbout)
 *   | { kind: "region" }
 * )} Behind
 */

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
 * Whether a string is a YYYY-MM-DD date on the calendar (#213): it reads
 * as a day and that day writes back as the same string, so "2026-13-45",
 * "2026-02-30" and "2026-10-2" aren't.
 * @param {string | undefined} date
 * @returns {date is string}
 */
export function isCalendarDate(date) {
  const day = dayNumber(date ?? "");
  return Number.isFinite(day) && dateOf(day) === date;
}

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

/**
 * Whether a string names a board week: a calendar date that is a Monday
 * (#213).
 * @param {string | undefined} date
 */
export const isWeekStart = (date) =>
  isCalendarDate(date) && mondayOf(date) === date;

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
 * The kinds of mark that open the workouts behind them, each described
 * once (spec #209). A new kind is one entry here, its card below, and its
 * wording in the screen that lists the workouts behind a mark.
 * @type {{
 *   "hard-sets": MarkKind<HardSetsMark, HardSetsAbout>,
 *   day: MarkKind<DayMark>,
 *   tonnage: MarkKind<TonnageMark, TonnageAbout>,
 *   region: MarkKind<RegionMark>,
 * }}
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
    share: (workout, mark, { exerciseOf }) =>
      hardSetsIn(workout, exerciseOf).get(mark.muscleGroup) ?? 0,
    leavesOutZero: true,
    about: (mark, held, total, { today }) => {
      const trainingWeeks = trainingWeeksOf(held);
      return {
        range: rangeFor(mark.range, today),
        trainingWeeks,
        perWeek: perWeekOf(total, trainingWeeks),
      };
    },
  },
  // A calendar day (#86; spec #80, Rules: Calendar levels): its workouts
  // are the finished ones dated that day, and each one's share is its hard
  // sets, each set counted once whatever muscle groups it works. Every one
  // is listed, so a cardio-only workout shows with 0.
  day: {
    marks: ({ range }) => datesOf(range).map((date) => ({ kind: "day", date })),
    holds: (mark, { finished }) => finished.filter((w) => w.date === mark.date),
    share: (workout, _mark, { exerciseOf }) =>
      hardSetCount(workout, exerciseOf),
    leavesOutZero: false,
  },
  // A week's tonnage bar (#87; spec #80, Rules: Tonnage): its workouts are
  // the finished ones dated that week, and each one's share is its tonnage
  // in the board's display unit, whole. Every one is listed.
  tonnage: {
    marks: ({ range }) =>
      mondaysOf(range).map((week) => ({ kind: "tonnage", week })),
    holds: heldInWeek,
    share: (workout, _mark, { exerciseOf, bodyWeightOn, unit }) =>
      tonnageOf(workout, exerciseOf, bodyWeightOn, unit),
    leavesOutZero: false,
    about: (_mark, _held, _total, { unit }) => ({ unit }),
  },
  // A region's part of a week (#88; spec #80, Rules: Region split): every
  // week of the range by region, in the fixed order Push, Pull, Legs,
  // Core. Its workouts are the finished ones dated that week, and each
  // one's share is its hard sets in the region. A workout with none isn't
  // listed.
  region: {
    marks: ({ range }) =>
      mondaysOf(range).flatMap((week) =>
        REGIONS.map(({ id }) => ({ kind: "region", region: id, week })),
      ),
    holds: heldInWeek,
    share: (workout, mark, { exerciseOf }) =>
      regionHardSets(workout, exerciseOf).get(mark.region) ?? 0,
    leavesOutZero: true,
  },
};

/**
 * A mark's entry in the mark-kind table. The table pairs each kind with
 * its own mark's type, which a lookup by `mark.kind` can't show the type
 * checker.
 * @param {Mark} mark
 * @returns {MarkKind<Mark, object>}
 */
const kindOf = (mark) =>
  /** @type {MarkKind<Mark, object>} */ (MARK_KINDS[mark.kind]);

/**
 * The shares behind a mark: each workout it holds with its share of it,
 * newest first, those with none left out if its kind says so.
 * @template {Mark} M
 * @template {object} A
 * @param {MarkKind<M, A>} kind
 * @param {M} mark
 * @param {Workout[]} held the workouts the mark holds
 * @param {BoardInputs} inputs
 * @returns {Share[]}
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
 * A mark's shares from the workouts it holds: what its card totals and
 * the list behind it gives.
 * @template {Mark} M
 * @template {object} A
 * @param {MarkKind<M, A>} kind
 * @param {M} mark
 * @param {BoardInputs} inputs
 */
const sharesBehind = (kind, mark, inputs) =>
  sharesOf(kind, mark, kind.holds(mark, inputs), inputs);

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
 * The calendar card (#86; spec #80, Rules: Calendar levels): every day of
 * the range, Monday first, shaded by its total. A day with a workout is
 * level 1 at least, so a cardio-only day still shows as trained; days
 * after today are still to come.
 * @param {BoardInputs} inputs
 */
function calendarCard(inputs) {
  const kind = MARK_KINDS.day;
  const days = kind.marks(inputs).map((mark) => {
    const shares = sharesBehind(kind, mark, inputs);
    const hardSets = totalOf(shares);
    return {
      date: mark.date,
      level: shares.length === 0 ? 0 : levelOf(hardSets),
      hardSets,
      workoutIds: shares.map((s) => s.workoutId),
      future: mark.date > inputs.today,
    };
  });
  return {
    workouts: inputs.finished.filter(countsIn(inputs.range)).length,
    trainingDays: days.filter((d) => d.workoutIds.length > 0).length,
    days,
  };
}

/**
 * The tonnage card (#87; spec #80, stories 36–41): every week of the
 * range, Monday first, with its total and each of its workouts' share.
 * @param {BoardInputs} inputs
 */
function tonnageCard(inputs) {
  const kind = MARK_KINDS.tonnage;
  return {
    unit: inputs.unit,
    weeks: kind.marks(inputs).map((mark) => {
      const shares = sharesBehind(kind, mark, inputs);
      return {
        start: mark.week,
        tonnage: totalOf(shares),
        workouts: shares.map(({ workoutId, date, value }) => ({
          workoutId,
          date,
          tonnage: value,
        })),
      };
    }),
  };
}

/**
 * The region split card (#88; spec #80, stories 42–44): every week of the
 * range, Monday first, stacked by its regions' parts; a week with no
 * workouts is present and empty.
 * @param {BoardInputs} inputs
 */
function regionSplitCard(inputs) {
  const kind = MARK_KINDS.region;
  const parts = kind.marks(inputs).map((mark) => {
    const shares = sharesBehind(kind, mark, inputs);
    return {
      week: mark.week,
      part: {
        id: mark.region,
        label: regionOf(mark.region).label,
        hardSets: totalOf(shares),
        // The workouts that gave them, so the part opens them (#84).
        workoutIds: shares.map((s) => s.workoutId),
      },
    };
  });
  return {
    weeks: mondaysOf(inputs.range).map((start) => {
      const regions = parts
        .filter(({ week }) => week === start)
        .map(({ part }) => part);
      return {
        start,
        regions,
        total: regions.reduce((n, r) => n + r.hardSets, 0),
      };
    }),
  };
}

/**
 * The board's cards after the e1RM card (spec #80), but the record
 * timeline, which the Forge core works out from history.
 * @param {BoardInputs} inputs
 */
export function boardCards(inputs) {
  return {
    hardSets: hardSetsCard(inputs),
    calendar: calendarCard(inputs),
    tonnage: tonnageCard(inputs),
    regionSplit: regionSplitCard(inputs),
  };
}

/**
 * The workouts behind a mark on the board (#84; spec #80, stories 51–52),
 * newest first, each with its share, and what else its kind gives; a
 * muscle group's bar over the range it was drawn in, so a reloaded list
 * stays the same.
 * @param {Mark} mark
 * @param {BoardInputs} inputs
 * @returns {Behind}
 */
export function listBehind(mark, inputs) {
  const kind = kindOf(mark);
  const held = kind.holds(mark, inputs);
  const workouts = sharesOf(kind, mark, held, inputs);
  const total = totalOf(workouts);
  // Its kind's `about` matches `mark.kind`, which the lookup can't show.
  return /** @type {Behind} */ ({
    kind: mark.kind,
    workouts,
    total,
    ...kind.about?.(mark, held, total, inputs),
  });
}

/**
 * The finished workouts dated in a mark's week, newest first. Only a
 * Monday starts a week, so a week named by another day holds none.
 * @param {{ week: string }} mark
 * @param {BoardInputs} inputs
 */
function heldInWeek({ week }, { finished }) {
  // The route already refuses a week that isn't a Monday (#213); this
  // guards any other caller of listBehind.
  if (!isWeekStart(week)) return [];
  const next = dateOf(dayNumber(week) + 7);
  return finished.filter((w) => w.date >= week && w.date < next);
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
 * Every date of the range, oldest first.
 * @param {Range} range
 */
function datesOf(range) {
  const dates = [];
  for (let day = dayNumber(range.from); day <= dayNumber(range.to); day++)
    dates.push(dateOf(day));
  return dates;
}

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
