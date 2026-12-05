import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeEvent, composeGesture, composeLook, createRpc } from "../web/docteur-core.js";

// What the game tells him, in French (content/fr/docteur.json).
const fr = JSON.parse(readFileSync(new URL("../content/fr/docteur.json", import.meta.url), "utf8"));

test("composeEvent: info lines are announced, flavour lines are ideas", () => {
  assert.equal(
    composeEvent({ text: "Assistant numéro trois, à toi !", category: "turn" }, fr),
    "[LABO] C'est au tour d'un autre assistant de jouer. À annoncer : Assistant numéro trois, à toi !",
  );
  assert.match(composeEvent({ text: "Bravo !", category: "good_pour" }, fr), /bonne potion\. Idée : Bravo !$/);
  assert.match(
    composeEvent({ text: "Il me faut la bleue !", category: "intro", detail: "Potions à verser, dans cet ordre : la potion bleue" }, fr),
    /^\[LABO\] Nouvelle recette à dicter\. Potions à verser, dans cet ordre : la potion bleue\. À annoncer : Il me faut la bleue !$/,
  );
  // An unknown line is announced as is: nothing is lost.
  assert.equal(composeEvent({ text: "Autre chose." }, fr), "[LABO] À annoncer : Autre chose.");
});

test("composeEvent: the Piège doubt names both colours and asks him to have the child choose", () => {
  const event = composeEvent({
    text: "Je ne sais plus. C'est la potion verte ou la potion rouge ? Choisis pour moi.",
    category: "piege_doubt",
    detail: "Les deux potions : la potion verte et la potion rouge",
  }, fr);
  assert.match(event, /demande à l'assistant de choisir pour toi/);
  assert.match(event, /Les deux potions : la potion verte et la potion rouge\. À annoncer : Je ne sais plus\./);
  assert.match(composeEvent({ text: "Je le savais.", category: "piege_relief" }, fr), /Idée : Je le savais\.$/);
});

test("composeGesture: strong moments only, with the app's own tools", () => {
  assert.match(composeGesture({ move: "scared1", category: "forbidden_hit" }, fr), /Ne dis rien.*play_emotion.*« scared »/);
  assert.match(composeGesture({ move: "dance1", category: "reaction" }, fr), /appelle l'outil dance\.$/);
  assert.match(composeGesture({ move: "sleep1", category: "reaction" }, fr), /« sleepy »/);
  assert.equal(composeGesture({ move: "yes1", category: "good_pour" }, fr), null); // frequent line: no gesture
  assert.equal(composeGesture({ move: "toc-toc-toc", category: "reaction" }, fr), null); // no fitting tool
  assert.equal(composeGesture({ category: "reaction" }, fr), null);
});

test("composeLook: towards the screen, away from it, back to the children", () => {
  assert.match(composeLook({ where: "screen" }, fr), /Ne dis rien.*move_head.*« left »/);
  assert.match(composeLook({ where: "away" }, fr), /« right »/);
  assert.match(composeLook({ where: "front" }, fr), /« front »/);
  assert.match(composeLook({ where: "screen", screenSide: "right" }, fr), /« right »/);
  assert.match(composeLook({ where: "away", screenSide: "right" }, fr), /« left »/);
  assert.equal(composeLook({ where: "up" }, fr), null);
});

test("createRpc: calls get their answer, notifications reach listeners, close stops coming back", async () => {
  const { fakeApp } = await import("./fake-app.js");
  const app = fakeApp();
  const rpc = createRpc({ url: "ws://robot/rpc", WebSocketImpl: app.WebSocket, retryMs: 5 });
  assert.deepEqual(await rpc.call("conversation.mic", { muted: true }), { muted: true });
  await assert.rejects(rpc.call("nothing.here"), /Method not found/);
  const heard = [];
  rpc.on("conversation.level", (p) => heard.push(p.rms));
  app.notify("conversation.level", { role: "assistant", rms: 0.5 });
  assert.deepEqual(heard, [0.5]);
  rpc.close();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(app.sockets.length, 1, "no reconnection once closed");

  // Nobody answers: the call fails, and a closed client does not try again.
  const nobody = fakeApp({ reachable: false });
  const lost = createRpc({ url: "ws://robot/rpc", WebSocketImpl: nobody.WebSocket, retryMs: 5 });
  await assert.rejects(lost.call("game.config"), /cannot reach/);
  lost.close();
  const tries = nobody.sockets.length;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(nobody.sockets.length, tries);
});
