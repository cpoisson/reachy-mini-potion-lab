// The title screen's lab experiments (see web/main.js, titleScreen): which event
// comes next, which experiment, and the experiment itself on the lab. No robot,
// no DOM: the choices are pure functions, tested in test/title.test.js.

/** Effects of a failed experiment, with their weight; any other effect is a rare success. */
export const FAILURES = { pschitt: 3, fumee: 2, mousse: 2, slime: 2, explosion: 2 };
const SUCCESS_WEIGHT = 2;

/** Time between the start of two pours: the next bottle rises while the previous one goes back. */
export const POUR_STAGGER_MS = 1100;

/**
 * The next event of the title loop: "line", "gesture" or "experiment".
 * `past`: the kinds already played, oldest last (the last four are enough).
 * He starts with a line. An experiment is every third or fourth event, never two in a row;
 * otherwise a line follows a gesture, and a gesture follows a line or an experiment.
 */
export function nextTitleEvent(past, random = Math.random) {
  if (!past.length) return "line";
  const since = past.length - 1 - past.lastIndexOf("experiment");
  if (since >= 3 || (since === 2 && random() < 0.5)) return "experiment";
  return past.at(-1) === "gesture" ? "line" : "gesture";
}

/**
 * One experiment: `{ reaction, pour, success }`. Mostly a failure (the weights of FAILURES),
 * rarely one of the other reactions. The bottles are the reaction's combo in a random order;
 * the pschitt, which has none, gets two or three bottles that make no known combo.
 */
export function pickExperiment(reactions, potionIds, random = Math.random) {
  const usable = reactions.filter((r) => r && typeof r.effect === "string");
  const groups = Object.entries(FAILURES)
    .map(([effect, weight]) => ({ weight, list: usable.filter((r) => r.effect === effect) }))
    .filter((g) => g.list.length);
  const wins = usable.filter((r) => !(r.effect in FAILURES));
  if (wins.length) groups.push({ weight: SUCCESS_WEIGHT, list: wins });
  if (!groups.length) return null;

  let roll = random() * groups.reduce((sum, g) => sum + g.weight, 0);
  const group = groups.find((g) => (roll -= g.weight) < 0) ?? groups.at(-1);
  const reaction = group.list[Math.floor(random() * group.list.length)];

  const known = new Set(usable.filter((r) => Array.isArray(r.combo)).map((r) => [...r.combo].sort().join("+")));
  let pour = Array.isArray(reaction.combo) ? shuffle(reaction.combo, random) : [];
  for (let tries = 0; !pour.length && tries < 20; tries++) {
    const pick = shuffle(potionIds, random).slice(0, random() < 0.6 ? 2 : 3);
    if (!known.has([...pick].sort().join("+"))) pour = pick;
  }
  if (!pour.length) pour = potionIds.slice(0, 2);
  return { reaction, pour, success: !(reaction.effect in FAILURES) };
}

function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Plays one experiment on the lab: the bottles pour, the flask is shaken, the reaction plays.
 * The lab is left as the reaction leaves it; the caller resets it.
 * `until(promise)` may resolve early (the title screen ends), and `alive()` then turns false:
 * nothing more is started. `beforeShake()` and `beforeReact(effect)` are for the robot's head.
 */
export async function playExperiment(lab, { reaction, pour }, {
  alive = () => true,
  until = (promise) => promise,
  beforeShake = () => {},
  beforeReact = () => {},
} = {}) {
  for (const [i, id] of pour.entries()) {
    if (!alive()) return;
    const poured = lab.pour(id);
    await until(i < pour.length - 1 ? new Promise((resolve) => setTimeout(resolve, POUR_STAGGER_MS)) : poured);
  }
  if (!alive()) return;
  beforeShake();
  await until(lab.shake());
  if (!alive()) return;
  beforeReact(reaction.effect);
  await until(lab.react(reaction.effect));
}
