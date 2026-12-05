// A fake of the Reachy Mini app's /rpc for the page's tests: a WebSocket class that answers JSON-RPC
// calls with `handlers` and can push notifications. No network, no port.

export function fakeApp({ handlers = {}, reachable = true } = {}) {
  const app = { sockets: [], calls: [], reachable };
  const defaults = {
    "game.config": () => ({ app: "zinzibus", version: "0.1.0", languages: ["fr", "en", "es", "de", "pt"], language: "fr", persona: "profile" }),
    "conversation.status": () => ({ backend_connected: true }),
    "conversation.mic": (p) => ({ muted: Boolean(p.muted) }),
    "conversation.say": () => ({ ok: true }),
    "conversation.interrupt": () => ({ ok: true }),
    "game.persona": () => ({ app: "zinzibus", persona: "custom", message: "Instructions updated." }),
    "language.set": (p) => ({ language: p.language, message: "Saved. Reconnecting the conversation to apply it." }),
    "game.emote": (p) => ({ ok: true, move: p.move }),
    "game.look": (p) => ({ ok: true, where: p.where }),
    "game.stop": () => ({ ok: true }),
    "game.voice": (p) => ({
      voice: { enabled: p.enabled, max_open_seconds: p.enabled ? p.max_open_seconds ?? 30 : 30 },
      tools: p.enabled ? ["game_choose", "game_pour", "game_shake"] : [],
      live: true,
      message: "Tools updated.",
    }),
    "game.action_result": () => ({ received: true, in_time: true }),
  };
  const answer = { ...defaults, ...handlers };

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      app.sockets.push(this);
      setTimeout(() => {
        if (!app.reachable) return this.close();
        this.readyState = 1;
        this.onopen?.();
      }, 1);
    }
    send(raw) {
      const msg = JSON.parse(raw);
      app.calls.push([msg.method, msg.params]);
      setTimeout(() => {
        let reply;
        try {
          if (!answer[msg.method]) throw Object.assign(new Error("Method not found"), { code: -32601 });
          reply = { jsonrpc: "2.0", id: msg.id, result: answer[msg.method](msg.params ?? {}) };
        } catch (err) {
          reply = { jsonrpc: "2.0", id: msg.id, error: { code: err.code ?? -32000, message: err.message, data: { reason: err.reason } } };
        }
        if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(reply) });
      }, 1);
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.onclose?.();
    }
  }

  app.WebSocket = FakeWebSocket;
  app.notify = (method, params) => {
    for (const socket of app.sockets) if (socket.readyState === 1) socket.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", method, params }) });
  };
  app.methods = () => app.calls.map(([method]) => method);
  return app;
}
