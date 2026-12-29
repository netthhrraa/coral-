(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const startBtn = document.getElementById("start-btn");
  const retryBtn = document.getElementById("retry-btn");
  const overlayStartBtn = document.getElementById("overlay-start-btn");
  const overlayNextBtn = document.getElementById("overlay-next-btn");
  const overlay = document.getElementById("overlay");
  const overlayTitle = overlay.querySelector("h2");
  const overlayBody = overlay.querySelector("p");
  const pointerReadoutEl = document.getElementById("pointer-readout");

  const tidePhaseEl = document.getElementById("tide-phase");
  const dcFlowEl = document.getElementById("dc-flow");
  const uninterruptedFlowEl = document.getElementById("uninterrupted-flow");
  const elapsedTimeEl = document.getElementById("elapsed-time");
  const reefChargeEl = document.getElementById("reef-charge");
  const scoreEl = document.getElementById("score");

  const W = canvas.width;
  const H = canvas.height;

  const LEVEL_CONFIGS = {
    1: {
      lanes: [190, 350],
      tidePeriod: 8.0,
      goalTime: 10.0,
      warningLeadTime: 1.5,
      chargeDrainRate: 10,
      chargeRecoverRate: 8,
      calcifyingBarriersActive: false,
      growRate: 0,
      dissolveRate: 0,
      calcificationLimit: 1.0,
      rotors: [
        { x: 300, y: 190, radius: 42, polarity: 1 },
        { x: 540, y: 350, radius: 42, polarity: 1 },
      ],
      barriers: [],
    },
    2: {
      lanes: [145, 270, 395],
      tidePeriod: 6.0,
      goalTime: 12.0,
      warningLeadTime: 1.5,
      chargeDrainRate: 12,
      chargeRecoverRate: 9,
      calcifyingBarriersActive: true,
      growRate: 0.20,
      dissolveRate: 0.28,
      calcificationLimit: 1.0,
      rotors: [
        { x: 250, y: 145, radius: 38, polarity: 1 },
        { x: 460, y: 270, radius: 40, polarity: -1 },
        { x: 250, y: 395, radius: 38, polarity: 1 },
      ],
      barriers: [
        { x: 645, y: 145, radius: 26, calcification: 0.25 },
        { x: 645, y: 270, radius: 26, calcification: 0.25 },
        { x: 645, y: 395, radius: 26, calcification: 0.25 },
      ],
    },
  };

  const state = {
    level: 1,
    running: false,
    time: 0,
    lastTs: 0,
    tidePeriod: 8.0, // seconds per half-cycle
    goalTime: 10.0,
    tideDir: 1, // 1 = flood (rightward), -1 = ebb (leftward)
    tideWarning: false,
    score: 0,
    reefCharge: 100,
    dcFlow: 0,
    uninterruptedFlowTime: 0,
    levelComplete: false,
    result: null, // "win" | "fail" | null
    hintDismissed: false,
    particles: [],
    rotors: [],
    barriers: [],
    core: { x: W - 105, y: H / 2, radius: 42, pulse: 0 },
  };

  function createCommutatorNode(x, y, radius, initialPolarity) {
    const resetValue = {
      x,
      y,
      polarity: initialPolarity,
      angle: 0,
      speed: 0,
      state: "idle",
    };
    return {
      x: resetValue.x,
      y: resetValue.y,
      radius,
      shape: { type: "circle", radius },
      polarity: resetValue.polarity,
      angle: resetValue.angle,
      speed: resetValue.speed,
      state: resetValue.state, // "idle" | "selected" | "completed"
      resetValue,
    };
  }

  function resetInteractiveObjects() {
    for (const rotor of state.rotors) {
      const rv = rotor.resetValue;
      rotor.x = rv.x;
      rotor.y = rv.y;
      rotor.polarity = rv.polarity;
      rotor.angle = rv.angle;
      rotor.speed = rv.speed;
      rotor.state = rv.state;
    }
  }

  function initEntities() {
    const cfg = LEVEL_CONFIGS[state.level];
    state.time = 0;
    state.tidePeriod = cfg.tidePeriod;
    state.goalTime = cfg.goalTime;
    state.tideDir = 1;
    state.tideWarning = false;
    state.score = 0;
    state.reefCharge = 100;
    state.dcFlow = 0;
    state.uninterruptedFlowTime = 0;
    state.levelComplete = false;
    state.result = null;
    state.hintDismissed = state.level > 1;
    state.particles = [];
    heldKeys.clear();

    state.rotors = cfg.rotors.map((r) =>
      createCommutatorNode(r.x, r.y, r.radius, r.polarity)
    );
    state.barriers = cfg.barriers.map((b) => ({ ...b }));
  }

  function spawnParticle() {
    const lanes = LEVEL_CONFIGS[state.level].lanes;
    const laneY = lanes[Math.floor(Math.random() * lanes.length)];
    const fromLeft = state.tideDir === 1;
    state.particles.push({
      x: fromLeft ? 20 : W - 20,
      y: laneY + (Math.random() - 0.5) * 24,
      vx: state.tideDir * (140 + Math.random() * 60),
      vy: (Math.random() - 0.5) * 18,
      radius: 3 + Math.random() * 2.5,
      rectified: false,
      life: 1,
    });
  }

  function showResultOverlay(isWin, reason) {
    overlayTitle.textContent = isWin
      ? `Level ${state.level} Complete`
      : "Simulation Failed";
    overlayTitle.style.color = isWin ? "#5effb3" : "#ff6b8b";
    overlayBody.textContent = reason;
    overlayStartBtn.textContent = "Retry";
    if (isWin && state.level === 1) {
      overlayNextBtn.classList.remove("hidden");
    } else {
      overlayNextBtn.classList.add("hidden");
    }
    overlay.classList.remove("hidden");
  }

  function startGame() {
    initEntities();
    state.running = true;
    overlay.classList.add("hidden");
    overlayNextBtn.classList.add("hidden");
    startBtn.textContent = "Restart";
    retryBtn.disabled = false;
  }

  function mapPointerToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    return {
      x: Math.max(0, Math.min(W, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(H, (clientY - rect.top) * scaleY)),
    };
  }

  const heldKeys = new Set();

  function swapBrushes(rotor) {
    if (!state.running || !rotor) return;
    rotor.polarity *= -1;
    rotor.state = rotor.polarity === state.tideDir ? "completed" : "selected";
    if (!state.hintDismissed) {
      state.hintDismissed = true;
    }
  }

  function toggleRotorAt(clientX, clientY) {
    if (!state.running) return;
    const { x: mx, y: my } = mapPointerToCanvas(clientX, clientY);

    for (const rotor of state.rotors) {
      const dx = mx - rotor.x;
      const dy = my - rotor.y;
      const hitRadius = rotor.shape.radius;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        swapBrushes(rotor);
        break;
      }
    }
  }

  window.addEventListener("keydown", (e) => {
    if (e.repeat || heldKeys.has(e.code)) return;
    heldKeys.add(e.code);

    if (e.code === "Digit1") {
      swapBrushes(state.rotors[0]);
    } else if (e.code === "Digit2") {
      swapBrushes(state.rotors[1]);
    } else if (e.code === "Digit3") {
      swapBrushes(state.rotors[2]);
    } else if (e.code === "KeyR" && !retryBtn.disabled) {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    heldKeys.delete(e.code);
  });

  window.addEventListener("blur", () => {
    heldKeys.clear();
  });

  canvas.addEventListener("pointermove", (e) => {
    const { x, y } = mapPointerToCanvas(e.clientX, e.clientY);
    pointerReadoutEl.textContent = `Canvas: ${Math.round(x)}, ${Math.round(y)} / ${W}×${H}`;
  });

  canvas.addEventListener("click", (e) => {
    toggleRotorAt(e.clientX, e.clientY);
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  overlayStartBtn.addEventListener("click", startGame);
  overlayNextBtn.addEventListener("click", () => {
    state.level = 2;
    startGame();
  });

  function update(dt) {
    if (!state.running || state.levelComplete) return;

    const cfg = LEVEL_CONFIGS[state.level];
    state.time += dt;
    const cyclePos = (state.time % (state.tidePeriod * 2)) / state.tidePeriod;
    state.tideDir = cyclePos < 1 ? 1 : -1;
    const phaseProgress = cyclePos % 1;
    const timeToFlip = (1 - phaseProgress) * state.tidePeriod;
    state.tideWarning = timeToFlip <= cfg.warningLeadTime;

    // Spawn current particles
    if (state.particles.length < 110 && Math.random() < 0.45) {
      spawnParticle();
    }

    // Update rotors
    let alignedCount = 0;
    for (const rotor of state.rotors) {
      const aligned = rotor.polarity === state.tideDir;
      if (aligned) {
        alignedCount += 1;
        rotor.state = "completed";
      } else if (rotor.state !== "selected") {
        rotor.state = "idle";
      }
      const targetSpeed = aligned ? 3.2 * state.tideDir : -1.1 * state.tideDir;
      rotor.speed += (targetSpeed - rotor.speed) * Math.min(1, dt * 6);
      rotor.angle += rotor.speed * dt;
    }

    const alignmentRatio = alignedCount / state.rotors.length;
    state.dcFlow = Math.round(alignmentRatio * 100);

    // Track uninterrupted forward current
    if (alignmentRatio === 1) {
      state.uninterruptedFlowTime += dt;
      if (state.uninterruptedFlowTime >= state.goalTime) {
        state.uninterruptedFlowTime = state.goalTime;
        state.levelComplete = true;
        state.result = "win";
        showResultOverlay(
          true,
          `Sustained ${state.goalTime.toFixed(1)}s of uninterrupted direct current! Score: ${state.score}.`
        );
      }
    } else {
      state.uninterruptedFlowTime = 0;
    }

    // Update calcifying barriers (limits sourced from LEVEL_CONFIGS)
    if (cfg.calcifyingBarriersActive) {
      state.barriers.forEach((barrier, idx) => {
        const laneRotor = state.rotors[idx];
        const laneAligned = laneRotor && laneRotor.polarity === state.tideDir;
        if (laneAligned) {
          barrier.calcification = Math.max(
            0.05,
            barrier.calcification - dt * cfg.dissolveRate
          );
        } else {
          barrier.calcification = Math.min(
            cfg.calcificationLimit,
            barrier.calcification + dt * cfg.growRate
          );
          if (barrier.calcification >= cfg.calcificationLimit && !state.levelComplete) {
            state.levelComplete = true;
            state.result = "fail";
            showResultOverlay(
              false,
              `Calcifying tide barrier sealed channel ${idx + 1}! Rapidly reposition rotors on tide reversal.`
            );
          }
        }
      });
    }

    // Update reef charge & score
    if (alignmentRatio >= 0.66) {
      state.reefCharge = Math.min(100, state.reefCharge + dt * cfg.chargeRecoverRate);
      state.score += Math.round(dt * 25 * alignmentRatio);
    } else {
      state.reefCharge = Math.max(0, state.reefCharge - dt * cfg.chargeDrainRate);
      if (state.reefCharge <= 0 && !state.levelComplete) {
        state.levelComplete = true;
        state.result = "fail";
        showResultOverlay(
          false,
          "Reef Charge depleted — direct current stalled too long."
        );
      }
    }

    state.core.pulse += dt * (2 + alignmentRatio * 4);

    // Update particles with 2D physics
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];

      // Gentle reef-shelf channel restoring force
      const nearestLane = LEVEL_CONFIGS[state.level].lanes.reduce((prev, curr) =>
        Math.abs(curr - p.y) < Math.abs(prev - p.y) ? curr : prev
      );
      p.vy += (nearestLane - p.y) * 1.4 * dt;
      p.vy *= 0.96;

      // Interact with rotors
      for (const rotor of state.rotors) {
        const dx = p.x - rotor.x;
        const dy = p.y - rotor.y;
        const dist = Math.hypot(dx, dy);
        if (dist < rotor.radius + 14) {
          const aligned = rotor.polarity === state.tideDir;
          p.rectified = aligned;
          // Tangential spin impulse
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          p.vx += -ny * rotor.speed * 18 * dt;
          p.vy += nx * rotor.speed * 18 * dt;
          if (aligned) {
            p.vx = Math.abs(p.vx) * 1.01;
          }
        }
      }

      // Interact with calcifying barriers
      for (const barrier of state.barriers) {
        const dx = p.x - barrier.x;
        const dy = p.y - barrier.y;
        const dist = Math.hypot(dx, dy);
        const effRadius = barrier.radius * (0.4 + barrier.calcification * 0.8);
        if (dist < effRadius && !p.rectified) {
          p.vx *= -0.5;
          p.vy += (Math.random() - 0.5) * 90;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Core absorption (prevent double credit per particle)
      const cdx = p.x - state.core.x;
      const cdy = p.y - state.core.y;
      if (!p.credited && cdx * cdx + cdy * cdy < state.core.radius * state.core.radius) {
        p.credited = true;
        if (p.rectified) {
          state.score += 1;
        }
        state.particles.splice(i, 1);
        continue;
      }

      if (p.x < -30 || p.x > W + 30 || p.y < 10 || p.y > H - 10) {
        state.particles.splice(i, 1);
      }
    }

    // Update HUD (frozen once levelComplete is true)
    tidePhaseEl.textContent = state.tideDir === 1 ? "FLOOD →" : "← EBB";
    tidePhaseEl.style.color = state.tideDir === 1 ? "#2de2e6" : "#ffd166";
    dcFlowEl.textContent = `${state.dcFlow}%`;
    uninterruptedFlowEl.textContent = `${Math.min(state.goalTime, state.uninterruptedFlowTime).toFixed(1)} / ${state.goalTime.toFixed(1)}s`;
    uninterruptedFlowEl.style.color = state.levelComplete
      ? "#5effb3"
      : state.uninterruptedFlowTime > 0
      ? "#5effb3"
      : "#7eb3c9";
    elapsedTimeEl.textContent = `${state.time.toFixed(1)}s`;
    reefChargeEl.textContent = `${Math.round(state.reefCharge)}%`;
    scoreEl.textContent = `${state.score}`;
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // Muted deep-sea background (low contrast to separate from usable objects)
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#020a12");
    bg.addColorStop(0.5, "#04131f");
    bg.addColorStop(1, "#020a12");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle background reef shelf silhouettes
    ctx.fillStyle = "rgba(10, 34, 48, 0.45)";
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, 440);
    ctx.quadraticCurveTo(180, 395, 360, 445);
    ctx.quadraticCurveTo(580, 490, 780, 430);
    ctx.lineTo(W, 450);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Bioluminescent reef shelves (channels)
    const lanes = LEVEL_CONFIGS[state.level].lanes;
    for (const y of lanes) {
      ctx.strokeStyle = "rgba(45, 226, 230, 0.16)";
      ctx.lineWidth = 48;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(50, y);
      ctx.lineTo(W - 140, y);
      ctx.stroke();

      ctx.strokeStyle = "rgba(94, 255, 179, 0.25)";
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 14]);
      ctx.beginPath();
      ctx.moveTo(50, y);
      ctx.lineTo(W - 140, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw calcifying tide barriers with warning, active, and recovery windows
    state.barriers.forEach((b, idx) => {
      const r = b.radius * (0.4 + b.calcification * 0.8);
      const laneRotor = state.rotors[idx];
      const recovering = laneRotor && laneRotor.polarity === state.tideDir;
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      if (recovering) {
        ctx.fillStyle = `rgba(94, 255, 179, ${0.12 + b.calcification * 0.25})`;
        ctx.strokeStyle = "#5effb3";
      } else if (state.tideWarning) {
        ctx.fillStyle = `rgba(255, 209, 102, ${0.2 + b.calcification * 0.4})`;
        ctx.strokeStyle = "#ffd166";
      } else {
        ctx.fillStyle = `rgba(255, 107, 139, ${0.22 + b.calcification * 0.5})`;
        ctx.strokeStyle = "#ff6b8b";
      }
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = "#dff7ff";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${Math.round(b.calcification * 100)}%`, b.x, b.y);
      ctx.restore();
    });

    // Visible tide-reversal warning banner
    if (state.running && state.tideWarning && !state.levelComplete) {
      ctx.save();
      ctx.fillStyle = "rgba(255, 209, 102, 0.16)";
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 120, 14, 240, 26, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚠ TIDE REVERSAL IMMINENT", W / 2, 27);
      ctx.restore();
    }

    // Draw commutator rotors with distinct idle, selected, and completed states
    state.rotors.forEach((rotor, idx) => {
      const aligned = rotor.polarity === state.tideDir;
      ctx.save();
      ctx.translate(rotor.x, rotor.y);

      // Selection halo for selected state
      if (rotor.state === "selected") {
        ctx.beginPath();
        ctx.arc(0, 0, rotor.radius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Outer glow ring
      ctx.beginPath();
      ctx.arc(0, 0, rotor.radius, 0, Math.PI * 2);
      if (rotor.state === "completed") {
        ctx.fillStyle = "rgba(94, 255, 179, 0.22)";
        ctx.strokeStyle = "#5effb3";
      } else if (rotor.state === "selected") {
        ctx.fillStyle = "rgba(255, 209, 102, 0.18)";
        ctx.strokeStyle = "#ffd166";
      } else {
        ctx.fillStyle = "rgba(45, 226, 230, 0.12)";
        ctx.strokeStyle = "#2de2e6";
      }
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.stroke();

      // Contact arc showing active brush conduction sector
      ctx.beginPath();
      ctx.arc(0, 0, rotor.radius + 4, -Math.PI * 0.35, Math.PI * 0.35);
      ctx.strokeStyle = aligned ? "rgba(94, 255, 179, 0.9)" : "rgba(255, 209, 102, 0.55)";
      ctx.lineWidth = aligned ? 4 : 2.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, rotor.radius + 4, Math.PI * 0.65, Math.PI * 1.35);
      ctx.stroke();

      // Spinning commutator blades
      ctx.rotate(rotor.angle);
      ctx.strokeStyle = "#dff7ff";
      ctx.lineWidth = 3;
      for (let k = 0; k < 4; k++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(rotor.radius - 6, 0);
        ctx.stroke();
      }

      // Brush contacts (top & bottom)
      ctx.fillStyle = "#dff7ff";
      ctx.fillRect(-10, -rotor.radius - 7, 20, 7);
      ctx.fillRect(-10, rotor.radius, 20, 7);

      // Polarity indicator
      ctx.rotate(-rotor.angle);
      ctx.fillStyle = "#041019";
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = aligned ? "#5effb3" : "#ffd166";
      ctx.font = "bold 13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(rotor.polarity === 1 ? "+" : "−", 0, 1);

      // Key binding badge below rotor
      ctx.fillStyle = "rgba(126, 179, 201, 0.85)";
      ctx.font = "600 11px Segoe UI, sans-serif";
      ctx.fillText(`[${idx + 1}]`, 0, rotor.radius + 20);

      ctx.restore();
    });

    // First-interaction hint (removed after first flip)
    if (state.running && !state.hintDismissed && state.rotors.length > 0) {
      const r0 = state.rotors[0];
      ctx.save();
      ctx.fillStyle = "rgba(4, 16, 25, 0.92)";
      ctx.strokeStyle = "#2de2e6";
      ctx.lineWidth = 1.5;
      const hx = r0.x - 105;
      const hy = r0.y - r0.radius - 46;
      ctx.beginPath();
      ctx.roundRect(hx, hy, 210, 28, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#dff7ff";
      ctx.font = "600 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Click to flip brush contact", r0.x, hy + 14);
      ctx.restore();
    }

    // Draw Bioluminescent Core
    const corePulse = Math.sin(state.core.pulse) * 4;
    ctx.save();
    ctx.beginPath();
    ctx.arc(state.core.x, state.core.y, state.core.radius + corePulse, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(45, 226, 230, 0.22)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#2de2e6";
    ctx.stroke();

    ctx.fillStyle = "#dff7ff";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("CORE", state.core.x, state.core.y);
    ctx.restore();

    // Draw current particles
    for (const p of state.particles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.rectified ? "#5effb3" : "#2de2e6";
      ctx.fill();
    }

    // Subtle corner brackets for 960x540 bounds verification
    ctx.strokeStyle = "rgba(45, 226, 230, 0.35)";
    ctx.lineWidth = 2;
    const m = 10;
    const len = 14;
    const corners = [
      [m, m, 1, 1],
      [W - m, m, -1, 1],
      [m, H - m, 1, -1],
      [W - m, H - m, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * len, cy);
      ctx.stroke();
    }
  }

  function loop(ts) {
    if (!state.lastTs) state.lastTs = ts;
    const dt = Math.min(0.05, (ts - state.lastTs) / 1000);
    state.lastTs = ts;

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  initEntities();
  requestAnimationFrame(loop);
})();
