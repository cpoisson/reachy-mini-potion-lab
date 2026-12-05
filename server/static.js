import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

// Resolves urlPath inside root; null when it would escape root.
export function resolveInside(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const full = normalize(join(root, decoded));
  const rootNorm = normalize(root);
  if (full !== rootNorm && !full.startsWith(rootNorm + sep)) return null;
  return full;
}

// Serves a file from root. Returns false when nothing matched (caller sends 404).
export async function serveFile(root, urlPath, req, res) {
  let file = resolveInside(root, urlPath);
  if (!file) return false;
  try {
    let st = await stat(file);
    if (st.isDirectory()) {
      file = join(file, "index.html");
      st = await stat(file);
    }
    res.writeHead(200, {
      "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": st.size,
      // Edits must show up on reload during development.
      "cache-control": "no-store",
    });
    if (req.method === "HEAD") return res.end(), true;
    createReadStream(file).pipe(res);
    return true;
  } catch {
    return false;
  }
}
