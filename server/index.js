// Entry point: `npm start` (live robot) or `npm run start:mock` (ROBOT=mock).
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createApp } from "./app.js";
import { createBridge } from "./bridge.js";
import { createRobot } from "./robot.js";
import { createTts, macSynth } from "./tts.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT ?? 4321);
const mode = process.env.ROBOT === "mock" ? "mock" : "live";

const robot = createRobot({ baseUrl: process.env.ROBOT_URL ?? "http://reachy-mini.local:8000" });
const tts = createTts({
  cacheDir: join(root, ".cache", "tts"),
  voicesDir: join(root, "voices"),
  synth: macSynth({ voice: process.env.TTS_VOICE ?? "Thomas", rate: process.env.TTS_RATE }),
});
const bridge = createBridge({ robot, tts, mode });
const server = createApp({ bridge, tts, webDir: join(root, "web"), contentDir: join(root, "content") });

server.listen(port, () => {
  console.log(`Le labo du Professeur Reachy: http://localhost:${port}`);
  bridge.start();
});

let closing = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    if (closing) process.exit(1); // second Ctrl+C: leave now
    closing = true;
    console.log(`\n${signal}: putting the robot to sleep...`);
    server.close();
    await bridge.shutdown();
    process.exit(0);
  });
}
