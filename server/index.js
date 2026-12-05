// Entry point. `npm start`: the Docteur speaks through the conversation app on
// the robot. `npm run start:tts`: scripted Mac voice played by the robot.
// `npm run start:mock`: no robot at all, the page plays the scripted voice.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { createBridge } from "./bridge.js";
import { createDocteurBridge, createRpc } from "./docteur.js";
import { listLanguages, loadLanguage, personaInstructions } from "./lang.js";
import { createRobot } from "./robot.js";
import { createTts, macSynth } from "./tts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const contentDir = join(root, "content");
const port = Number(process.env.PORT ?? 4321);
const mode = process.env.ROBOT === "mock" ? "mock" : "live";

const voice = mode === "mock" ? "tts" : (process.env.VOICE ?? "docteur");
const robotUrl = process.env.ROBOT_URL ?? "http://reachy-mini.local:8000";
const robot = createRobot({ baseUrl: robotUrl });

// The language of the game: GAME_LANG (fr by default), one of the packs found in content/. The page
// may ask for another one (POST /api/lang).
const languages = listLanguages(contentDir);
const asked = process.env.GAME_LANG ?? "fr";
if (!languages.includes(asked)) console.warn(`GAME_LANG=${asked}: no content/${asked}/pack.json, using ${languages[0]}`);
let language = loadLanguage(contentDir, languages.includes(asked) ? asked : languages[0]);

const tts = createTts({
  cacheDir: join(root, ".cache", "tts"),
  voicesDir: join(root, "voices"),
  synth: macSynth({ voice: () => process.env.TTS_VOICE ?? language.pack.macVoice ?? "Thomas", rate: process.env.TTS_RATE }),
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

// The persona in the current language. With first names, its rule about numbered assistants is replaced.
const persona = () => ({
  name: "docteur_zinzibus_labo",
  instructions: personaInstructions(language, players),
  greeting: language.greeting,
  tools: "play_emotion\nstop_emotion\ndance\nstop_dance\nmove_head\nidle_do_nothing\n",
  voice: process.env.DOCTEUR_VOICE ?? "Aiden",
  language: language.lang,
  texts: language.texts,
});

function docteurBridge() {
  const rpcUrl = process.env.DOCTEUR_RPC_URL ?? `ws://${new URL(robotUrl).hostname}:7860/rpc`;
  return createDocteurBridge({
    rpc: createRpc({ url: rpcUrl }),
    robot,
    // Which side of the robot the screen is on, from the robot's point of view.
    screenSide: process.env.SCREEN_SIDE === "right" ? "right" : "left",
    persona: persona(),
  });
}
const bridge = voice === "docteur" ? docteurBridge() : createBridge({ robot, tts, mode });
const server = createApp({
  bridge,
  tts,
  players,
  webDir: join(root, "web"),
  contentDir,
  language: {
    available: languages,
    get current() {
      return language.lang;
    },
    // Another language for the whole game: its texts, and the Docteur's persona in that language.
    async set(lang) {
      if (lang === language.lang) return;
      language = loadLanguage(contentDir, lang);
      console.log(`langue : ${lang}`);
      bridge.setPersona?.(persona()); // not awaited: the Docteur is silent until it is applied
    },
  },
});

server.listen(port, () => {
  console.log(`Le labo du Docteur Zinzibus: http://localhost:${port} (voix: ${voice}, langue: ${language.lang}, ${players.length || "aucun"} prénom${players.length > 1 ? "s" : ""})`);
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
