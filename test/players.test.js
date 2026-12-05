import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePlayers, resizePlayers, loadPlayers, savePlayers, MAX_PLAYERS } from "../web/players.js";

const memory = () => {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};

test("players: names are trimmed and cut, an empty name is kept as « no name »", () => {
  assert.deepEqual(normalizePlayers(["  Zoé  ", "", "Capitaine   Fracasse du Grand Large"]), ["Zoé", "", "Capitaine Fracasse d"]);
  assert.equal(normalizePlayers([]), null);
  assert.equal(normalizePlayers("x"), null);
  assert.equal(normalizePlayers(Array.from({ length: 20 }, () => "a")).length, MAX_PLAYERS);
});

test("players: changing the number keeps the names already typed", () => {
  assert.deepEqual(resizePlayers(["a", "b", "c"], 2), ["a", "b"]);
  assert.deepEqual(resizePlayers(["a"], 3), ["a", "", ""]);
  assert.equal(resizePlayers([], 0).length, 1);
  assert.equal(resizePlayers([], 99).length, MAX_PLAYERS);
});

test("players: saved in the browser store and read back; nothing saved means no list", () => {
  const store = memory();
  assert.equal(loadPlayers(store), null);
  assert.deepEqual(savePlayers(["Lune", ""], store), ["Lune", ""]);
  assert.deepEqual(loadPlayers(store), ["Lune", ""]);
  store.setItem("savant-fou:players", "not json");
  assert.equal(loadPlayers(store), null);
});
