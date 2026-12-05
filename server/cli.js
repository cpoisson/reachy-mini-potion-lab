// `npm run say -- "texte"` and `npm run emote -- laughing1`: talk to the robot
// without the game (and without the server).
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createBridge } from "./bridge.js";
import { createRobot } from "./robot.js";
import { createTts, macSynth } from "./tts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [command, ...rest] = process.argv.slice(2);
const arg = rest.join(" ").trim();
if (!["say", "emote"].includes(command) || !arg) {
  console.error('usage: npm run say -- "texte"   |   npm run emote -- <move>');
  process.exit(2);
}

const robot = createRobot({ baseUrl: process.env.ROBOT_URL ?? "http://reachy-mini.local:8000" });
const tts = createTts({
  cacheDir: join(root, ".cache", "tts"),
  voicesDir: join(root, "voices"),
  synth: macSynth({ voice: process.env.TTS_VOICE ?? "Thomas", rate: process.env.TTS_RATE }),
});
const bridge = createBridge({ robot, tts, mode: process.env.ROBOT === "mock" ? "mock" : "live" });
await bridge.start({ wake: false });
if (bridge.robotState !== "live") {
  console.error("Robot not reachable.");
  process.exit(1);
}

if (command === "say") {
  const out = await bridge.say(arg);
  console.log(`say (${out.robot}, ${out.durationMs} ms): ${arg}`);
  await new Promise((r) => setTimeout(r, out.durationMs + 300));
} else {
  const moves = JSON.parse(await readFile(join(root, "content", "emotions.json"), "utf8")).moves;
  if (!moves.includes(arg)) {
    console.error(`unknown move "${arg}". Valid: ${moves.join(", ")}`);
    process.exit(2);
  }
  bridge.emote(arg);
  console.log(`emote: ${arg}`);
  await new Promise((r) => setTimeout(r, 4500)); // the move request is fire-and-forget
}
