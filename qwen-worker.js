const MODEL_ID = "onnx-community/Qwen2.5-0.5B-Instruct";
const MODEL_REVISION = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
const LOCAL_ONNX_URL = new URL("./models/qwen-int8.onnx", self.location.href).href;

const IS_LOCAL_HOST =
  self.location.hostname === "localhost" ||
  self.location.hostname === "127.0.0.1" ||
  self.location.hostname === "[::1]";

let activeBackendLabel = "WebAssembly (CPU)";
let activeDtype = "q4";

// Only probe for the local 488 MB model on localhost so GitHub Pages never logs a 404.
const originalFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input?.url || "";
  if (IS_LOCAL_HOST && url.includes("/onnx/model_int8.onnx")) {
    try {
      const localCheck = await originalFetch(LOCAL_ONNX_URL, { method: "HEAD" });
      if (localCheck.ok) {
        self.postMessage({
          type: "progress",
          status: "loading",
          progress: 15,
          backend: activeBackendLabel,
          detail: "Loading local qwen-int8.onnx (488 MB) from device..."
        });
        return originalFetch(LOCAL_ONNX_URL, init);
      }
    } catch {
      // Fall back to Hugging Face CDN.
    }
  }
  return originalFetch(input, init);
};

let loadingPromise = null;
let generatorInstance = null;
let TextStreamerClass = null;

async function detectWebGPU() {
  try {
    if (!("gpu" in self.navigator) || !self.navigator.gpu) return false;
    const adapter = await self.navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function hasLocalOnnx() {
  if (!IS_LOCAL_HOST) return false;
  try {
    const res = await originalFetch(LOCAL_ONNX_URL, { method: "HEAD" });
    return res.ok;
  } catch {
    return false;
  }
}

async function loadTransformers() {
  return import(
    "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js"
  ).catch(() =>
    import("https://unpkg.com/@huggingface/transformers@3.7.2/dist/transformers.min.js")
  );
}

async function loadModel() {
  if (generatorInstance) return generatorInstance;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    self.postMessage({
      type: "progress",
      status: "loading",
      progress: 5,
      detail: "Detecting fastest AI backend (WebGPU / WebAssembly)..."
    });

    const [{ pipeline, env, TextStreamer }, gpuAvailable, localModelAvailable] = await Promise.all([
      loadTransformers(),
      detectWebGPU(),
      hasLocalOnnx()
    ]);

    TextStreamerClass = TextStreamer || null;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    env.backends.onnx.wasm.numThreads = 1;

    // Choose the fastest reliable backend for the user's device:
    // 1. On localhost with local qwen-int8.onnx -> instant local load (zero download).
    // 2. Otherwise, WebGPU (5-15x faster than CPU) if supported.
    // 3. Otherwise, fast quantized Q4 on WebAssembly CPU.
    let device = "wasm";
    let dtype = localModelAvailable ? "int8" : "q4";

    if (!localModelAvailable && gpuAvailable) {
      device = "webgpu";
      dtype = "q4";
      activeBackendLabel = "WebGPU (GPU Accelerated)";
    } else if (localModelAvailable) {
      device = "wasm";
      dtype = "int8";
      activeBackendLabel = "WebAssembly (Local Disk)";
    } else {
      device = "wasm";
      dtype = "q4";
      activeBackendLabel = "WebAssembly (Fast Q4)";
    }
    activeDtype = dtype;

    const makeProgressCallback = () => (info) => {
      if (!info) return;
      const pct = typeof info.progress === "number" ? Math.round(info.progress) : null;
      const fileName = info.file ? info.file.split("/").pop() : "";
      let detail = `Loading via ${activeBackendLabel}...`;
      if (fileName.includes("model_")) {
        detail = pct !== null
          ? `Loading ${fileName} (${pct}%)...`
          : `Loading ${fileName}...`;
      } else if (fileName) {
        detail = pct !== null
          ? `Loading ${fileName} (${pct}%)...`
          : `Loading ${fileName}...`;
      } else if (info.status === "ready") {
        detail = `Ready — ${activeBackendLabel}`;
      }
      self.postMessage({
        type: "progress",
        status: info.status === "ready" ? "ready" : "loading",
        progress: pct,
        backend: activeBackendLabel,
        detail
      });
    };

    let generator;
    try {
      generator = await pipeline("text-generation", MODEL_ID, {
        device,
        dtype,
        revision: MODEL_REVISION,
        progress_callback: makeProgressCallback()
      });
    } catch (firstErr) {
      // Automatic fallback from WebGPU -> WASM if GPU driver fails.
      if (device === "webgpu") {
        activeBackendLabel = "WebAssembly (Fast Q4 Fallback)";
        activeDtype = "q4";
        self.postMessage({
          type: "progress",
          status: "loading",
          progress: 10,
          backend: activeBackendLabel,
          detail: "WebGPU unavailable on this device — switching to fast WebAssembly Q4..."
        });
        generator = await pipeline("text-generation", MODEL_ID, {
          device: "wasm",
          dtype: "q4",
          revision: MODEL_REVISION,
          progress_callback: makeProgressCallback()
        });
      } else {
        throw firstErr;
      }
    }

    generatorInstance = generator;
    self.postMessage({
      type: "progress",
      status: "ready",
      progress: 100,
      backend: activeBackendLabel,
      detail: `Ready — ${activeBackendLabel} (${activeDtype.toUpperCase()})`
    });
    return generator;
  })().catch((err) => {
    loadingPromise = null;
    self.postMessage({
      type: "progress",
      status: "error",
      progress: 0,
      detail: err?.message || "Failed to initialize local Qwen model."
    });
    throw err;
  });

  return loadingPromise;
}

function cleanOutput(text) {
  return String(text || "")
    .replace(/<\|[^|]*\|>/g, "")
    .replace(/^#+\s*/gm, "")
    .trim();
}

self.addEventListener("message", async ({ data }) => {
  if (!data) return;

  if (data.type === "prepare") {
    try {
      await loadModel();
    } catch {
      // Reported via progress message.
    }
    return;
  }

  if (data.type === "generate") {
    const { id, topic, rawPrompt } = data;
    try {
      const generator = await loadModel();
      const shortTopic = (topic || "topic").slice(0, 36);
      const startedAt = performance.now();

      self.postMessage({
        type: "progress",
        status: "generating",
        progress: 100,
        backend: activeBackendLabel,
        detail: `Generating "${shortTopic}"...`,
        streamText: ""
      });

      const userPrompt = topic
        ? `Write a concise study guide on "${topic}". Include: Title line, brief Overview (2 sentences), 4 Key Concepts (1 line each), and 3 Practice Questions (no answers). Plain text, no # headers.`
        : String(rawPrompt || "Write a short study guide.");

      const messages = [
        {
          role: "system",
          content:
            "You are StudyPlan AI. Write concise, accurate plain-text study guides without markdown # headers."
        },
        {
          role: "user",
          content: userPrompt
        }
      ];

      let streamed = "";
      const streamer = TextStreamerClass
        ? new TextStreamerClass(generator.tokenizer, {
            skip_prompt: true,
            skip_special_tokens: true,
            callback_function: (chunk) => {
              streamed += chunk;
              self.postMessage({
                type: "progress",
                status: "generating",
                progress: 100,
                backend: activeBackendLabel,
                detail: `Generating "${shortTopic}"...`,
                streamText: cleanOutput(streamed).slice(-260)
              });
            }
          })
        : undefined;

      const [result] = await generator(messages, {
        max_new_tokens: 220,
        do_sample: false,
        repetition_penalty: 1.06,
        ...(streamer ? { streamer } : {})
      });

      const generated = result?.generated_text;
      const lastMsg = Array.isArray(generated)
        ? generated[generated.length - 1]?.content
        : typeof generated === "string"
          ? generated
          : streamed;

      const text = cleanOutput(lastMsg);
      if (!text) {
        throw new Error("The local Qwen model returned an empty response.");
      }

      const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
      self.postMessage({
        type: "progress",
        status: "ready",
        progress: 100,
        backend: activeBackendLabel,
        detail: `Done in ${elapsedSec}s — ${activeBackendLabel}`,
        streamText: ""
      });
      self.postMessage({ type: "result", id, text });
    } catch (err) {
      self.postMessage({
        type: "progress",
        status: "error",
        progress: 0,
        detail: err?.message || "Generation failed.",
        streamText: ""
      });
      self.postMessage({
        type: "error",
        id,
        error: err?.message || "Local Qwen generation failed."
      });
    }
  }
});
