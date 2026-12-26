# StudyPlan AI — Local Qwen WebAssembly

A browser-based **StudyPlan AI** web application powered by **Qwen2.5-0.5B-Instruct (INT8)** running **100% locally in WebAssembly (WASM)** via Transformers.js — no API keys, no server inference, and no paid credits.

**Live Web App (GitHub Pages):** https://lsreejith443-gif.github.io/studyplan-ai-wasm/

## Features
- **Dashboard & Deadlines** — Track open tasks, completion progress, saved notes, and upcoming deadlines.
- **Tasks & Eisenhower Matrix** — Prioritize tasks across Urgent/Important quadrants with search, filter, and sort.
- **Notes & Local AI Study Guides** — Generate study guides directly in your browser using a Web Worker running `onnx-community/Qwen2.5-0.5B-Instruct` (`int8`, `device: "wasm"`).
- **Local-First Storage** — Accounts, tasks, and notes are stored in browser `localStorage`, with JSON backup export in Settings.
- **Status Pill** — Floating **Local Qwen WASM** widget in the bottom-left corner shows model load progress and lets you preload the model before generating.

## Run Locally (Windows)
1. Double-click `Start-StudyPlanAI-WASM.bat` (or run `node serve.mjs` or `py serve.py`).
2. Open **http://127.0.0.1:41874** in your browser.
3. Log in or create a local account, open **Notes & AI**, enter a topic, and click **Generate Study Guide**.

## Model Weights (`models/qwen-int8.onnx`)
GitHub does not allow standard git files over 100 MB, so the 488 MB `models/qwen-int8.onnx` file is excluded via `.gitignore`.

- **Using your local copy:** Place `qwen-int8.onnx` in `models/qwen-int8.onnx` so it loads instantly from disk.
- **Running on GitHub Pages / without a local copy:** The worker checks `./models/qwen-int8.onnx` first; if absent, it automatically downloads `onnx-community/Qwen2.5-0.5B-Instruct` (`model_int8.onnx`) from Hugging Face and caches it in your browser.

## License
**Copyright (c) 2026 lsreejith443-gif. All rights reserved.**

This project is released under a **strict proprietary / all-rights-reserved license** — see [LICENSE](./LICENSE). Copying, redistributing, modifying, forking for redistribution, or commercial use is **prohibited** without explicit prior written permission.
