# StudyPlan AI — WebGPU first

[Open StudyPlan AI](https://lsreejith443-gif.github.io/studyplan-ai-wasm/)

Tasks, notes and accounts use local browser storage. Qwen2.5-0.5B-Instruct runs on device via Transformers.js. No API key required.

The worker requests high-performance WebGPU first, including on localhost. Unsupported adapters or GPU initialization failures use WebAssembly. If generation fails on GPU the same request is retried once on CPU. Further requests stay on CPU until reload. Check Notes & AI for the selected backend.

The first run requires internet for runtime and model files. Q4 weights are about 786 MB. An optional models/qwen-int8.onnx on localhost is used only for CPU fallback. You can skip loading AI to use the planner. Generating a guide starts loading it on demand.

For local use run node serve.mjs or py serve.py and open http://127.0.0.1:41874. Use HTTPS for remote hosting.

## License
**Copyright (c) 2026 lsreejith443-gif. All rights reserved.**

This project is released under a **strict proprietary / all-rights-reserved license** — see [LICENSE](./LICENSE). Copying, redistributing, modifying, forking for redistribution, or commercial use is **prohibited** without explicit prior written permission.
