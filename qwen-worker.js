const MODEL_ID = "onnx-community/Qwen2.5-0.5B-Instruct";
const MODEL_REVISION = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
const LOCAL_ONNX_URL = new URL("./models/qwen-int8.onnx", self.location.href).href;

// Redirect the large INT8 ONNX model download to the local copy on disk when available.
const originalFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input?.url || "";
  if (url.includes("/onnx/model_int8.onnx")) {
    try {
      const localCheck = await originalFetch(LOCAL_ONNX_URL, { method: "HEAD" });
      if (localCheck.ok) {
        self.postMessage({
          type: "progress",
          status: "loading",
          progress: 15,
          detail: "Loading local qwen-int8.onnx (488 MB) from device..."
        });
        return originalFetch(LOCAL_ONNX_URL, init);
      }
    } catch {
      // Fall back to remote Hugging Face CDN below.
    }
    self.postMessage({
      type: "progress",
      status: "loading",
      progress: 15,
      detail: "Local model not found — downloading Qwen2.5-0.5B from Hugging Face..."
    });
  }
  return originalFetch(input, init);
};

let loadingPromise = null;
let generatorInstance = null;

async function loadModel() {
  if (generatorInstance) return generatorInstance;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    self.postMessage({
      type: "progress",
      status: "loading",
      progress: 5,
      detail: "Initializing Transformers.js WebAssembly runtime..."
    });

    const transformers = await import(
      "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js"
    ).catch(() =>
      import("https://unpkg.com/@huggingface/transformers@3.7.2/dist/transformers.min.js")
    );

    const { pipeline, env } = transformers;
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;

    const generator = await pipeline("text-generation", MODEL_ID, {
      device: "wasm",
      dtype: "int8",
      revision: MODEL_REVISION,
      progress_callback: (info) => {
        if (!info) return;
        const pct = typeof info.progress === "number" ? Math.round(info.progress) : null;
        const fileName = info.file ? info.file.split("/").pop() : "";
        let detail = "Loading model assets...";
        if (fileName.includes("model_int8")) {
          detail = pct !== null
            ? `Loading local qwen-int8.onnx (${pct}%)...`
            : "Loading local qwen-int8.onnx...";
        } else if (fileName) {
          detail = pct !== null
            ? `Loading ${fileName} (${pct}%)...`
            : `Loading ${fileName}...`;
        } else if (info.status === "ready") {
          detail = "Model ready on device (WebAssembly).";
        }
        self.postMessage({
          type: "progress",
          status: info.status === "ready" ? "ready" : "loading",
          progress: pct,
          detail
        });
      }
    });

    generatorInstance = generator;
    self.postMessage({
      type: "progress",
      status: "ready",
      progress: 100,
      detail: "Qwen2.5-0.5B ready locally (WebAssembly)"
    });
    return generator;
  })().catch((err) => {
    loadingPromise = null;
    self.postMessage({
      type: "progress",
      status: "error",
      progress: 0,
      detail: err?.message || "Failed to initialize Qwen WebAssembly model."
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
      // Error already sent via progress message.
    }
    return;
  }

  if (data.type === "generate") {
    const { id, topic, rawPrompt } = data;
    try {
      const generator = await loadModel();
      self.postMessage({
        type: "progress",
        status: "generating",
        progress: 100,
        detail: `Generating study guide for "${(topic || "topic").slice(0, 32)}"...`
      });

      const userPrompt = topic
        ? `Write a concise, accurate study guide on "${topic}" for a student. Include: a title line, a short Overview, 4-5 Key Concepts (one line each), and 3 Practice Questions (no answers). Plain text only, no # headers.`
        : String(rawPrompt || "Write a short study guide.");

      const messages = [
        {
          role: "system",
          content:
            "You are StudyPlan AI, a helpful local study assistant. Write clear, accurate, concise plain-text study guides without markdown # headers."
        },
        {
          role: "user",
          content: userPrompt
        }
      ];

      const [result] = await generator(messages, {
        max_new_tokens: 320,
        do_sample: false,
        repetition_penalty: 1.08
      });

      const generated = result?.generated_text;
      const lastMsg = Array.isArray(generated)
        ? generated[generated.length - 1]?.content
        : typeof generated === "string"
          ? generated
          : "";

      const text = cleanOutput(lastMsg);
      if (!text) {
        throw new Error("The local Qwen model returned an empty response.");
      }

      self.postMessage({
        type: "progress",
        status: "ready",
        progress: 100,
        detail: "Qwen2.5-0.5B ready locally (WebAssembly)"
      });
      self.postMessage({ type: "result", id, text });
    } catch (err) {
      self.postMessage({
        type: "progress",
        status: "error",
        progress: 0,
        detail: err?.message || "Generation failed."
      });
      self.postMessage({
        type: "error",
        id,
        error: err?.message || "Local Qwen WebAssembly generation failed."
      });
    }
  }
});
