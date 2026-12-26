(() => {
  const ORIGINAL_FETCH = window.fetch.bind(window);
  let worker = null;
  let reqCounter = 0;
  const pending = new Map();
  const responseCache = new Map();

  const state = {
    status: "idle", // idle | loading | ready | generating | error
    progress: 0,
    backend: "WebGPU / WASM",
    detail: "Preparing download...",
    streamText: "",
    expanded: false,
    gatePhase: "open" // open | waving | closed
  };

  let container = null;
  let gateEl = null;
  let waveTimer = null;
  let glitterRaf = null;
  let glitterWaveStart = 0;

  function startGlitterCanvas(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const onResize = () => resize();
    window.addEventListener("resize", onResize);

    // Build layered crystalline sparkles (pure white, ice cyan, sky blue).
    const palette = [
      "255,255,255",
      "224,242,254",
      "186,230,253",
      "125,211,252",
      "56,189,248"
    ];
    const count = Math.min(180, Math.max(95, Math.floor((window.innerWidth * window.innerHeight) / 7500)));
    const particles = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.22,
      vy: -0.14 - Math.random() * 0.34,
      r: 0.7 + Math.random() * 2.1,
      twinkleSpeed: 0.015 + Math.random() * 0.035,
      phase: Math.random() * Math.PI * 2,
      color: palette[Math.floor(Math.random() * palette.length)],
      cross: Math.random() < 0.24
    }));

    let t = 0;
    const draw = () => {
      if (!gateEl || !document.body.contains(canvas)) {
        window.removeEventListener("resize", onResize);
        return;
      }
      t += 0.016;
      ctx.clearRect(0, 0, w, h);

      // Subtle dynamic silk-blue diagonal light bands (no vector blobs, no pink).
      const waving = state.gatePhase === "waving";
      const waveElapsed = waving ? (performance.now() - glitterWaveStart) / 1000 : 0;

      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.beginPath();
        const baseY = waving
          ? h * (1.15 - Math.min(1.45, waveElapsed * 0.92)) + i * 70
          : h * (0.28 + i * 0.26) + Math.sin(t * (0.55 + i * 0.14) + i) * 32;
        const amp = waving ? 58 + i * 18 : 26 + i * 10;
        const freq = 0.0032 + i * 0.0008;
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 28) {
          const y = baseY + Math.sin(x * freq + t * (1.1 + i * 0.35) + i * 1.7) * amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - amp, w, baseY + 180);
        if (waving) {
          grad.addColorStop(0, `rgba(186, 230, 253, ${0.34 - i * 0.07})`);
          grad.addColorStop(0.5, `rgba(14, 165, 233, ${0.32 - i * 0.06})`);
          grad.addColorStop(1, "rgba(37, 99, 235, 0.08)");
        } else {
          grad.addColorStop(0, `rgba(56, 189, 248, ${0.11 - i * 0.025})`);
          grad.addColorStop(0.5, `rgba(37, 99, 235, ${0.09 - i * 0.02})`);
          grad.addColorStop(1, "rgba(29, 78, 216, 0.02)");
        }
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // Dynamic twinkling glitter particles.
      for (const p of particles) {
        p.phase += waving ? p.twinkleSpeed * 2.4 : p.twinkleSpeed;
        const speedBoost = waving ? 3.8 : 1;
        const wavePull = waving ? Math.sin(p.x * 0.01 + t * 5) * 2.2 : 0;
        p.x += p.vx * speedBoost;
        p.y += p.vy * speedBoost + wavePull * 0.35;

        if (p.y < -10) {
          p.y = h + 10;
          p.x = Math.random() * w;
        }
        if (p.x < -10) p.x = w + 10;
        if (p.x > w + 10) p.x = -10;

        const alpha = (0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(p.phase), 2)) * (waving ? 1 : 0.9);
        const radius = p.r * (0.75 + 0.55 * Math.sin(p.phase));

        ctx.save();
        ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
        ctx.shadowColor = `rgba(${p.color}, ${(alpha * 0.85).toFixed(3)})`;
        ctx.shadowBlur = p.cross ? 14 : 7;

        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();

        // Crisp 4-point star glint on select particles
        if (p.cross && alpha > 0.55) {
          const spike = radius * 3.4;
          ctx.strokeStyle = `rgba(${p.color}, ${(alpha * 0.9).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(p.x - spike, p.y);
          ctx.lineTo(p.x + spike, p.y);
          ctx.moveTo(p.x, p.y - spike);
          ctx.lineTo(p.x, p.y + spike);
          ctx.stroke();
        }
        ctx.restore();
      }

      glitterRaf = requestAnimationFrame(draw);
    };

    glitterRaf = requestAnimationFrame(draw);
  }

  function triggerWaveUnlock() {
    if (state.gatePhase !== "open") return;
    state.gatePhase = "waving";
    glitterWaveStart = performance.now();
    updateGateContent();
    renderWidget();

    clearTimeout(waveTimer);
    waveTimer = setTimeout(() => {
      if (gateEl) {
        gateEl.classList.add("sp-gate-exit");
      }
      setTimeout(() => {
        state.gatePhase = "closed";
        if (glitterRaf) cancelAnimationFrame(glitterRaf);
        if (gateEl) {
          gateEl.remove();
          gateEl = null;
        }
        renderWidget();
      }, 600);
    }, 1550);
  }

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

        if (state.status === "ready" && state.gatePhase === "open") {
          triggerWaveUnlock();
        } else {
          updateGateContent();
          renderWidget();
        }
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
      updateGateContent();
      renderWidget();
      for (const [, entry] of pending) {
        entry.reject(new Error(state.detail));
      }
      pending.clear();
    });
    return worker;
  }

  function startModelDownload() {
    state.status = "loading";
    state.progress = Math.max(4, state.progress || 0);
    state.detail = "Connecting to WebGPU / WebAssembly...";
    updateGateContent();
    renderWidget();
    getWorker().postMessage({ type: "prepare" });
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

  function statusColor() {
    switch (state.status) {
      case "ready": return "#34D399";
      case "loading":
      case "generating": return "#38BDF8";
      case "error": return "#F87171";
      default: return "#60A5FA";
    }
  }

  function statusLabel() {
    switch (state.status) {
      case "ready": return "Qwen AI Ready";
      case "loading": return `Loading${state.progress ? ` ${state.progress}%` : "..."}`;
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

  function ensureGateMounted() {
    if (!document.body || state.gatePhase === "closed") return;
    if (gateEl) return;

    gateEl = document.createElement("div");
    gateEl.id = "qwen-launch-gate";
    gateEl.innerHTML = `
      <canvas id="sp-glitter-canvas" aria-hidden="true"></canvas>
      <div id="sp-gate-card-host" class="sp-gate-card"></div>
    `;
    document.body.appendChild(gateEl);
    startGlitterCanvas(gateEl.querySelector("#sp-glitter-canvas"));
    updateGateContent();
  }

  function updateGateContent() {
    if (!gateEl || state.gatePhase === "closed") return;
    const host = gateEl.querySelector("#sp-gate-card-host");
    if (!host) return;

    const isWaving = state.gatePhase === "waving";
    const isLoading = state.status === "loading";
    const isError = state.status === "error";
    const pct = Math.max(0, Math.min(100, isWaving ? 100 : state.progress || 0));

    gateEl.classList.toggle("sp-gate-waving", isWaving);

    host.innerHTML = `
      <div class="sp-gate-logo">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/>
          <path d="M22 10v6"/>
          <path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>
        </svg>
      </div>
      <h1 class="sp-gate-title">${isWaving ? "Ready." : "StudyPlan AI"}</h1>
      <p class="sp-gate-subtitle">
        ${isWaving
          ? "Opening your workspace..."
          : "Download Qwen 2.5 to start your local study workspace."}
      </p>

      <div class="sp-gate-meta">
        <div>
          <span>Model</span>
          <strong>Qwen 2.5 · 0.5B</strong>
        </div>
        <div>
          <span>Runtime</span>
          <strong>${escapeHtml(state.backend)}</strong>
        </div>
        <div>
          <span>Access</span>
          <strong class="sp-gate-free">Local · Free</strong>
        </div>
      </div>

      ${isLoading || isWaving ? `
        <div class="sp-gate-progress-wrap">
          <div class="sp-gate-progress-row">
            <span>${escapeHtml(isWaving ? "Entering workspace" : state.detail)}</span>
            <strong>${isWaving ? "100%" : `${pct}%`}</strong>
          </div>
          <div class="sp-gate-progress-track">
            <div class="sp-gate-progress-fill" style="width:${Math.max(4, pct)}%;"></div>
          </div>
        </div>
      ` : `
        ${isError ? `<div class="sp-gate-error">${escapeHtml(state.detail)}</div>` : ""}
        <button id="qwen-gate-download-btn" class="sp-gate-btn">
          <span class="sp-gate-btn-shimmer" aria-hidden="true"></span>
          <span>${isError ? "Try Again" : "Download & Open"}</span>
        </button>
      `}
    `;

    host.querySelector("#qwen-gate-download-btn")?.addEventListener("click", startModelDownload);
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
        "z-index:9990",
        "font-family:'Bricolage Grotesque','DM Sans',system-ui,sans-serif",
        "font-size:12px"
      ].join(";");
      document.body.appendChild(container);
    }

    if (state.gatePhase !== "closed") {
      container.style.display = "none";
      return;
    }
    container.style.display = "block";

    const dot = statusColor();
    const showBar = state.status === "loading" || state.status === "generating";
    const barWidth = state.status === "generating" ? 100 : Math.max(6, Math.min(100, state.progress || 10));

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:flex-start;gap:8px;">
        ${state.expanded ? `
          <div style="width:290px;background:#0b1f44;color:#F8FAFC;border:1px solid rgba(186,230,253,0.28);border-radius:14px;padding:12px 14px;box-shadow:0 12px 30px rgba(3,12,32,0.45);">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <strong style="font-size:12px;">Qwen 2.5 Engine</strong>
              <button id="qwen-close-btn" style="background:transparent;border:none;color:#bae6fd;cursor:pointer;font-size:14px;line-height:1;padding:2px 4px;">×</button>
            </div>
            <div style="font-size:11px;color:#bae6fd;margin-bottom:8px;line-height:1.45;">
              Runtime: <span style="color:#ffffff;">${escapeHtml(state.backend)}</span>
            </div>
            <div style="font-size:11px;color:#e0f2fe;margin-bottom:8px;line-height:1.35;">${escapeHtml(state.detail)}</div>
            ${state.streamText ? `
              <div style="max-height:84px;overflow:hidden;font-family:ui-monospace,SFMono-Regular,monospace;font-size:10px;line-height:1.35;color:#7dd3fc;background:#07142e;border:1px solid rgba(125,211,252,0.2);border-radius:8px;padding:6px 8px;margin-bottom:8px;white-space:pre-wrap;">${escapeHtml(state.streamText)}</div>
            ` : ""}
            ${showBar ? `
              <div style="width:100%;height:6px;background:rgba(255,255,255,0.14);border-radius:999px;overflow:hidden;margin-bottom:10px;">
                <div style="width:${barWidth}%;height:100%;background:${dot};border-radius:999px;transition:width 0.25s ease;"></div>
              </div>
            ` : ""}
            ${state.status === "idle" || state.status === "error" ? `
              <button id="qwen-preload-btn" style="width:100%;background:#0ea5e9;color:#fff;border:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700;cursor:pointer;">
                ${state.status === "error" ? "Try Again" : "Load Model"}
              </button>
            ` : ""}
          </div>
        ` : ""}
        <button id="qwen-pill-btn" style="display:inline-flex;align-items:center;gap:8px;background:#0b1f44;color:#fff;border:1px solid rgba(186,230,253,0.3);border-radius:999px;padding:7px 12px;font-size:11.5px;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(3,12,32,0.35);">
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
    container.querySelector("#qwen-preload-btn")?.addEventListener("click", startModelDownload);
  }

  window.addEventListener("DOMContentLoaded", () => {
    ensureGateMounted();
    renderWidget();
  });
})();
