// Every shot `npm run shots` takes. A new screen is one entry: a file name,
// who is signed in, the route, and any made-up data to start with (ADR-0005).

/** @import { Page } from "playwright-core" */

/**
 * Who the stubbed sign-in reports (tools/shots/stubs/firebase-sdk.js).
 * @typedef {"checking" | "signed-out" | "not-owner" | "owner"} SignIn
 */

/**
 * @typedef {object} Shot
 * @property {string} name The image's file name, without `.png`.
 * @property {SignIn} as
 * @property {string} [route] The hash route, for the owner's screens.
 * @property {Record<string, object[]>} [seed] Documents the in-memory store starts with, by collection.
 * @property {(page: Page) => Promise<void>} [steps] Interactions to run before the shot.
 * @property {{ width: number, height: number }} [viewport] The screen, if
 *   not a 390 × 844 phone (#23).
 * @property {"ready" | "later"} [update] A new app version on the site,
 *   found by the check on opening ("ready") or only by a later one
 *   ("later"), as the stand-in service workers serve it (#129).
 * @property {boolean} [stamp] Runs as a deployed app version, not "dev" (#129).
 * @property {string} [scrollTo] A CSS selector for the one element to scroll
 *   to the middle of the screen before the shot, for a part of a screen
 *   below the fold (#110).
 */

/**
 * Fails the shot if any Stats card is split across the board's columns
 * (#90): a split card has a box in each.
 * @param {Page} page
 */
const noSplitCards = async (page) => {
  await page.locator(".board-card").last().waitFor();
  const split = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll(".board-card")]
      .filter((card) => card.getClientRects().length > 1)
      .map((card) => card.querySelector("h2")?.textContent),
  );
  if (split.length) throw new Error(`Cards split across columns: ${split}`);
};

/** The space each side of a screen's rows (slab.css), in px. */
const GUTTER = 16;

/**
 * Fails the shot unless every element `selector` matches sits inside the
 * screen's gutters (#117), as each row of a screen should.
 * @param {Page} page
 * @param {string} selector
 */
const inGutters = async (page, selector) => {
  await page.locator(selector).first().waitFor();
  const outside = await page.evaluate(([selector, gutter]) => {
    const width = globalThis.innerWidth;
    return [...globalThis.document.querySelectorAll(selector)]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.left < gutter || box.right > width - gutter)
      .map(
        ({ el, box }) =>
          `${el.textContent} (left ${Math.round(box.left)} px, right ${Math.round(width - box.right)} px)`,
      );
  }, /** @type {const} */ ([selector, GUTTER]));
  if (outside.length)
    throw new Error(`Outside the ${GUTTER} px gutters: ${outside}`);
};

/**
 * Fails the shot unless each previous/next exercise link shows its arrow
 * whole and nothing spills out of it (#117): a long name is cut short
 * inside the link instead.
 * @param {Page} page
 */
const navArrowsShow = async (page) => {
  const broken = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll(".workout-nav .chip")]
      .filter((chip) => {
        const box = chip.getBoundingClientRect();
        const arrow = chip
          .querySelector("span:not(.nav-name)")
          ?.getBoundingClientRect();
        return (
          chip.scrollWidth > chip.clientWidth ||
          !arrow ||
          arrow.width === 0 ||
          arrow.left < box.left ||
          arrow.right > box.right
        );
      })
      .map((chip) => chip.textContent),
  );
  if (broken.length)
    throw new Error(`Arrow hidden or text spilling: ${broken}`);
};

/**
 * Fails the shot if anything on the workout list spills out of its box
 * (#122): a long name out of its column into the row's buttons, as one did
 * beside an armed Remove on a 360 px phone, or a button's words out of it.
 * @param {Page} page
 */
const rowsFit = async (page) => {
  const spilling = await page.evaluate(() =>
    [
      ...globalThis.document.querySelectorAll(
        ".workout-row-main, .workout-row .chip",
      ),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => el.textContent),
  );
  if (spilling.length) throw new Error(`Spilling: ${spilling}`);
};

/**
 * Where an element is on the page; fails the shot if it isn't showing.
 * @param {import("playwright-core").Locator} locator
 */
const boxOf = async (locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`Not on screen: ${locator}`);
  return found;
};

/**
 * Fails the shot unless Earlier date sits at the bottom of Start workout, on
 * one row with Workouts and below Start freestyle (#207): it's rarely used,
 * so it stays out of the way of the gyms and the start buttons.
 * @param {Page} page
 */
const earlierDateAtBottom = async (page) => {
  const chip = await boxOf(page.getByRole("button", { name: "Earlier date" }));
  const workouts = await boxOf(page.getByRole("link", { name: "Workouts" }));
  const start = await boxOf(
    page.getByRole("button", { name: "Start freestyle" }),
  );
  const problems = [];
  if (
    Math.abs(chip.y - workouts.y) > 1 ||
    Math.abs(chip.height - workouts.height) > 1
  )
    problems.push("not on one row with Workouts");
  if (chip.x < workouts.x) problems.push("before Workouts, not after it");
  if (chip.y < start.y + start.height) problems.push("above Start freestyle");
  if (problems.length)
    throw new Error(`Earlier date out of place: ${problems.join("; ")}`);
};

/**
 * Fails the shot unless Log set stays in reach on the logging screen (#63),
 * both at the top of the screen and scrolled to its end: whole, inside the
 * gutters, and pinned just above the tab bar (the bottom of the screen
 * where the tabs are a side rail), the same distance from it at both ends.
 * While resting, and only then, the rest bar shows whole, right above Log
 * set. Scrolled to the end, the column's last row, the previous/next links,
 * shows above them both. Leaves the screen scrolled back to the top.
 * @param {Page} page
 * @param {boolean} resting
 */
const logSetInReach = async (page, resting) => {
  const log = page.getByRole("button", { name: /^Log set \d+/ });
  const timer = page.getByRole("timer");
  await log.waitFor();
  await inGutters(page, ".dock .button");
  /** @param {import("playwright-core").Locator} locator */
  const box = async (locator) => {
    const found = await boxOf(locator);
    return { top: found.y, bottom: found.y + found.height };
  };
  const screen = /** @type {{ height: number }} */ (page.viewportSize());
  const tabs = await page
    .getByRole("navigation", { name: "Main" })
    .boundingBox();
  // The tab bar along the bottom, or a side rail that starts at the top.
  const floor = tabs && tabs.y > 0 ? tabs.y : screen.height;
  const problems = [];
  /** @type {number[]} */
  const gaps = [];
  for (const end of ["top", "end"]) {
    await page.evaluate(
      (y) => globalThis.scrollTo(0, y),
      end === "top" ? 0 : 1e6,
    );
    const button = await box(log);
    if (button.top < 0 || button.bottom > floor)
      problems.push(`at the ${end}, Log set isn't whole above the tab bar`);
    gaps.push(Math.round(floor - button.bottom));
    let above = button.top;
    if ((await timer.isVisible()) !== resting)
      problems.push(
        `at the ${end}, the rest bar ${resting ? "isn't" : "is"} showing`,
      );
    else if (resting) {
      const rest = await box(timer);
      if (rest.top < 0 || rest.bottom > button.top)
        problems.push(`at the ${end}, the rest bar isn't whole above Log set`);
      if (button.top - rest.bottom > 16)
        problems.push(`at the ${end}, the rest bar isn't with Log set`);
      above = rest.top;
    }
    if (
      end === "end" &&
      (await box(page.locator(".workout-nav"))).bottom > above
    )
      problems.push("at the end, the last row is hidden behind Log set");
  }
  if (gaps[0] !== gaps[1] || gaps[0] > 16)
    problems.push(
      `Log set isn't pinned above the tab bar (${gaps[0]} px from it at the top, ${gaps[1]} px at the end)`,
    );
  await page.evaluate(() => globalThis.scrollTo(0, 0));
  if (problems.length)
    throw new Error(`Log set out of reach: ${problems.join("; ")}`);
};

/**
 * A logging screen's shot that also checks Log set stays in reach (#63)
 * once its steps have run, resting or not.
 * @param {Shot} shot
 * @param {{ resting?: boolean }} [options]
 * @returns {Shot}
 */
const inReach = (shot, { resting = false } = {}) => ({
  ...shot,
  steps: async (page) => {
    await shot.steps?.(page);
    await logSetInReach(page, resting);
  },
});

/** Three made-up gyms, Work last used. */
const GYMS = {
  gyms: [
    {
      id: "gym-apartment",
      name: "Apartment",
      exerciseIds: ["push-up", "db-curl", "goblet-squat", "plank"],
    },
    {
      id: "gym-home",
      name: "Home",
      exerciseIds: ["db-bench-press", "db-shoulder-press", "db-curl", "plank"],
    },
    {
      id: "gym-work",
      name: "Work",
      exerciseIds: [
        "barbell-bench-press",
        "incline-db-press",
        "cable-fly",
        "lat-pulldown",
        "seated-cable-row",
        "leg-press",
        "leg-extension",
        "triceps-pushdown",
      ],
    },
  ],
  settings: [{ id: "user", lastGymId: "gym-work" }],
};

/**
 * Starts a freestyle workout at Work, adds Barbell Bench Press, logs 135 × 8,
 * then steps reps up and logs 135 × 9 at RIR 2: the real screens end to end.
 * @param {Page} page
 */
async function logTwoSets(page) {
  await page.getByRole("button", { name: "Start freestyle" }).click();
  await page.getByRole("link", { name: "Add exercise" }).click();
  await page.getByRole("button", { name: /Barbell Bench Press/ }).click();
  await page.getByRole("textbox", { name: "Load in lb" }).fill("135");
  await page.getByRole("textbox", { name: "Reps" }).fill("8");
  await page.getByRole("button", { name: /Log set 01/ }).click();
  await page.getByRole("button", { name: /Log set 02/ }).waitFor();
  await page.getByRole("button", { name: "Increase reps" }).click();
  await page.getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("button", { name: /Log set 02/ }).click();
  await page.getByRole("button", { name: /Log set 03/ }).waitFor();
}

/**
 * Logs set 03 of the seeded workout, which starts a 90 s rest (#12), then
 * moves the fixed clock on by `seconds` and waits for the bar to show it.
 * @param {number} seconds
 * @returns {(page: Page) => Promise<void>}
 */
const logThenRest = (seconds) => async (page) => {
  await page.getByRole("button", { name: /Log set 03/ }).click();
  await page.getByRole("button", { name: /Log set 04/ }).waitFor();
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(now + seconds * 1000));
  const left = Math.max(0, 90 - seconds);
  await page
    .getByText(
      `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
      { exact: true },
    )
    .waitFor();
};

/**
 * A finished made-up workout of bench press sets, for history (#13).
 * @param {string} date YYYY-MM-DD
 * @param {Array<[load: number, reps: number, rir?: number]>} sets
 */
const benchDay = (date, sets) => ({
  id: `w-${date}`,
  date,
  startedAt: `${date}T18:00:00.000Z`,
  finishedAt: `${date}T19:00:00.000Z`,
  gymId: "gym-work",
  entries: [
    {
      exerciseId: "barbell-bench-press",
      sets: sets.map(([load, reps, rir]) => ({
        load,
        unit: "lb",
        reps,
        ...(rir === undefined ? {} : { rir }),
        loggedAt: `${date}T18:10:00.000Z`,
      })),
    },
  ],
});

/** A made-up workout in progress at Work: two bench sets logged, then two to go, after four earlier bench workouts. */
const WORKOUT = {
  gyms: GYMS.gyms,
  settings: [{ id: "user", lastGymId: "gym-work", workoutInProgress: "w-now" }],
  workouts: [
    benchDay("2026-09-23", [
      [125, 10],
      [125, 9],
      [125, 8],
    ]),
    benchDay("2026-09-30", [
      [130, 10],
      [130, 9],
      [130, 8],
    ]),
    benchDay("2026-10-07", [
      [130, 12],
      [130, 11],
      [130, 10],
    ]),
    benchDay("2026-10-14", [
      [135, 10],
      [135, 9],
      [135, 8, 1],
    ]),
    {
      id: "w-now",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-work",
      entries: [
        {
          exerciseId: "barbell-bench-press",
          sets: [
            {
              load: 95,
              unit: "lb",
              reps: 10,
              warmUp: true,
              loggedAt: "2026-10-25T18:04:00.000Z",
            },
            {
              load: 135,
              unit: "lb",
              reps: 8,
              rir: 2,
              loggedAt: "2026-10-25T18:08:00.000Z",
            },
          ],
        },
        { exerciseId: "lat-pulldown", sets: [] },
        { exerciseId: "leg-press", skipped: true, sets: [] },
      ],
    },
  ],
};

/**
 * A finished made-up workout of several exercises at Work.
 * @param {string} date YYYY-MM-DD
 * @param {Array<[exerciseId: string, sets: Array<[load: number, reps: number, seconds?: number]>]>} entries
 *   a timed hold's sets give seconds instead of reps
 */
const day = (date, entries) => ({
  id: `w-${date}`,
  date,
  startedAt: `${date}T18:00:00.000Z`,
  finishedAt: `${date}T19:00:00.000Z`,
  gymId: "gym-work",
  entries: entries.map(([exerciseId, sets]) => ({
    exerciseId,
    sets: sets.map(([load, reps, seconds]) => ({
      load,
      unit: "lb",
      ...(seconds === undefined ? { reps } : { seconds }),
      loggedAt: `${date}T18:10:00.000Z`,
    })),
  })),
});

/**
 * `n` sets of `load` × `reps`.
 * @param {number} n
 * @param {number} load
 * @param {number} reps
 * @returns {Array<[number, number]>}
 */
const times = (n, load, reps) => Array.from({ length: n }, () => [load, reps]);

/**
 * Twelve weeks of made-up training for the Stats board (#82, #83, #88): a
 * push workout each Wednesday with bench press getting heavier (135 × 8 on
 * Aug 5 up to 160 × 8 on Oct 21) and face pulls, and a pull-and-legs
 * workout each Friday with planks; the week of Sep 7 off. A training week
 * comes to 12 hard sets of chest and 10 of triceps (in the band), 23.5 of
 * lats (over) and 4 of quads (under); by region, Push 28, Pull 56, Legs 8,
 * Core 6. The e1RM card was left on bench press.
 */
const STATS = {
  gyms: GYMS.gyms,
  settings: [
    {
      id: "user",
      lastGymId: "gym-work",
      dashboardExerciseId: "barbell-bench-press",
    },
  ],
  workouts: /** @type {Array<[string, string, number]>} */ ([
    ["2026-08-05", "2026-08-07", 135],
    ["2026-08-12", "2026-08-14", 135],
    ["2026-08-19", "2026-08-21", 140],
    ["2026-08-26", "2026-08-28", 140],
    ["2026-09-02", "2026-09-04", 145],
    ["2026-09-16", "2026-09-18", 145],
    ["2026-09-23", "2026-09-25", 150],
    ["2026-09-30", "2026-10-02", 150],
    ["2026-10-07", "2026-10-09", 155],
    ["2026-10-14", "2026-10-16", 155],
    ["2026-10-21", "2026-10-23", 160],
  ]).flatMap(([push, pull, load]) => [
    day(push, [
      [
        "barbell-bench-press",
        [[load, 8], [load, 8], [load, 7], ...times(3, load - 10, 10)],
      ],
      ["incline-db-press", times(6, 50, 10)],
      ["triceps-pushdown", times(4, 60, 12)],
      ["face-pull", times(3, 40, 15)],
    ]),
    day(pull, [
      ["lat-pulldown", times(12, 120, 10)],
      ["seated-cable-row", times(10, 110, 10)],
      ["db-curl", times(4, 30, 12)],
      ["leg-press", times(4, 270, 10)],
      [
        "plank",
        [
          [0, 0, 60],
          [0, 0, 60],
          [0, 0, 60],
        ],
      ],
    ]),
  ]),
};

/**
 * The workout in progress further on (#63): four bench sets logged, a
 * warm-up and three working sets, so set 05 is next.
 */
const WORKOUT_MANY = {
  ...WORKOUT,
  workouts: WORKOUT.workouts.map((workout) =>
    workout.id === "w-now"
      ? {
          ...workout,
          entries: workout.entries.map((entry, i) =>
            i === 0
              ? {
                  ...entry,
                  sets: [
                    ...entry.sets,
                    ...[
                      [135, 8, 2],
                      [135, 7, 1],
                    ].map(([load, reps, rir], j) => ({
                      load,
                      unit: "lb",
                      reps,
                      rir,
                      loggedAt: `2026-10-25T18:1${2 + j * 4}:00.000Z`,
                    })),
                  ],
                }
              : entry,
          ),
        }
      : workout,
  ),
};

/** A workout just started, nothing added yet. */
const WORKOUT_EMPTY = {
  gyms: GYMS.gyms,
  settings: [{ id: "user", lastGymId: "gym-work", workoutInProgress: "w-new" }],
  workouts: [
    {
      id: "w-new",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:30:00.000Z",
      gymId: "gym-work",
      entries: [],
    },
  ],
};

/** A finished workout, with a note. */
const WORKOUT_DONE = {
  gyms: GYMS.gyms,
  settings: [{ id: "user", lastGymId: "gym-work" }],
  workouts: [
    {
      id: "w-done",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      finishedAt: "2026-10-25T18:47:00.000Z",
      gymId: "gym-work",
      note: "Slept 5 hrs",
      entries: [
        {
          exerciseId: "barbell-bench-press",
          sets: [
            {
              load: 135,
              unit: "lb",
              reps: 8,
              loggedAt: "2026-10-25T18:08:00.000Z",
            },
            {
              load: 135,
              unit: "lb",
              reps: 7,
              loggedAt: "2026-10-25T18:12:00.000Z",
            },
          ],
        },
        {
          exerciseId: "lat-pulldown",
          sets: [
            {
              load: 120,
              unit: "lb",
              reps: 10,
              loggedAt: "2026-10-25T18:20:00.000Z",
            },
          ],
        },
      ],
    },
  ],
};

/** A local time on Friday 23 Oct 2026. */
const local = (/** @type {number} */ hour, /** @type {number} */ minute) =>
  new Date(2026, 9, 23, hour, minute).toISOString();
/**
 * A workout left in progress since Friday evening (#45): opening the Log tab
 * finishes it at its last set, 7:42 pm local time.
 */
const ABANDONED = {
  gyms: GYMS.gyms,
  settings: [{ id: "user", lastGymId: "gym-work", workoutInProgress: "w-fri" }],
  workouts: [
    {
      id: "w-fri",
      date: "2026-10-23",
      startedAt: local(19, 0),
      gymId: "gym-work",
      entries: [
        {
          exerciseId: "barbell-bench-press",
          sets: [
            { load: 135, unit: "lb", reps: 8, loggedAt: local(19, 10) },
            { load: 135, unit: "lb", reps: 7, loggedAt: local(19, 20) },
          ],
        },
        {
          exerciseId: "lat-pulldown",
          sets: [{ load: 120, unit: "lb", reps: 10, loggedAt: local(19, 42) }],
        },
        { exerciseId: "leg-press", sets: [] },
      ],
    },
  ],
};

/** A made-up three-day routine (#14), saved once. */
const PPL = {
  id: "r-ppl",
  name: "PPL Hypertrophy",
  versions: [
    {
      number: 1,
      savedAt: "2026-10-01T18:00:00.000Z",
      days: [
        {
          id: "d-push",
          name: "Push A",
          slots: [
            {
              exerciseId: "barbell-bench-press",
              sets: 3,
              repMin: 6,
              repMax: 10,
              rir: 2,
            },
            { exerciseId: "incline-db-press", sets: 3, repMin: 8, repMax: 12 },
            { exerciseId: "triceps-pushdown", sets: 3, repMin: 10, repMax: 15 },
          ],
        },
        {
          id: "d-pull",
          name: "Pull A",
          slots: [
            {
              exerciseId: "lat-pulldown",
              sets: 4,
              repMin: 8,
              repMax: 12,
              rir: 1,
            },
            { exerciseId: "seated-cable-row", sets: 3, repMin: 8, repMax: 12 },
          ],
        },
        {
          id: "d-legs",
          name: "Legs A",
          slots: [
            { exerciseId: "leg-press", sets: 4, repMin: 10, repMax: 15 },
            { exerciseId: "leg-extension", sets: 3, repMin: 12, repMax: 15 },
          ],
        },
      ],
    },
  ],
};

/** Push A done on Oct 23, so Pull A is next. */
const ROUTINE = {
  gyms: GYMS.gyms,
  settings: [{ id: "user", lastGymId: "gym-work" }],
  routines: [PPL],
  workouts: [
    {
      ...benchDay("2026-10-23", [[135, 8]]),
      routine: { routineId: "r-ppl", version: 1, dayId: "d-push" },
    },
  ],
};

/** Pull A in progress, with an exercise added on the day. */
const ROUTINE_WORKOUT = {
  ...ROUTINE,
  settings: [
    { id: "user", lastGymId: "gym-work", workoutInProgress: "w-pull" },
  ],
  workouts: [
    ...ROUTINE.workouts,
    {
      id: "w-pull",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-work",
      routine: { routineId: "r-ppl", version: 1, dayId: "d-pull" },
      entries: [
        {
          exerciseId: "lat-pulldown",
          sets: [
            {
              load: 120,
              unit: "lb",
              reps: 10,
              rir: 2,
              loggedAt: "2026-10-25T18:05:00.000Z",
            },
          ],
        },
        { exerciseId: "seated-cable-row", sets: [] },
        { exerciseId: "cable-fly", sets: [] },
      ],
    },
  ],
};

/**
 * Push A just started, after a bench press workout on `date` that hit the
 * top of its 6–10 rep range: Oct 20 suggests going up, Oct 1 a comeback
 * (#15).
 * @param {string} date YYYY-MM-DD
 */
const pushAfter = (date) => ({
  ...ROUTINE,
  settings: [
    { id: "user", lastGymId: "gym-work", workoutInProgress: "w-push" },
  ],
  workouts: [
    {
      ...benchDay(date, [
        [135, 10],
        [135, 10],
        [135, 10, 1],
      ]),
      routine: { routineId: "r-ppl", version: 1, dayId: "d-push" },
    },
    {
      id: "w-push",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-work",
      routine: { routineId: "r-ppl", version: 1, dayId: "d-push" },
      entries: [
        { exerciseId: "barbell-bench-press", sets: [] },
        { exerciseId: "incline-db-press", sets: [] },
        { exerciseId: "triceps-pushdown", sets: [] },
      ],
    },
  ],
});

/**
 * A finished made-up workout of one exercise's sets on `date` (#19).
 * @param {string} date YYYY-MM-DD
 * @param {string} exerciseId
 * @param {object[]} sets each set's measure
 */
const typeDay = (date, exerciseId, sets) => ({
  id: `w-${exerciseId}-${date}`,
  date,
  startedAt: `${date}T18:00:00.000Z`,
  finishedAt: `${date}T19:00:00.000Z`,
  gymId: "gym-work",
  entries: [
    {
      exerciseId,
      sets: sets.map((set) => ({
        load: 0,
        unit: "lb",
        loggedAt: `${date}T18:10:00.000Z`,
        ...set,
      })),
    },
  ],
});

/**
 * A workout in progress with one exercise of each other type (#19), after a
 * workout of each on Oct 20 and with body weight entries.
 */
const TYPES = {
  gyms: GYMS.gyms,
  settings: [
    { id: "user", lastGymId: "gym-work", workoutInProgress: "w-types" },
  ],
  bodyWeights: [
    {
      id: "bw-1",
      date: "2026-10-01",
      load: 180,
      unit: "lb",
      loggedAt: "2026-10-01T07:30:00.000Z",
    },
    {
      id: "bw-2",
      date: "2026-10-22",
      load: 181.6,
      unit: "lb",
      loggedAt: "2026-10-22T07:30:00.000Z",
    },
  ],
  workouts: [
    typeDay("2026-10-13", "pull-up", [
      { reps: 10 },
      { reps: 8 },
      { load: 10, reps: 6 },
    ]),
    typeDay("2026-10-20", "pull-up", [
      { reps: 12 },
      { load: 10, reps: 8 },
      { load: 25, reps: 5 },
    ]),
    typeDay("2026-10-20", "assisted-pull-up", [
      { load: 40, reps: 12 },
      { load: 40, reps: 12 },
    ]),
    typeDay("2026-10-20", "farmers-carry", [
      { load: 70, seconds: 45 },
      { load: 70, seconds: 40 },
    ]),
    typeDay("2026-10-20", "treadmill", [
      { seconds: 1200, distance: 2, distanceUnit: "mi" },
    ]),
    {
      id: "w-types",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-work",
      entries: [
        {
          exerciseId: "pull-up",
          sets: [
            {
              load: 0,
              unit: "lb",
              reps: 12,
              loggedAt: "2026-10-25T18:04:00.000Z",
            },
          ],
        },
        { exerciseId: "assisted-pull-up", sets: [] },
        { exerciseId: "farmers-carry", sets: [] },
        { exerciseId: "treadmill", sets: [] },
      ],
    },
  ],
};

/** The workout in progress, with bench press settings and a pinned note (#21). */
const NOTED = {
  ...WORKOUT,
  exerciseSettings: [
    {
      id: "barbell-bench-press",
      rest: 120,
      note: "Bench on notch 3, feet flat",
    },
  ],
};

/**
 * A shot on a 1280 × 800 desktop (#23).
 * @param {string} name
 * @param {string} route
 * @param {Record<string, object[]>} seed
 * @returns {Shot}
 */
const desktop = (name, route, seed) => ({
  name,
  as: "owner",
  route,
  seed,
  viewport: { width: 1280, height: 800 },
});

/** A small phone, 360 px wide, for what must still fit on one. */
const SMALL_PHONE = { width: 360, height: 740 };

/** The narrowest phone a row must still fit on (#117). */
const NARROWEST_PHONE = { width: 320, height: 740 };

/** The screen a shot is taken on unless it gives its own. */
export const PHONE = { width: 390, height: 844 };

/**
 * Push A in progress, stored with bench press and lat pulldown paired and a
 * round of each logged (#17), after an Oct 20 workout that paired them too:
 * data from before supersets came out of the app (#167), which no screen
 * shows a superset for now.
 */
const STORED_PAIR = {
  ...pushAfter("2026-10-20"),
  workouts: [
    {
      ...benchDay("2026-10-20", [
        [135, 10],
        [135, 10],
      ]),
      entries: [
        {
          exerciseId: "barbell-bench-press",
          sets: [135, 135].map((load, i) => ({
            load,
            unit: "lb",
            reps: 10,
            loggedAt: `2026-10-20T18:1${i}:00.000Z`,
            superset: { id: "s-old", round: i + 1 },
          })),
        },
        {
          exerciseId: "lat-pulldown",
          sets: [120, 120].map((load, i) => ({
            load,
            unit: "lb",
            reps: 10,
            loggedAt: `2026-10-20T18:1${i}:30.000Z`,
            superset: { id: "s-old", round: i + 1 },
          })),
        },
      ],
    },
    {
      id: "w-push",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-work",
      supersets: [
        { id: "s-now", exerciseIds: ["barbell-bench-press", "lat-pulldown"] },
      ],
      entries: [
        {
          exerciseId: "barbell-bench-press",
          sets: [
            {
              load: 135,
              unit: "lb",
              reps: 10,
              loggedAt: "2026-10-25T18:05:00.000Z",
              superset: { id: "s-now", round: 1 },
            },
          ],
        },
        {
          exerciseId: "lat-pulldown",
          sets: [
            {
              load: 120,
              unit: "lb",
              reps: 10,
              loggedAt: "2026-10-25T18:06:00.000Z",
              superset: { id: "s-now", round: 1 },
            },
          ],
        },
        { exerciseId: "triceps-pushdown", sets: [] },
      ],
    },
  ],
};

/** Push A just started at Home, which has no barbell bench press (#16). */
const SWAP = {
  ...ROUTINE,
  settings: [
    { id: "user", lastGymId: "gym-home", workoutInProgress: "w-home" },
  ],
  workouts: [
    {
      id: "w-home",
      date: "2026-10-25",
      startedAt: "2026-10-25T18:00:00.000Z",
      gymId: "gym-home",
      routine: { routineId: "r-ppl", version: 1, dayId: "d-push" },
      entries: [
        { exerciseId: "barbell-bench-press", sets: [] },
        { exerciseId: "incline-db-press", sets: [] },
        { exerciseId: "triceps-pushdown", sets: [] },
      ],
    },
  ],
};

/** Made-up body weight entries (#18). */
const WEIGHTS = {
  ...GYMS,
  bodyWeights: [
    ["2026-10-25", 181.6],
    ["2026-10-21", 182.4],
    ["2026-10-18", 182.1],
    ["2026-10-14", 183.0],
  ].map(([date, load]) => ({
    id: `bw-${date}`,
    date,
    load,
    unit: "lb",
    loggedAt: `${date}T07:30:00.000Z`,
  })),
};

/** Made-up feedback (#124), newest first, the middle one filed. */
const FEEDBACK = {
  feedback: [
    {
      id: "fb-3",
      text: "The rest timer could buzz again when it's nearly up.",
      sentAt: "2026-10-25T18:10:00.000Z",
      workoutId: "w-made-up",
      appVersion: { commit: "0a1b2c3", date: "2026-10-24T12:00:00.000Z" },
    },
    {
      id: "fb-2",
      text: "Long exercise names push Skip off the end of the row on the workout list.",
      sentAt: "2026-10-24T07:45:00.000Z",
      appVersion: { commit: "0a1b2c3", date: "2026-10-24T12:00:00.000Z" },
      filed: 131,
    },
    {
      id: "fb-1",
      text: "Last week's tonnage beside this week's would help.\nMaybe on the Stats board?",
      sentAt: "2026-10-20T12:02:00.000Z",
      appVersion: { commit: "9f8e7d6", date: "2026-10-19T09:00:00.000Z" },
    },
  ],
};

/** A made-up coaching session's insight (#172). */
const insight = (
  /** @type {"training" | "strategy"} */ level,
  /** @type {string} */ title,
  /** @type {string} */ body,
) => ({ title, body, level });

/**
 * The first made-up coaching session (#172): no commitments, follow-ups or
 * corrections yet.
 */
const FIRST_COACHING = {
  id: "cs-1",
  savedAt: "2026-10-10T19:05:00.000Z",
  verdict: "You show up. Now make it count.",
  insights: [
    insight(
      "training",
      "Rows lag your presses",
      "Pressing outweighs pulling about two to one. Shoulders pay for that imbalance first.",
    ),
  ],
  commitments: [],
  followUps: [],
};

/**
 * Made-up coaching sessions (#172), the latest with follow-ups of the one
 * before, a correction, commitments and insights at both levels.
 */
const COACHING = {
  coachingSessions: [
    FIRST_COACHING,
    {
      id: "cs-2",
      savedAt: "2026-10-17T18:40:00.000Z",
      verdict: "Legs are on holiday. Cut the excuses.",
      insights: [
        insight(
          "training",
          "Squat twice a week",
          "Once a week leaves too long between exposures for the groove to stick.",
        ),
      ],
      commitments: [{ text: "Squat twice a week" }, { text: "Bed by 11 pm" }],
      followUps: [],
    },
    {
      id: "cs-3",
      savedAt: "2026-10-24T20:15:00.000Z",
      verdict: "Two squat days, zero excuses. Stay hard.",
      followUps: [
        {
          sessionId: "cs-2",
          commitment: "Squat twice a week",
          result: "Done: squats on Mon and Thu, both weeks.",
          checkedBy: "data",
        },
        {
          sessionId: "cs-2",
          commitment: "Bed by 11 pm",
          result: "Four nights out of seven.",
          checkedBy: "you",
        },
      ],
      corrections: [
        {
          sessionId: "cs-1",
          text: "Rows weren't lagging: a week of rows was logged under the wrong exercise.",
        },
      ],
      commitments: [
        { text: "Add a back-off set of squats at 80%" },
        { text: "Walk 20 minutes on rest days" },
      ],
      insights: [
        insight(
          "training",
          "Squat is moving again",
          "Two exposures a week gave you 10 lb in a fortnight. More frequent practice builds the skill and the strength.",
        ),
        insight(
          "training",
          "Bench stalled at 185",
          "Three weeks of 185 for 6. Hold the load, chase 8 reps, then let the app move you up.",
        ),
        insight(
          "strategy",
          "Sleep is your cheapest gain",
          "Short nights blunt recovery between hard workouts. Guard the bedtime before adding volume.",
        ),
        insight(
          "strategy",
          "Conditioning is missing",
          "No cardio in a month. Easy walking builds an aerobic base without eating into leg recovery.",
        ),
      ],
    },
  ],
};

/** @type {Shot[]} */
export const SHOTS = [
  { name: "workouts", as: "owner", route: "/workouts", seed: WORKOUT },
  {
    name: "past-workout",
    as: "owner",
    route: "/workouts/w-2026-10-14",
    seed: WORKOUT,
  },
  {
    name: "past-workout-edit",
    as: "owner",
    route: "/workouts/w-2026-10-14",
    seed: WORKOUT,
    steps: async (page) => {
      await page
        .getByRole("button", { name: "Correct Barbell Bench Press set 2" })
        .click();
      await page.getByRole("button", { name: "Delete set" }).waitFor();
    },
  },
  ...[
    ["type-bodyweight", "pull-up"],
    ["type-assisted", "assisted-pull-up"],
    ["type-timed", "farmers-carry"],
    ["type-cardio", "treadmill"],
  ].map(([name, exerciseId]) =>
    inReach({
      name,
      as: "owner",
      route: `/log/ex/${exerciseId}`,
      seed: TYPES,
    }),
  ),
  {
    name: "type-history",
    as: "owner",
    route: "/log/history/pull-up",
    seed: TYPES,
  },
  {
    name: "type-edit",
    as: "owner",
    route: "/workouts/w-treadmill-2026-10-20",
    seed: TYPES,
    steps: async (page) => {
      await page
        .getByRole("button", { name: "Correct Treadmill set 1" })
        .click();
      await page.getByRole("button", { name: "Delete set" }).waitFor();
    },
  },
  {
    // An exercise's settings, with a pinned note (#21).
    name: "exercise-settings",
    as: "owner",
    route: "/exercises/barbell-bench-press",
    seed: NOTED,
  },
  {
    name: "exercise-new",
    as: "owner",
    route: "/exercises/new",
    seed: GYMS,
    steps: async (page) => {
      await page.getByRole("textbox", { name: "Name" }).fill("Band Row");
      await page
        .getByRole("group", { name: "Primary muscle groups" })
        .getByRole("button", { name: "Lats / upper back" })
        .click();
      await page
        .getByRole("group", { name: "Secondary muscle groups" })
        .getByRole("button", { name: "Biceps" })
        .click();
    },
  },
  {
    name: "pinned-note",
    as: "owner",
    route: "/log",
    seed: NOTED,
  },
  // The wide layout (#23): a side rail, and list-and-item pages in two
  // panes. One at 1920 px and one at a 360 px phone check the extremes.
  inReach(desktop("desktop-log", "/log", WORKOUT)),
  desktop("desktop-workouts", "/workouts", WORKOUT),
  desktop("desktop-workout", "/workouts/w-2026-10-14", WORKOUT),
  desktop("desktop-routine", "/routines/r-ppl", ROUTINE),
  desktop("desktop-history", "/log/history/barbell-bench-press", WORKOUT),
  desktop("desktop-more", "/more", GYMS),
  {
    // A load typed on the log stays when History opens beside it (#23).
    ...desktop("desktop-history-kept", "/log/ex/barbell-bench-press", WORKOUT),
    steps: async (page) => {
      await page.getByRole("textbox", { name: "Load in lb" }).fill("140");
      await page.getByRole("link", { name: /History/ }).click();
      await page.getByRole("heading", { name: "Workouts" }).waitFor();
    },
  },
  {
    // A picker opened on the right keeps its Back button (#23).
    ...desktop("desktop-routine-pick", "/routines/r-ppl", ROUTINE),
    steps: async (page) => {
      await page
        .getByRole("button", { name: /Add exercise to Pull A/ })
        .click();
      await page.getByRole("button", { name: "← Back" }).waitFor();
    },
  },
  {
    name: "desktop-1920",
    as: "owner",
    route: "/workouts/w-2026-10-14",
    seed: WORKOUT,
    viewport: { width: 1920, height: 1080 },
  },
  {
    name: "phone-360",
    as: "owner",
    route: "/log",
    seed: WORKOUT,
    viewport: SMALL_PHONE,
  },
  // A workout stored with a superset (#167): no superset line or partner
  // on the last-workout line, and logging a set stays on the exercise and
  // starts the rest timer, as for any exercise.
  inReach({
    name: "stored-pair",
    as: "owner",
    route: "/log/ex/barbell-bench-press",
    seed: STORED_PAIR,
  }),
  {
    name: "stored-pair-logged",
    as: "owner",
    route: "/log/ex/barbell-bench-press",
    seed: STORED_PAIR,
    steps: async (page) => {
      await page.getByRole("button", { name: /Log set 02/ }).click();
      await page.getByRole("button", { name: /Log set 03/ }).waitFor();
    },
  },
  // The set-type row at 360 px (#110), here and with Undo armed above it.
  inReach({
    name: "set-type-360",
    as: "owner",
    route: "/log/ex/barbell-bench-press",
    seed: STORED_PAIR,
    viewport: SMALL_PHONE,
    scrollTo: ".set-type-row",
  }),
  {
    name: "set-type-undo-360",
    as: "owner",
    route: "/log/ex/barbell-bench-press",
    seed: STORED_PAIR,
    viewport: SMALL_PHONE,
    steps: async (page) => {
      await page.getByRole("button", { name: "Undo last set" }).click();
    },
    scrollTo: ".set-type-row",
  },
  // The links to the previous and next exercise, both names long, keep to
  // one line inside the gutters (#117), and the full names stay the links'
  // accessible names. The 360 px shot also checks a 320 px phone, whose
  // set-type row doesn't fit yet (#136), so that isn't a shot.
  ...[PHONE, SMALL_PHONE].map((viewport) => {
    const size = viewport === SMALL_PHONE ? "-360" : "";
    return {
      name: `nav-long${size}`,
      as: /** @type {const} */ ("owner"),
      route: "/log/ex/lat-pulldown",
      seed: STORED_PAIR,
      viewport,
      /** @param {Page} page */
      steps: async (page) => {
        for (const name of ["← Barbell Bench Press", "Triceps Pushdown →"])
          await page
            .getByRole("link", { name, exact: true })
            .waitFor({ timeout: 5000 });
        if (viewport === SMALL_PHONE) {
          await page.setViewportSize(NARROWEST_PHONE);
          await inGutters(page, ".workout-nav .chip");
          await navArrowsShow(page);
          await page.setViewportSize(viewport);
        }
        await inGutters(page, ".workout-nav .chip");
        await navArrowsShow(page);
      },
      scrollTo: ".workout-nav",
    };
  }),
  // Swaps (#16): Push A at Home, which has no barbell bench press.
  {
    name: "swap",
    as: "owner",
    route: "/log",
    seed: SWAP,
  },
  {
    name: "swapped",
    as: "owner",
    route: "/log",
    seed: SWAP,
    steps: async (page) => {
      await page
        .getByRole("group", { name: "Swap for" })
        .getByRole("button", { name: "DB Bench Press" })
        .click();
      await page.getByRole("heading", { name: "DB Bench Press" }).waitFor();
    },
  },
  {
    name: "log-earlier-date",
    as: "owner",
    route: "/log",
    seed: GYMS,
    steps: async (page) => {
      await page.getByRole("button", { name: "Earlier date" }).click();
      await page.getByLabel("Workout date").waitFor();
      await earlierDateAtBottom(page);
    },
  },
  {
    // Starting with Earlier date on still starts the workout on that date
    // (#20), wherever the chip and its field sit (#207).
    name: "log-back-dated",
    as: "owner",
    route: "/log",
    seed: GYMS,
    steps: async (page) => {
      await page.getByRole("button", { name: "Earlier date" }).click();
      await page.getByLabel("Workout date").fill("2026-10-20");
      await page.getByRole("button", { name: "Start freestyle" }).click();
      await page.getByText("At Work · Oct 20").waitFor({ timeout: 5000 });
    },
  },
  {
    // Earlier date turned on, a date picked, then turned off again: the
    // workout starts today, so its header says no date (#20, #207).
    name: "log-earlier-date-off",
    as: "owner",
    route: "/log",
    seed: GYMS,
    steps: async (page) => {
      const chip = page.getByRole("button", { name: "Earlier date" });
      await chip.click();
      await page.getByLabel("Workout date").fill("2026-10-20");
      await chip.click();
      await page.getByRole("button", { name: "Start freestyle" }).click();
      await page
        .getByText("At Work", { exact: true })
        .waitFor({ timeout: 5000 });
    },
  },
  { name: "body-weight-empty", as: "owner", route: "/body-weight", seed: GYMS },
  { name: "body-weight", as: "owner", route: "/body-weight", seed: WEIGHTS },
  {
    name: "body-weight-edit",
    as: "owner",
    route: "/body-weight",
    seed: WEIGHTS,
    steps: async (page) => {
      await page.getByRole("button", { name: "Edit" }).nth(1).click();
      await page.getByRole("button", { name: "Cancel" }).waitFor();
    },
  },
  { name: "routines", as: "owner", route: "/routines", seed: ROUTINE },
  { name: "routine", as: "owner", route: "/routines/r-ppl", seed: ROUTINE },
  {
    name: "routine-pick",
    as: "owner",
    route: "/routines/r-ppl",
    seed: ROUTINE,
    steps: async (page) => {
      await page
        .getByRole("button", { name: /Add exercise to Pull A/ })
        .click();
      await page.getByRole("heading", { name: "Add to Pull A" }).waitFor();
    },
  },
  {
    name: "log-routines",
    as: "owner",
    route: "/log",
    seed: ROUTINE,
    steps: earlierDateAtBottom,
  },
  {
    name: "routine-workout",
    as: "owner",
    route: "/log",
    seed: ROUTINE_WORKOUT,
  },
  {
    name: "suggested-up",
    as: "owner",
    route: "/log",
    seed: pushAfter("2026-10-20"),
  },
  {
    name: "suggested-comeback",
    as: "owner",
    route: "/log",
    seed: pushAfter("2026-10-01"),
  },
  {
    name: "routine-finish",
    as: "owner",
    route: "/log/exercises",
    seed: ROUTINE_WORKOUT,
  },
  { name: "checking", as: "checking" },
  { name: "sign-in", as: "signed-out" },
  { name: "not-owner", as: "not-owner" },
  { name: "log", as: "owner", route: "/log" },
  { name: "exercises", as: "owner", route: "/exercises" },
  // Coach (#172): before the first coaching session, after it, and the
  // latest of several, its top and, scrolled, its insights.
  { name: "coach", as: "owner", route: "/coach" },
  {
    name: "coach-first",
    as: "owner",
    route: "/coach",
    seed: { coachingSessions: [FIRST_COACHING] },
  },
  { name: "coach-session", as: "owner", route: "/coach", seed: COACHING },
  {
    name: "coach-session-360",
    as: "owner",
    route: "/coach",
    seed: COACHING,
    viewport: SMALL_PHONE,
  },
  {
    name: "coach-session-strategy",
    as: "owner",
    route: "/coach",
    seed: COACHING,
    scrollTo: '[data-level="strategy"]',
  },
  // Coach (#176): the earlier coaching sessions below the latest, one of
  // them opened, and the wide layout with the latest (or the one opened) on
  // the left and the list on the right, at the narrowest wide screen too.
  {
    name: "coach-earlier",
    as: "owner",
    route: "/coach",
    seed: COACHING,
    scrollTo: ".coach-earlier",
  },
  {
    name: "coach-earlier-360",
    as: "owner",
    route: "/coach",
    seed: COACHING,
    viewport: SMALL_PHONE,
    scrollTo: ".coach-earlier",
  },
  { name: "coach-open", as: "owner", route: "/coach/cs-2", seed: COACHING },
  {
    name: "coach-open-missing",
    as: "owner",
    route: "/coach/cs-gone",
    seed: COACHING,
  },
  desktop("desktop-coach", "/coach", COACHING),
  desktop("desktop-coach-open", "/coach/cs-1", COACHING),
  {
    ...desktop("desktop-coach-960", "/coach", COACHING),
    viewport: { width: 960, height: 800 },
  },
  desktop("desktop-coach-first", "/coach", {
    coachingSessions: [FIRST_COACHING],
  }),
  { name: "more", as: "owner", route: "/more" },
  { name: "more-360", as: "owner", route: "/more", viewport: SMALL_PHONE },
  // Feedback (#124): empty, and with made-up items, one of them filed.
  ...[PHONE, SMALL_PHONE].flatMap((viewport) => {
    const size = viewport === SMALL_PHONE ? "-360" : "";
    return [
      {
        name: `feedback-empty${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/feedback",
        viewport,
      },
      {
        name: `feedback${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/feedback",
        seed: FEEDBACK,
        viewport,
      },
    ];
  }),
  {
    name: "feedback-sent",
    as: "owner",
    route: "/feedback",
    seed: FEEDBACK,
    steps: async (page) => {
      await page
        .getByRole("textbox", { name: "Feedback" })
        .fill("A made-up note, just sent.");
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByText("Sent.", { exact: true }).waitFor();
    },
  },
  {
    name: "feedback-refused",
    as: "owner",
    route: "/feedback",
    steps: async (page) => {
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByText("Write some feedback first").waitFor();
    },
  },
  // The app version and the update bar (#129).
  ...[PHONE, SMALL_PHONE].flatMap((viewport) => {
    const size = viewport === SMALL_PHONE ? "-360" : "";
    /** @param {Page} page */
    const checkForUpdates = async (page) => {
      await page.getByRole("button", { name: "Check for updates" }).click();
      await page.getByText("Up to date").waitFor();
    };
    return [
      inReach({
        name: `update-bar${size}`,
        as: "owner",
        route: "/log",
        seed: WORKOUT,
        update: "ready",
        viewport,
      }),
      {
        name: `more-version${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/more",
        stamp: true,
        viewport,
        scrollTo: ".version-check",
      },
      {
        name: `more-up-to-date${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/more",
        stamp: true,
        viewport,
        steps: checkForUpdates,
        scrollTo: ".version-check",
      },
      {
        name: `more-update${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/more",
        stamp: true,
        update: /** @type {const} */ ("later"),
        viewport,
        steps: async (/** @type {Page} */ page) => {
          await page.getByRole("button", { name: "Check for updates" }).click();
          // Offered under More, and by the bar above it.
          await page
            .locator(".version-check")
            .getByRole("button", { name: "Update" })
            .waitFor();
        },
        scrollTo: ".version-check",
      },
    ];
  }),
  {
    name: "more-dev",
    as: "owner",
    route: "/more",
    scrollTo: ".version-check",
  },
  { ...desktop("desktop-update-bar", "/log", WORKOUT), update: "ready" },
  {
    // Filtering by a muscle group and searching (#27).
    name: "exercises-filtered",
    as: "owner",
    route: "/exercises",
    steps: async (page) => {
      await page.getByRole("button", { name: "Chest", exact: true }).click();
      await page
        .getByRole("searchbox", { name: "Search exercises" })
        .fill("press");
    },
  },
  {
    // Re-rendering on navigation, tab highlight included (#27).
    name: "navigated",
    as: "owner",
    route: "/more",
    steps: async (page) => {
      await page.getByRole("link", { name: "Exercises", exact: true }).click();
      await page.getByRole("link", { name: "Stats", exact: true }).click();
    },
  },
  { name: "gyms-empty", as: "owner", route: "/gyms" },
  { name: "gyms", as: "owner", route: "/gyms", seed: GYMS },
  { name: "gym", as: "owner", route: "/gyms/gym-work", seed: GYMS },
  {
    name: "gym-delete-armed",
    as: "owner",
    route: "/gyms/gym-work",
    seed: GYMS,
    steps: async (page) => {
      await page.getByRole("button", { name: "Delete gym" }).click();
    },
  },
  {
    name: "gym-searched",
    as: "owner",
    route: "/gyms/gym-work",
    seed: GYMS,
    steps: async (page) => {
      await page
        .getByRole("searchbox", { name: "Search exercises" })
        .fill("press");
    },
  },
  { name: "picker", as: "owner", route: "/exercises", seed: GYMS },
  { name: "log-start", as: "owner", route: "/log", seed: GYMS },
  { name: "log-auto-finished", as: "owner", route: "/log", seed: ABANDONED },
  {
    // Mentioned once: back on the Log tab, the line is gone (#45).
    name: "log-auto-finished-gone",
    as: "owner",
    route: "/log",
    seed: ABANDONED,
    async steps(page) {
      await page.getByText(/was finished at/).waitFor();
      await page.getByRole("link", { name: "More", exact: true }).click();
      await page.getByRole("link", { name: "Log", exact: true }).click();
      await page.getByRole("button", { name: /Start freestyle/ }).waitFor();
    },
  },
  // The logging screen at 390 and 360 px: the first set, set 03 with two
  // logged, set 05 with four logged, resting, resting after a new record,
  // and after Skip.
  ...[PHONE, SMALL_PHONE].flatMap((viewport) => {
    const size = viewport === SMALL_PHONE ? "-360" : "";
    /** @type {Array<[Shot, { resting?: boolean }?]>} */
    const shots = [
      [{ name: `workout${size}`, as: "owner", route: "/log", seed: WORKOUT }],
      [
        {
          name: `workout-many${size}`,
          as: "owner",
          route: "/log",
          seed: WORKOUT_MANY,
          steps: async (page) => {
            await page.getByRole("button", { name: /Log set 05/ }).waitFor();
          },
        },
      ],
      [
        {
          name: `workout-next${size}`,
          as: "owner",
          route: "/log/ex/lat-pulldown",
          seed: WORKOUT,
        },
      ],
      [
        {
          name: `record${size}`,
          as: "owner",
          route: "/log",
          seed: WORKOUT,
          steps: async (page) => {
            await page.getByRole("textbox", { name: "Load in lb" }).fill("140");
            await page.getByRole("button", { name: /Log set 03/ }).click();
            await page.getByText(/New record/).waitFor();
          },
        },
        { resting: true },
      ],
      [
        {
          name: `rest${size}`,
          as: "owner",
          route: "/log",
          seed: WORKOUT,
          steps: logThenRest(0),
        },
        { resting: true },
      ],
      [
        {
          name: `rest-skipped${size}`,
          as: "owner",
          route: "/log",
          seed: WORKOUT,
          steps: async (page) => {
            await logThenRest(24)(page);
            await page.getByRole("button", { name: "Skip" }).click();
            await page.getByRole("timer").waitFor({ state: "hidden" });
          },
        },
      ],
    ];
    return shots.map(([shot, options]) =>
      inReach({ ...shot, viewport }, options),
    );
  }),
  {
    name: "workout-choices",
    as: "owner",
    route: "/log",
    seed: WORKOUT,
    steps: async (page) => {
      await page.getByRole("button", { name: "1", exact: true }).click();
      await page.getByRole("button", { name: "Drop set" }).click();
    },
  },
  {
    name: "workout-undo-armed",
    as: "owner",
    route: "/log",
    seed: WORKOUT,
    steps: async (page) => {
      await page.getByRole("button", { name: "Undo last set" }).click();
    },
  },
  {
    name: "workout-undone",
    as: "owner",
    route: "/log",
    seed: WORKOUT,
    steps: async (page) => {
      await page.getByRole("button", { name: "Undo last set" }).click();
      await page.getByRole("button", { name: /Tap again to undo/ }).click();
      await page.getByRole("button", { name: /Log set 02/ }).waitFor();
    },
  },
  {
    name: "history",
    as: "owner",
    route: "/log/history/barbell-bench-press",
    seed: WORKOUT,
  },
  {
    name: "history-tapped",
    as: "owner",
    route: "/log/history/barbell-bench-press",
    seed: WORKOUT,
    steps: async (page) => {
      await page.getByRole("img", { name: /^e1RM by workout/ }).focus();
      await page.keyboard.press("ArrowLeft");
      await page.locator(".chart-tip", { hasText: "Oct 14" }).waitFor();
    },
  },
  {
    name: "history-workouts",
    as: "owner",
    route: "/log/history/barbell-bench-press",
    seed: WORKOUT,
    steps: async (page) => {
      await page
        .getByRole("heading", { name: "Workouts" })
        .scrollIntoViewIfNeeded();
      await page.evaluate(() => globalThis.scrollBy(0, 400));
    },
  },
  inReach(
    {
      name: "rest-paused",
      as: "owner",
      route: "/log",
      seed: WORKOUT,
      steps: async (page) => {
        await logThenRest(24)(page);
        await page.getByRole("button", { name: "Pause" }).click();
        await page.getByText("Paused", { exact: true }).waitFor();
      },
    },
    { resting: true },
  ),
  inReach(
    {
      name: "rest-over",
      as: "owner",
      route: "/log",
      seed: WORKOUT,
      steps: logThenRest(91),
    },
    { resting: true },
  ),
  { name: "workout-empty", as: "owner", route: "/log", seed: WORKOUT_EMPTY },
  {
    name: "workout-list",
    as: "owner",
    route: "/log/exercises",
    seed: WORKOUT,
  },
  // Removing an exercise added by mistake (#122): Bench Press has two sets,
  // so its Remove arms first; a tap elsewhere disarms it; the second tap
  // takes it out, and the Log tab moves on to Lat Pulldown.
  ...[PHONE, SMALL_PHONE].flatMap((viewport) => {
    const size = viewport === SMALL_PHONE ? "-360" : "";
    /** @param {Page} page */
    const arm = async (page) => {
      await page
        .getByRole("button", { name: "Remove Barbell Bench Press" })
        .click();
      await page
        .getByRole("button", { name: "Tap again to remove 2 sets" })
        .waitFor();
    };
    return [
      {
        name: `workout-remove${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/log/exercises",
        seed: WORKOUT,
        viewport,
        steps: async (/** @type {Page} */ page) => {
          await inGutters(page, ".workout-row-actions");
          await rowsFit(page);
        },
      },
      {
        name: `workout-remove-armed${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/log/exercises",
        seed: WORKOUT,
        viewport,
        steps: async (/** @type {Page} */ page) => {
          await arm(page);
          await inGutters(page, ".workout-row-actions");
          await rowsFit(page);
        },
      },
      {
        name: `workout-remove-disarmed${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/log/exercises",
        seed: WORKOUT,
        viewport,
        steps: async (/** @type {Page} */ page) => {
          const unarmed = page.getByRole("button", {
            name: "Remove Barbell Bench Press",
          });
          // A tap elsewhere disarms it…
          await arm(page);
          await page.locator(".title").click();
          await unarmed.waitFor();
          // …and so does waiting 4 s.
          await arm(page);
          await unarmed.waitFor({ timeout: 6000 });
        },
      },
      {
        name: `workout-removed-log${size}`,
        as: /** @type {const} */ ("owner"),
        route: "/log/exercises",
        seed: WORKOUT,
        viewport,
        steps: async (/** @type {Page} */ page) => {
          await arm(page);
          await page
            .getByRole("button", { name: "Tap again to remove 2 sets" })
            .click();
          await page
            .getByRole("button", { name: "Remove Barbell Bench Press" })
            .waitFor({ state: "detached" });
          // Back to the Log tab as it was, on the removed exercise.
          await page.evaluate(() => {
            globalThis.location.hash = "#/log/ex/barbell-bench-press";
          });
          await page.getByRole("heading", { name: "Lat Pulldown" }).waitFor();
        },
      },
    ];
  }),
  { name: "workout-add", as: "owner", route: "/log/add", seed: WORKOUT },
  {
    name: "workout-done",
    as: "owner",
    route: "/log/done/w-done",
    seed: WORKOUT_DONE,
  },
  { name: "workout-discarded", as: "owner", route: "/log/done", seed: GYMS },
  {
    // The whole flow through the real screens (#11).
    name: "flow-logged",
    as: "owner",
    route: "/log",
    seed: GYMS,
    steps: logTwoSets,
  },
  {
    name: "flow-finished",
    as: "owner",
    route: "/log",
    seed: GYMS,
    steps: async (page) => {
      await logTwoSets(page);
      await page
        .getByRole("link", { name: /this workout's exercises/ })
        .click();
      await page.getByRole("button", { name: "Finish workout" }).click();
      await page.getByRole("heading", { name: "Workout done" }).waitFor();
    },
  },
  {
    name: "picker-empty-gym",
    as: "owner",
    route: "/exercises",
    seed: {
      gyms: [{ id: "gym-new", name: "Hotel", exerciseIds: [] }],
      settings: [{ id: "user", lastGymId: "gym-new" }],
    },
  },
  {
    name: "picker-show-all",
    as: "owner",
    route: "/exercises",
    seed: GYMS,
    steps: async (page) => {
      await page.getByRole("button", { name: "Show all" }).click();
    },
  },
  { name: "stats", as: "owner", route: "/stats", seed: STATS },
  {
    name: "stats-4w",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      await page.getByRole("button", { name: "4W" }).click();
      await page.getByText("/ 3 WKS").waitFor();
    },
  },
  {
    name: "stats-hard-sets",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const heading = page.getByRole("heading", { name: /Target 10/ });
      await heading.evaluate((el) => el.scrollIntoView());
    },
  },
  {
    name: "stats-tapped",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      await page.getByRole("img", { name: /^e1RM by workout/ }).focus();
      await page.keyboard.press("ArrowLeft");
      await page.getByRole("link", { name: /Open workout/ }).waitFor();
    },
  },
  {
    name: "stats-mark",
    as: "owner",
    route: "/stats/hard-sets:chest:12w",
    seed: STATS,
  },
  {
    // A mark link that names nothing on the board: an impossible date
    // (#213).
    name: "stats-mark-unknown",
    as: "owner",
    route: "/stats/day:2026-13-45",
    seed: STATS,
  },
  desktop("desktop-stats-mark", "/stats/hard-sets:chest:12w", STATS),
  desktop(
    "desktop-stats-mark-workout",
    "/stats/workout/hard-sets:chest:12w~w-2026-10-21",
    STATS,
  ),
  {
    name: "stats-mark-workout",
    as: "owner",
    route: "/stats/workout/hard-sets:chest:12w~w-2026-10-21",
    seed: STATS,
  },
  {
    name: "stats-point",
    as: "owner",
    route: "/stats/point/w-2026-10-21",
    seed: STATS,
  },
  desktop("desktop-stats-point", "/stats/point/w-2026-10-21", STATS),
  {
    name: "stats-calendar",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const calendar = page.locator(".calendar");
      await calendar.evaluate((el) => el.scrollIntoView({ block: "center" }));
      // From today, Sunday Oct 25, back a week and up to Friday Oct 16.
      await calendar.focus();
      for (const key of ["ArrowLeft", "ArrowUp", "ArrowUp"])
        await page.keyboard.press(key);
      await page.getByText("Oct 16", { exact: false }).first().waitFor();
    },
  },
  {
    name: "stats-calendar-1y",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      await page.getByRole("button", { name: "1Y" }).click();
      await page.getByText("52 weeks").waitFor();
      const calendar = page.locator(".calendar");
      await calendar.evaluate((el) => el.scrollIntoView({ block: "center" }));
      // A tap near Friday Oct 16: the second-last column, the fifth row.
      const box = await calendar.boundingBox();
      if (!box) throw new Error("No calendar");
      await calendar.dispatchEvent("pointerdown", {
        pointerType: "touch",
        clientX: box.x + (box.width * 50.5) / 52,
        clientY: box.y + (box.height * 4.5) / 7,
      });
      await page.getByText("Oct 16", { exact: false }).first().waitFor();
    },
  },
  {
    name: "stats-tonnage",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const chart = page.getByRole("img", { name: /^Tonnage by week/ });
      await chart.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await chart.focus();
      await page.getByText("week of Oct 19").waitFor();
    },
  },
  {
    name: "stats-region-split",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const chart = page.getByRole("img", {
        name: /^Hard sets per week by region/,
      });
      await chart.evaluate((el) => el.scrollIntoView({ block: "center" }));
      // The latest week's Pull, one up from Push.
      await chart.focus();
      await page.keyboard.press("ArrowUp");
      await page.getByText("Pull 56", { exact: false }).first().waitFor();
    },
  },
  {
    name: "stats-records",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const heading = page.getByRole("heading", { name: "Records" });
      await heading.evaluate((el) => el.scrollIntoView());
    },
  },
  {
    name: "stats-body-map",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const map = page.getByRole("img", { name: /^Body heat map/ });
      await map.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await map.focus(); // starts on Chest
      await page.getByText("hard sets a week · Chest").waitFor();
    },
  },
  {
    name: "stats-body-map-tapped",
    as: "owner",
    route: "/stats",
    seed: STATS,
    steps: async (page) => {
      const map = page.getByRole("img", { name: /^Body heat map/ });
      await map.evaluate((el) => el.scrollIntoView({ block: "center" }));
      // A tap on the right-hand lat of the back figure, a mirrored shape,
      // near its top edge: card point (291, 72) of the card's 358 × 324
      // frame. The rear delt's centre is nearer there than the lat's, so
      // only a true in-shape hit reads the lats. Redrawing the figures or
      // the frame means moving this point.
      const box = await map.boundingBox();
      if (!box) throw new Error("No body map");
      await map.dispatchEvent("pointerdown", {
        pointerType: "touch",
        clientX: box.x + (box.width * 291) / 358,
        clientY: box.y + (box.height * 72) / 324,
      });
      await page.getByText("hard sets a week · Lats / upper back").waitFor();
    },
  },
  {
    ...desktop("desktop-stats-body-map", "/stats", STATS),
    steps: async (page) => {
      const map = page.getByRole("img", { name: /^Body heat map/ });
      await map.evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
  },
  // The board on a wide screen (#90), and where Forge opens with no route.
  // Each wide shot also fails if a card is split across columns.
  { ...desktop("desktop-stats", "/stats", STATS), steps: noSplitCards },
  {
    ...desktop("desktop-stats-960", "/stats", STATS),
    viewport: { width: 960, height: 800 },
  },
  {
    ...desktop("desktop-stats-1920", "/stats", STATS),
    viewport: { width: 1920, height: 1080 },
    steps: noSplitCards,
  },
  {
    name: "stats-360",
    as: "owner",
    route: "/stats",
    seed: STATS,
    viewport: { width: 360, height: 800 },
  },
  desktop("desktop-home", "", STATS),
  { name: "home", as: "owner", route: "", seed: STATS },
  { name: "stats-empty", as: "owner", route: "/stats", seed: GYMS },
];
