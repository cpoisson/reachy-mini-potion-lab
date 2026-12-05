// Where the page's own files are served: "/" with the Node server, "/static/" inside the Reachy
// Mini app (the desktop app's panel only reaches /static/ and /rpc). Found from this module's URL.
export const BASE = typeof document !== 'undefined' && /^https?:/.test(import.meta.url)
  ? new URL('.', import.meta.url).pathname
  : '/';
