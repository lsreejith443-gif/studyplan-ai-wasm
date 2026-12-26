(() => {
  const ORIGINAL_FETCH = window.fetch.bind(window);
  let worker = null;
  let reqCounter = 0;
  const pending = new Map();
  const responseCache = new Map();

  const state = {
    status: "idle", // idle | loading | ready | generating | error
    progress: 0,
    backend: "Auto (WebGPU / WASM)",
    detail: "Ready to load Qwen2.5-0.5B locally in browser",
    streamText: "",
    expanded: false
  };

  function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL("./qwen-worker.js", window.location.href), { type: "module" });
    worker.addEventListener("message", ({ data }) => {
      if (!data) return;
      if (data.type === "progress") {
        state.status = data.status || state.status;
        if (typeof data.progress === "number") state.progress = data.progress;
        if (data.backend) state.backend = data.backend;
        if (data.detail) state.detail = data.detail;
        if (typeof data.streamText === "string") state.streamText = data.streamText;
        renderWidget();
        return;
      }
      if (data.type === "result" && pending.has(data.id)) {
        const { resolve, cacheKey } = pending.get(data.id);
        pending.delete(data.id);
        if (cacheKey) responseCache.set(cacheKey, data.text);
        resolve(data.text);
        return;
      }
      if (data.type === "error" && pending.has(data.id)) {
        const { reject } = pending.get(data.id);
        pending.delete(data.id);
        reject(new Error(data.error || "Local Qwen generation failed."));
      }
    });
    worker.addEventListener("error", (err) => {
      state.status = "error";
      state.detail = err.message || "Web Worker error.";
      renderWidget();
      for (const [, entry] of pending) {
        entry.reject(new Error(state.detail));
      }
      pending.clear();
    });
    return worker;
  }

  function extractTopicAndPrompt(bodyText) {
    let rawPrompt = "";
    try {
      const parsed = JSON.parse(bodyText || "{}");
      if (Array.isArray(parsed.messages)) {
        const lastUser = [...parsed.messages].reverse().find((m) => m.role === "user");
        rawPrompt = typeof lastUser?.content === "string" ? lastUser.content : "";
      }
    } catch {
      rawPrompt = String(bodyText || "");
    }

    let topic = "";
    const m = rawPrompt.match(/study guide on\s*"([^"]+)"/i);
    if (m && m[1]) {
      topic = m[1].trim().slice(0, 140);
    }
    return { topic, rawPrompt };
  }

  function generateWithLocalQwen(bodyText) {
    const { topic, rawPrompt } = extractTopicAndPrompt(bodyText);
    const cacheKey = (topic || rawPrompt).toLowerCase().trim();
    if (cacheKey && responseCache.has(cacheKey)) {
      state.status = "ready";
      state.detail = `Instant cached result for "${(topic || "topic").slice(0, 28)}"`;
      state.streamText = "";
      renderWidget();
      return Promise.resolve(responseCache.get(cacheKey));
    }

    const id = ++reqCounter;
    state.status = state.status === "ready" ? "generating" : "loading";
    state.expanded = true;
    state.streamText = "";
    state.detail =
      state.status === "generating"
        ? `Generating "${(topic || "topic").slice(0, 32)}"...`
        : "Starting fastest AI backend (WebGPU / WASM)...";
    renderWidget();

    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, cacheKey });
      getWorker().postMessage({ type: "generate", id, topic, rawPrompt });
    });
  }

  // Intercept /api/study-guide and /api/health before StudyPlan AI's bundle initializes.
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input?.url || "";
    if (url.includes("/api/health")) {
      return new Response(
        JSON.stringify({
          ok: true,
          mode: "webgpu-or-wasm-local",
          model: "Qwen2.5-0.5B-Instruct"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("/api/study-guide")) {
      try {
        const bodyText = typeof init?.body === "string" ? init.body : "";
        const text = await generateWithLocalQwen(bodyText);
        return new Response(
          JSON.stringify({ content: [{ type: "text", text }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ error: { message: err?.message || "Local Qwen AI error." } }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }
    return ORIGINAL_FETCH(input, init);
  };

  let container = null;

  function statusColor() {
    switch (state.status) {
      case "ready": return "#10B981";
      case "loading":
      case "generating": return "#F59E0B";
      case "error": return "#EF4444";
      default: return "#818CF8";
    }
  }

  function statusLabel() {
    switch (state.status) {
      case "ready": return "Qwen AI Ready";
      case "loading": return `Loading AI${state.progress ? ` ${state.progress}%` : "..."}`;
      case "generating": return "Generating...";
      case "error": return "AI Error";
      default: return "Local Qwen AI";
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function renderWidget() {
    if (!document.body) return;
    if (!container) {
      container = document.createElement("div");
      container.id = "qwen-wasm-widget";
      container.style.cssText = [
        "position:fixed",
        "left:16px",
        "bottom:16px",
        "z-index:9999",
        "font-family:Inter,system-ui,-apple-system,sans-serif",
        "font-size:12px"
      ].join(";");
      document.body.appendChild(container);
    }

    const dot = statusColor();
    const showBar = state.status === "loading" || state.status === "generating";
    const barWidth = state.status === "generating" ? 100 : Math.max(6, Math.min(100, state.progress || 10));

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;">
        ${state.expanded ? `
          <div style="width:295px;background:#12132B;color:#F8FAFC;border:1px solid #2D3059;border-radius:14px;padding:12px 14px;box-shadow:0 12px 30px rgba(18,19,43,0.35);">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <strong style="font-size:12px;letter-spacing:0.01em;">Local AI Engine</strong>
              <button id="qwen-close-btn" style="background:transparent;border:none;color:#9CA0C8;cursor:pointer;font-size:14px;line-height:1;padding:2px 4px;">×</button>
            </div>
            <div style="font-size:11px;color:#9CA0C8;margin-bottom:8px;line-height:1.45;">
              Model: <span style="color:#E2E8F0;">Qwen2.5-0.5B-Instruct</span><br/>
              Engine: <span style="color:#E2E8F0;">${escapeHtml(state.backend)}</span><br/>
              Cost: <span style="color:#10B981;font-weight:600;">$0 / No API key</span>
            </div>
            <div style="font-size:11px;color:#CBD5E1;margin-bottom:8px;line-height:1.35;">${escapeHtml(state.detail)}</div>
            ${state.streamText ? `
              <div style="max-height:84px;overflow:hidden;font-family:ui-monospace,SFMono-Regular,monospace;font-size:10px;line-height:1.35;color:#A5B4FC;background:#0B0C1E;border:1px solid #23264D;border-radius:8px;padding:6px 8px;margin-bottom:8px;white-space:pre-wrap;">${escapeHtml(state.streamText)}</div>
            ` : ""}
            ${showBar ? `
              <div style="width:100%;height:6px;background:#1E2146;border-radius:999px;overflow:hidden;margin-bottom:10px;">
                <div style="width:${barWidth}%;height:100%;background:${dot};border-radius:999px;transition:width 0.25s ease;"></div>
              </div>
            ` : ""}
            ${state.status === "idle" || state.status === "error" ? `
              <button id="qwen-preload-btn" style="width:100%;background:#4F46E5;color:#fff;border:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:600;cursor:pointer;">
                ${state.status === "error" ? "Retry Loading Model" : "Preload Qwen Model"}
              </button>
            ` : ""}
          </div>
        ` : ""}
        <button id="qwen-pill-btn" style="display:inline-flex;align-items:center;gap:8px;background:#12132B;color:#fff;border:1px solid #2D3059;border-radius:999px;padding:7px 12px;font-size:11.5px;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(18,19,43,0.28);">
          <span style="width:8px;height:8px;border-radius:999px;background:${dot};display:inline-block;"></span>
          <span>${escapeHtml(statusLabel())}</span>
        </button>
      </div>
    `;

    container.querySelector("#qwen-pill-btn")?.addEventListener("click", () => {
      state.expanded = !state.expanded;
      renderWidget();
    });
    container.querySelector("#qwen-close-btn")?.addEventListener("click", () => {
      state.expanded = false;
      renderWidget();
    });
    container.querySelector("#qwen-preload-btn")?.addEventListener("click", () => {
      state.status = "loading";
      state.progress = 5;
      state.detail = "Detecting fastest AI backend (WebGPU / WASM)...";
      renderWidget();
      getWorker().postMessage({ type: "prepare" });
    });
  }

  window.addEventListener("DOMContentLoaded", renderWidget);
})();
