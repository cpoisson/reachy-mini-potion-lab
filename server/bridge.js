// The bridge between the game and the robot: one place that knows whether the
// robot is live, and that degrades to mock for a call when the robot fails.
//
// Behaviour verified on the real robot (Reachy Mini wireless, daemon 1.15.1):
//  - Speech and a recorded emotion can overlap: neither cancels the other, and
//    wobbling (audio-reactive head movement) is added on top of the move.
//  - Two emotions at once do NOT overlap: the second one is silently dropped
//    while the first plays. So a new emotion first stops the running move.
//  - The move POST itself takes ~1.2 s to answer (the daemon loads the move
//    first), so /api/emote answers at once and lets the robot catch up.
//  - play_sound answers immediately and the sound plays to its end.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createBridge({ robot, tts, mode = "live", log = console, probeEveryMs = 5000 }) {
  // "live": the robot is configured and last answered. "mock": ROBOT=mock, or it stopped answering.
  const forcedMock = mode === "mock";
  let live = !forcedMock;
  let probeTimer = null;
  let listed = false; // onRobot was filled from the robot's own list
  const onRobot = new Set(); // sound names known to be in the robot's /tmp

  const bridge = {
    get robotState() {
      return live ? "live" : "mock";
    },

    // Called when a robot call fails: switch to mock and probe until it is back.
    markDown(err) {
      if (forcedMock || !live) return;
      live = false;
      onRobot.clear();
      listed = false;
      log.warn?.(`[robot] unreachable, falling back to mock: ${err?.message ?? err}`);
      probeTimer = setInterval(async () => {
        try {
          await robot.daemonStatus();
          clearInterval(probeTimer);
          live = true;
          log.info?.("[robot] back online");
          await bridge.start().catch(() => {});
        } catch {
          /* still down */
        }
      }, probeEveryMs);
      probeTimer.unref?.();
    },

    // Startup (live mode). Checks the robot, makes it ready, never throws.
    //  1. daemon reachable? otherwise mock.
    //  2. no app running on the robot (the game never uses the mic).
    //  3. motors: the robot may be in "disabled" (limp). Enable them.
    //  4. wake_up: the robot comes alive; runs in the background (a few seconds).
    //  5. audio-reactive head wobbling on, once for the whole session.
    async start({ wake = true } = {}) {
      if (forcedMock) {
        log.info?.("[robot] mock mode (ROBOT=mock): no call to the robot");
        return;
      }
      try {
        await robot.daemonStatus();
      } catch (err) {
        live = false;
        log.warn?.(`[robot] not reachable at ${robot.baseUrl}: running in MOCK mode (${err.message})`);
        bridge.markDown(err);
        return;
      }
      live = true;
      log.info?.(`[robot] LIVE at ${robot.baseUrl}`);
      try {
        const app = await robot.currentApp();
        if (app === null || app === undefined) log.info?.("[robot] no app running on the robot (mic is not in use)");
        else log.warn?.(`[robot] an app is running on the robot, the game does not touch it: ${JSON.stringify(app)}`);
      } catch (err) {
        log.warn?.(`[robot] could not check current app: ${err.message}`);
      }
      try {
        const motors = await robot.motorsStatus();
        if (motors?.mode !== "enabled") {
          await robot.setMotors("enabled");
          log.info?.(`[robot] motors were "${motors?.mode}", now enabled`);
        }
        if (wake) robot.wakeUp().catch((err) => log.warn?.(`[robot] wake_up failed: ${err.message}`));
        await robot.setWobbling(true);
      } catch (err) {
        log.warn?.(`[robot] startup sequence incomplete: ${err.message}`);
        bridge.markDown(err);
      }
    },

    // Shutdown (SIGINT/SIGTERM): silence, stop moves, then go to sleep and wait for it.
    async shutdown() {
      if (forcedMock || !live) return;
      try {
        await bridge.stop();
        await robot.setWobbling(false);
        await robot.gotoSleep();
        for (let i = 0; i < 20; i++) {
          await sleep(400);
          if ((await robot.runningMoves()).length === 0) break;
        }
        log.info?.("[robot] asleep");
      } catch (err) {
        log.warn?.(`[robot] could not put the robot to sleep: ${err.message}`);
      }
    },

    // Ensures the sound is on the robot (upload if needed) and plays it.
    // Optimistic: try to play, upload only on 404 (one round trip when cached).
    async playOnRobot({ name, bytes }) {
      try {
        if (!listed) {
          // First time this session: trust the robot's own list, not our memory.
          (await robot.listSounds()).forEach((f) => onRobot.add(f));
          listed = true;
        }
        if (!onRobot.has(name)) {
          await robot.uploadSound(name, bytes);
          onRobot.add(name);
        }
        try {
          await robot.playSound(name);
        } catch (err) {
          if (err.status !== 404) throw err;
          // The robot lost it (reboot): upload again.
          await robot.uploadSound(name, bytes);
          await robot.playSound(name);
        }
        return true;
      } catch (err) {
        bridge.markDown(err);
        return false;
      }
    },

    async say(text) {
      const clip = await tts.prepare(text);
      let robotState = "mock";
      if (live) {
        // A new line replaces the one being said.
        if (await bridge.playOnRobot(clip)) robotState = "live";
      }
      return { durationMs: clip.durationMs, audioUrl: `/tts/${clip.name}`, robot: robotState };
    },

    // Fire and forget: the daemon takes ~1.2 s to accept a move.
    emote(move) {
      if (!live) return { ok: true, robot: "mock" };
      (async () => {
        try {
          // A running move would silently drop the new one: replace it.
          for (const m of await robot.runningMoves()) await robot.stopMove(m.uuid).catch(() => {});
          await robot.playEmotion(move);
        } catch (err) {
          // A missed gesture is not a lost robot: speech decides that.
          log.warn?.(`[robot] emote ${move} failed: ${err.message}`);
        }
      })();
      return { ok: true, robot: "live" };
    },

    async stop() {
      if (!live) return { ok: true };
      await Promise.allSettled([
        robot.stopSound(),
        robot.runningMoves().then((moves) => Promise.all(moves.map((m) => robot.stopMove(m.uuid)))),
      ]);
      return { ok: true };
    },

    // Synthesises the texts (and sends them to the robot if live, without playing).
    async prewarm(texts) {
      let count = 0;
      const queue = [...new Set(texts.map((t) => t.trim()).filter(Boolean))];
      let known = new Set();
      if (live) {
        try {
          known = new Set(await robot.listSounds());
          known.forEach((f) => onRobot.add(f));
          listed = true;
        } catch (err) {
          bridge.markDown(err);
        }
      }
      async function worker() {
        while (queue.length) {
          const text = queue.shift();
          try {
            const clip = await tts.prepare(text);
            if (live && !known.has(clip.name)) {
              await robot.uploadSound(clip.name, clip.bytes);
              known.add(clip.name);
              onRobot.add(clip.name);
            } else if (live) onRobot.add(clip.name);
            count++;
          } catch (err) {
            if (err.name === "RobotError") bridge.markDown(err);
            else log.warn?.(`[tts] prewarm failed for "${text.slice(0, 40)}": ${err.message}`);
          }
        }
      }
      // One at a time: the robot must stay responsive to the game while it uploads.
      await worker();
      return { ok: true, count };
    },
  };
  return bridge;
}
