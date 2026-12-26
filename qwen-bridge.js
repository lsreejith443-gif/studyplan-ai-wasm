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
    detail: "",
    gatePhase: "open" // open | waving | closed
  };

  let gateEl = null;
  let waveTimer = null;
  let glitterRaf = null;
  let glitterWaveStart = 0;

  // Dynamic 60fps blue glitter & silk shimmer canvas (no static blobs, no pink).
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

    const palette = [
      "255,255,255",
      "224,242,254",
      "186,230,253",
      "125,211,252",
      "56,189,248"
    ];
    const count = Math.min(200, Math.max(110, Math.floor((window.innerWidth * window.innerHeight) / 6800)));
    const particles = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.25,
      vy: -0.16 - Math.random() * 0.36,
      r: 0.7 + Math.random() * 2.2,
      twinkleSpeed: 0.016 + Math.random() * 0.036,
      phase: Math.random() * Math.PI * 2,
      color: palette[Math.floor(Math.random() * palette.length)],
      cross: Math.random() < 0.26
    }));

    let t = 0;
    const draw = () => {
      if (!gateEl || !document.body.contains(canvas)) {
        window.removeEventListener("resize", onResize);
        return;
      }
      t += 0.016;
      ctx.clearRect(0, 0, w, h);

      const waving = state.gatePhase === "waving";
      const waveElapsed = waving ? (performance.now() - glitterWaveStart) / 1000 : 0;

      // Flowing translucent ocean/cyan silk waves
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.beginPath();
        const baseY = waving
          ? h * (1.14 - Math.min(1.48, waveElapsed * 0.96)) + i * 68
          : h * (0.34 + i * 0.24) + Math.sin(t * (0.55 + i * 0.14) + i) * 34;
        const amp = waving ? 62 + i * 20 : 28 + i * 10;
        const freq = 0.003 + i * 0.00075;
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 26) {
          const y = baseY + Math.sin(x * freq + t * (1.15 + i * 0.35) + i * 1.7) * amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, baseY - amp, w, baseY + 190);
        if (waving) {
          grad.addColorStop(0, `rgba(186, 230, 253, ${0.36 - i * 0.07})`);
          grad.addColorStop(0.5, `rgba(14, 165, 233, ${0.34 - i * 0.06})`);
          grad.addColorStop(1, "rgba(37, 99, 235, 0.08)");
        } else {
          grad.addColorStop(0, `rgba(56, 189, 248, ${0.13 - i * 0.028})`);
          grad.addColorStop(0.5, `rgba(37, 99, 235, ${0.09 - i * 0.02})`);
          grad.addColorStop(1, "rgba(29, 78, 216, 0.02)");
        }
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // Twinkling crystalline glitter sparkles
      for (const p of particles) {
        p.phase += waving ? p.twinkleSpeed * 2.5 : p.twinkleSpeed;
        const speedBoost = waving ? 4 : 1;
        const wavePull = waving ? Math.sin(p.x * 0.01 + t * 5.2) * 2.4 : 0;
        p.x += p.vx * speedBoost;
        p.y += p.vy * speedBoost + wavePull * 0.35;

        if (p.y < -12) {
          p.y = h + 12;
          p.x = Math.random() * w;
        }
        if (p.x < -12) p.x = w + 12;
        if (p.x > w + 12) p.x = -12;

        const alpha = (0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(p.phase), 2)) * (waving ? 1 : 0.92);
        const radius = p.r * (0.75 + 0.55 * Math.sin(p.phase));

        ctx.save();
        ctx.fillStyle = `rgba(${p.color}, ${alpha.toFixed(3)})`;
        ctx.shadowColor = `rgba(${p.color}, ${(alpha * 0.85).toFixed(3)})`;
        ctx.shadowBlur = p.cross ? 16 : 8;

        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();

        if (p.cross && alpha > 0.52) {
          const spike = radius * 3.6;
          ctx.strokeStyle = `rgba(${p.color}, ${(alpha * 0.92).toFixed(3)})`;
          ctx.lineWidth = 0.9;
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
      }, 620);
    }, 1500);
  }

  function syncSidebarBadge(text) {
    const badgeSub = document.querySelector(".sp-sidebar-badge p:last-child");
    if (badgeSub && text) badgeSub.textContent = text;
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

        if (state.status === "ready") {
          syncSidebarBadge(`Qwen 2.5 · Ready (${state.backend.includes("GPU") ? "WebGPU" : "WASM"})`);
          if (state.gatePhase === "open") {
            triggerWaveUnlock();
            return;
          }
        } else if (state.status === "generating") {
          syncSidebarBadge("Qwen 2.5 · Generating...");
        } else if (state.status === "error") {
          syncSidebarBadge("Qwen 2.5 · Retry needed");
        }
        updateGateContent();
        return;
      }
      if (data.type === "result" && pending.has(data.id)) {
        const { resolve, cacheKey } = pending.get(data.id);
        pending.delete(data.id);
        if (cacheKey) responseCache.set(cacheKey, data.text);
        syncSidebarBadge(`Qwen 2.5 · Ready`);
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
    state.detail = "Initializing local model...";
    updateGateContent();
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
    if (m && m[1]) topic = m[1].trim().slice(0, 140);
    return { topic, rawPrompt };
  }

  function generateWithLocalQwen(bodyText) {
    const { topic, rawPrompt } = extractTopicAndPrompt(bodyText);
    const cacheKey = (topic || rawPrompt).toLowerCase().trim();
    if (cacheKey && responseCache.has(cacheKey)) {
      return Promise.resolve(responseCache.get(cacheKey));
    }
    const id = ++reqCounter;
    state.status = state.status === "ready" ? "generating" : "loading";
    syncSidebarBadge("Qwen 2.5 · Generating...");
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
        JSON.stringify({ ok: true, mode: "webgpu-or-wasm-local", model: "Qwen2.5-0.5B-Instruct" }),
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

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function ensureGateMounted() {
    if (!document.body || state.gatePhase === "closed" || gateEl) return;
    gateEl = document.createElement("div");
    gateEl.id = "qwen-launch-gate";
    gateEl.innerHTML = `
      <canvas id="sp-glitter-canvas" aria-hidden="true"></canvas>
      <div id="sp-gate-stage" class="sp-gate-stage"></div>
    `;
    document.body.appendChild(gateEl);
    startGlitterCanvas(gateEl.querySelector("#sp-glitter-canvas"));
    updateGateContent();
  }

  function updateGateContent() {
    if (!gateEl || state.gatePhase === "closed") return;
    const stage = gateEl.querySelector("#sp-gate-stage");
    if (!stage) return;

    const isWaving = state.gatePhase === "waving";
    const isLoading = state.status === "loading";
    const isError = state.status === "error";
    const pct = Math.max(0, Math.min(100, isWaving ? 100 : state.progress || 0));

    gateEl.classList.toggle("sp-gate-waving", isWaving);

    stage.innerHTML = `
      <h1 class="sp-stage-title">StudyPlan <span>AI</span></h1>
      <p class="sp-stage-sub">${isWaving ? "Ready. Opening workspace..." : "Focus sharper. Study locally."}</p>

      ${isLoading || isWaving ? `
        <div class="sp-stage-progress">
          <div class="sp-stage-pct">${isWaving ? "100" : pct}<small>%</small></div>
          <div class="sp-stage-line">
            <div class="sp-stage-line-fill" style="width:${Math.max(4, pct)}%;"></div>
          </div>
          <div class="sp-stage-status">${escapeHtml(isWaving ? "Launching..." : (state.detail || "Downloading Qwen 2.5..."))}</div>
        </div>
      ` : `
        ${isError ? `<div class="sp-stage-error">${escapeHtml(state.detail)}</div>` : ""}
        <button id="qwen-gate-download-btn" class="sp-stage-btn">
          <span class="sp-gate-btn-shimmer" aria-hidden="true"></span>
          <span>${isError ? "Try Again" : "Download Qwen & Start"}</span>
        </button>
      `}
    `;

    stage.querySelector("#qwen-gate-download-btn")?.addEventListener("click", startModelDownload);
  }

  window.addEventListener("DOMContentLoaded", ensureGateMounted);
})();
