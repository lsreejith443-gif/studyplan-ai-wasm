#!/usr/bin/env python3
"""
StudyPlan AI (Local Qwen WebAssembly) — Web App Server
Serves the latest StudyPlan AI frontend plus the local 488 MB
Qwen2.5-0.5B-Instruct INT8 ONNX model over localhost.
"""
import http.server
import json
import mimetypes
import os
import sys
import threading
import webbrowser

PORT = 41874
ROOT = os.path.dirname(os.path.abspath(__file__))

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".onnx")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        if self.path == "/api/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "mode": "wasm-local",
                    "model": "Qwen2.5-0.5B-Instruct (int8)",
                    "localModelExists": os.path.exists(
                        os.path.join(ROOT, "models", "qwen-int8.onnx")
                    ),
                },
            )
            return
        if self.path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def end_headers(self):
        # Allow caching of the large local model so reloads are instant.
        if self.path.startswith("/models/"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _send_json(self, status, payload):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        pass


def main():
    no_browser = "--no-browser" in sys.argv
    port = PORT
    for arg in sys.argv[1:]:
        if arg.isdigit():
            port = int(arg)

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}"
    print(f"StudyPlan AI (Local Qwen WASM) running at {url}")
    print("Press Ctrl+C to stop.")
    if not no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
