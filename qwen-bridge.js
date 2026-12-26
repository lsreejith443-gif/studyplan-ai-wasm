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
  let waveTriggered = false;

  // Build reusable glowing sprite canvases once so every frame is pure GPU-friendly drawImage (no shadowBlur lag).
  function createGlowSprite(rgb, size, withCross) {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    const mid = size / 2;
    const grad = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    grad.addColorStop(0, `rgba(${rgb}, 1)`);
    grad.addColorStop(0.28, `rgba(${rgb}, 0.72)`);
    grad.addColorStop(0.6, `rgba(${rgb}, 0.16)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(mid, mid, mid, 0, Math.PI * 2);
    g.fill();

    if (withCross) {
      g.strokeStyle = `rgba(${rgb}, 0.92)`;
      g.lineWidth = Math.max(1, size * 0.045);
      g.beginPath();
      g.moveTo(mid * 0.12, mid);
      g.lineTo(size - mid * 0.12, mid);
      g.moveTo(mid, mid * 0.12);
      g.lineTo(mid, size - mid * 0.12);
      g.stroke();
    }
    return c;
  }

  // Smooth 60fps blue glitter & silk shimmer canvas.
  function startGlitterCanvas(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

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

    let resizePending = false;
    const onResize = () => {
      if (resizePending) return;
      resizePending = true;
      requestAnimationFrame(() => {
        resize();
        resizePending = false;
      });
    };
    window.addEventListener("resize", onResize, { passive: true });

    const palette = [
      "255,255,255",
      "224,242,254",
      "186,230,253",
      "125,211,252",
      "56,189,248"
    ];
    const sprites = palette.map((rgb) => ({
      dot: createGlowSprite(rgb, 24, false),
      star: createGlowSprite(rgb, 36, true)
    }));

    const count = Math.min(130, Math.max(70, Math.floor((window.innerWidth * window.innerHeight) / 10000)));
    const particles = Array.from({ length: count }, () => {
      const ci = Math.floor(Math.random() * palette.length);
      const cross = Math.random() < 0.24;
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.22,
        vy: -0.18 - Math.random() * 0.34,
        size: cross ? 16 + Math.random() * 14 : 7 + Math.random() * 9,
        twinkleSpeed: 1.1 + Math.random() * 2.1,
        phase: Math.random() * Math.PI * 2,
        sprite: cross ? sprites[ci].star : sprites[ci].dot
      };
    });

    // Delta-time driven animation so frame rate dips never cause jerky jumps.
    let lastTs = performance.now();
    let elapsed = 0;

    const draw = (ts) => {
      if (!gateEl || !document.body.contains(canvas)) {
        window.removeEventListener("resize", onResize);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      elapsed += dt;

      ctx.clearRect(0, 0, w, h);

      const waving = state.gatePhase === "waving";
      const waveT = waving ? Math.min(1, (ts - glitterWaveStart) / 1350) : 0;
      // Smooth easeOutCubic for the wave surge.
      const waveEase = 1 - Math.pow(1 - waveT, 3);

      // Flowing translucent ocean/cyan silk waves (coarser step = fast GPU raster).
      const step = Math.max(36, Math.round(w / 28));
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        const idleY = h * (0.36 + i * 0.23) + Math.sin(elapsed * (0.55 + i * 0.14) + i) * 28;
        const baseY = waving
          ? idleY - waveEase * (h * 1.15) + i * 42
          : idleY;
        const amp = waving ? 48 + i * 14 : 24 + i * 9;
        const freq = 0.003 + i * 0.0007;

        ctx.moveTo(0, h);
        for (let x = 0; x <= w + step; x += step) {
          const y = baseY + Math.sin(x * freq + elapsed * (1.2 + i * 0.35) + i * 1.7) * amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        ctx.fillStyle = waving
          ? `rgba(${i === 0 ? "186,230,253" : i === 1 ? "56,189,248" : "14,165,233"}, ${(0.28 - i * 0.05).toFixed(2)})`
          : `rgba(${i === 0 ? "56,189,248" : i === 1 ? "37,99,235" : "29,78,216"}, ${(0.11 - i * 0.022).toFixed(3)})`;
        ctx.fill();
      }

      // Fast sprite-based glitter particles (zero shadowBlur overhead).
      const speedMul = waving ? 1 + waveEase * 2.8 : 1;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.twinkleSpeed * (waving ? 1.9 : 1) * dt;
        p.x += p.vx * 60 * speedMul * dt;
        p.y += p.vy * 60 * speedMul * dt;

        if (p.y < -24) {
          p.y = h + 20;
          p.x = Math.random() * w;
        }
        if (p.x < -24) p.x = w + 20;
        if (p.x > w + 24) p.x = -20;

        const pulse = 0.5 + 0.5 * Math.sin(p.phase);
        const alpha = (0.3 + 0.7 * pulse * pulse) * (waving ? 1 : 0.9);
        const s = p.size * (0.8 + 0.32 * pulse);
        ctx.globalAlpha = alpha;
        ctx.drawImage(p.sprite, p.x - s * 0.5, p.y - s * 0.5, s, s);
      }
      ctx.globalAlpha = 1;

      glitterRaf = requestAnimationFrame(draw);
    };

    glitterRaf = requestAnimationFrame(draw);
  }

  function triggerWaveUnlock() {
    if (waveTriggered || state.gatePhase !== "open") return;
    waveTriggered = true;

    // Update existing stage DOM in place (avoids innerHTML reflow right before animation).
    if (gateEl) {
      const sub = gateEl.querySelector(".sp-stage-sub");
      const pct = gateEl.querySelector(".sp-stage-pct");
      const fill = gateEl.querySelector(".sp-stage-line-fill");
      const status = gateEl.querySelector(".sp-stage-status");
      if (sub) sub.textContent = "Ready. Opening workspace...";
      if (pct) pct.innerHTML = "100<small>%</small>";
      if (fill) fill.style.width = "100%";
      if (status) status.textContent = "Launching...";
    }

    // Let the worker finish releasing memory and settle for 2 frames before starting the wave.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        state.gatePhase = "waving";
        glitterWaveStart = performance.now();
        if (gateEl) gateEl.classList.add("sp-gate-waving");

        clearTimeout(waveTimer);
        waveTimer = setTimeout(() => {
          if (gateEl) gateEl.classList.add("sp-gate-exit");
          setTimeout(() => {
            state.gatePhase = "closed";
            if (glitterRaf) cancelAnimationFrame(glitterRaf);
            if (gateEl) {
              gateEl.remove();
              gateEl = null;
            }
          }, 560);
        }, 1250);
      });
    });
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
        updateGateProgressInPlace();
        return;
      }
      if (data.type === "result" && pending.has(data.id)) {
        const { resolve, cacheKey } = pending.get(data.id);
        pending.delete(data.id);
        if (cacheKey) responseCache.set(cacheKey, data.text);
        syncSidebarBadge("Qwen 2.5 · Ready");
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

  // Lightweight in-place text/width update during loading (no DOM teardown).
  function updateGateProgressInPlace() {
    if (!gateEl || state.gatePhase !== "open") return;
    if (state.status !== "loading") {
      updateGateContent();
      return;
    }
    const pctEl = gateEl.querySelector(".sp-stage-pct");
    const fillEl = gateEl.querySelector(".sp-stage-line-fill");
    const statusEl = gateEl.querySelector(".sp-stage-status");
    if (!pctEl || !fillEl || !statusEl) {
      updateGateContent();
      return;
    }
    const pct = Math.max(0, Math.min(100, state.progress || 0));
    pctEl.innerHTML = `${pct}<small>%</small>`;
    fillEl.style.width = `${Math.max(4, pct)}%`;
    statusEl.textContent = state.detail || "Downloading Qwen 2.5...";
  }

  function updateGateContent() {
    if (!gateEl || state.gatePhase === "closed") return;
    const stage = gateEl.querySelector("#sp-gate-stage");
    if (!stage) return;

    const isWaving = state.gatePhase === "waving";
    const isLoading = state.status === "loading";
    const isError = state.status === "error";
    const pct = Math.max(0, Math.min(100, isWaving ? 100 : state.progress || 0));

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
