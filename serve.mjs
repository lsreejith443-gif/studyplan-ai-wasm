import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const noBrowser = args.includes("--no-browser");
const portArg = args.find((a) => /^\d+$/.test(a));
const PORT = portArg ? Number(portArg) : 41874;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream"
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  if (urlPath === "/api/health") {
    const modelPath = path.join(__dirname, "models", "qwen-int8.onnx");
    const payload = JSON.stringify({
      ok: true,
      mode: "wasm-local",
      model: "Qwen2.5-0.5B-Instruct (int8)",
      localModelExists: fs.existsSync(modelPath)
    });
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload),
      "Cache-Control": "no-cache"
    });
    res.end(payload);
    return;
  }

  let filePath = path.join(__dirname, urlPath === "/" ? "index.html" : urlPath);
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(__dirname)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404).end("Not found");
    return;
  }

  const stat = fs.statSync(resolved);
  const ext = path.extname(resolved).toLowerCase();
  const headers = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": urlPath.startsWith("/models/") ? "public, max-age=86400" : "no-cache"
  };

  if (req.method === "HEAD") {
    res.writeHead(200, headers).end();
    return;
  }
  res.writeHead(200, headers);
  fs.createReadStream(resolved).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`StudyPlan AI (Local Qwen WASM) running at ${url}`);
  console.log("Press Ctrl+C to stop.");
  if (!noBrowser) {
    const cmd = process.platform === "win32" ? `start "" "${url}"` : `open "${url}"`;
    exec(cmd);
  }
});
