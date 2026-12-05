// Entry point. `npm start`: the Docteur speaks through the conversation app on
// the robot. `npm run start:tts`: scripted Mac voice played by the robot.
// `npm run start:mock`: no robot at all, the page plays the scripted voice.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { createBridge } from "./bridge.js";
import { createDocteurBridge, createRpc } from "./docteur.js";
import { createRobot } from "./robot.js";
import { createTts, macSynth } from "./tts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT ?? 4321);
const mode = process.env.ROBOT === "mock" ? "mock" : "live";

const voice = mode === "mock" ? "tts" : (process.env.VOICE ?? "docteur");
const robotUrl = process.env.ROBOT_URL ?? "http://reachy-mini.local:8000";
const robot = createRobot({ baseUrl: robotUrl });
const tts = createTts({
  cacheDir: join(root, ".cache", "tts"),
  voicesDir: join(root, "voices"),
  synth: macSynth({ voice: process.env.TTS_VOICE ?? "Thomas", rate: process.env.TTS_RATE }),
});
// First names of the children, one per line, in a git-ignored file: never committed.
function readPlayers() {
  try {
    return readFileSync(join(root, "local", "enfants.txt"), "utf8")
      .split("\n")
      .map((line) => line.trim().slice(0, 30))
      .filter(Boolean)
      .slice(0, 12);
  } catch {
    return [];
  }
}
const players = readPlayers();

// With first names, the persona's rule about numbered assistants is replaced.
function personaInstructions() {
  const base = readFileSync(join(root, "docteur", "instructions.txt"), "utf8");
  if (!players.length) return base;
  const rule = `- Tes assistants d'aujourd'hui s'appellent : ${players.join(", ")}. Appelle-les par leur prénom, jamais par un numéro.`;
  const numbered = /^- Les enfants sont tes assistants.*$/m;
  return numbered.test(base) ? base.replace(numbered, rule) : `${base.trimEnd()}\n${rule}\n`;
}

function docteurBridge() {
  const rpcUrl = process.env.DOCTEUR_RPC_URL ?? `ws://${new URL(robotUrl).hostname}:7860/rpc`;
  return createDocteurBridge({
    rpc: createRpc({ url: rpcUrl }),
    robot,
    // Which side of the robot the screen is on, from the robot's point of view.
    screenSide: process.env.SCREEN_SIDE === "right" ? "right" : "left",
    persona: {
      name: "docteur_zinzibus_labo",
      instructions: personaInstructions(),
      greeting: readFileSync(join(root, "docteur", "greeting.txt"), "utf8").trim(),
      tools: "play_emotion\nstop_emotion\ndance\nstop_dance\nmove_head\nidle_do_nothing\n",
      voice: process.env.DOCTEUR_VOICE ?? "Aiden",
    },
  });
}
const bridge = voice === "docteur" ? docteurBridge() : createBridge({ robot, tts, mode });
const server = createApp({ bridge, tts, players, webDir: join(root, "web"), contentDir: join(root, "content") });

server.listen(port, () => {
  console.log(`Le labo du Docteur Zinzibus: http://localhost:${port} (voix: ${voice}, ${players.length || "aucun"} prénom${players.length > 1 ? "s" : ""})`);
  bridge.start();
});

let closing = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    if (closing) process.exit(1); // second Ctrl+C: leave now
    closing = true;
    console.log(`\n${signal}: closing...`);
    server.close();
    await bridge.shutdown();
    process.exit(0);
  });
}
