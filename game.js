(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // UI Elements
  const hud = document.getElementById('hud');
  const hudScore = document.getElementById('hud-score');
  const hudLevel = document.getElementById('hud-level');
  const hudMult = document.getElementById('hud-mult');
  const hudStabilityFill = document.getElementById('hud-stability-fill');
  const hudStabilityText = document.getElementById('hud-stability-text');
  const gustBanner = document.getElementById('gust-banner');

  const overlayStart = document.getElementById('overlay-start');
  const overlayPause = document.getElementById('overlay-pause');
  const overlayGameover = document.getElementById('overlay-gameover');
  const startBest = document.getElementById('start-best');

  const goScore = document.getElementById('go-score');
  const goBest = document.getElementById('go-best');
  const goLevel = document.getElementById('go-level');
  const goTime = document.getElementById('go-time');

  const btnStart = document.getElementById('btn-start');
  const btnPause = document.getElementById('btn-pause');
  const btnMute = document.getElementById('btn-mute');
  const muteIcon = document.getElementById('mute-icon');
  const btnResume = document.getElementById('btn-resume');
  const btnRestartPause = document.getElementById('btn-restart-pause');
  const btnRestart = document.getElementById('btn-restart');

  const BEST_KEY = 'monsoon_inclinometer_best_v1';

  // Resize state
  let width = 0;
  let height = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // Procedural Audio (Web Audio API)
  const audio = {
    ctx: null,
    muted: false,
    rainGain: null,
    rainFilter: null,
    initialized: false,
    init() {
      if (this.initialized) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        const bufferSize = this.ctx.sampleRate * 2;
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.12) * 0.5;
        }
        const rainSource = this.ctx.createBufferSource();
        rainSource.buffer = buffer;
        rainSource.loop = true;

        this.rainFilter = this.ctx.createBiquadFilter();
        this.rainFilter.type = 'bandpass';
        this.rainFilter.frequency.value = 900;
        this.rainFilter.Q.value = 0.7;

        this.rainGain = this.ctx.createGain();
        this.rainGain.gain.value = 0;

        rainSource.connect(this.rainFilter);
        this.rainFilter.connect(this.rainGain);
        this.rainGain.connect(this.ctx.destination);
        rainSource.start();
        this.initialized = true;
      } catch (_) {
        // Audio unavailable
      }
    },
    setMuted(m) {
      this.muted = m;
      muteIcon.textContent = m ? '✕' : '♪';
      if (this.rainGain && this.ctx) {
        this.rainGain.gain.setTargetAtTime(m ? 0 : 0.08, this.ctx.currentTime, 0.15);
      }
    },
    updateRain(intensity) {
      if (!this.initialized || !this.ctx || !this.rainGain) return;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      const target = this.muted ? 0 : 0.05 + intensity * 0.09;
      this.rainGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
      this.rainFilter.frequency.setTargetAtTime(750 + intensity * 700, this.ctx.currentTime, 0.25);
    },
    chime(freq = 523.25, duration = 0.28, vol = 0.08) {
      if (!this.initialized || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    },
    thunder() {
      if (!this.initialized || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(58, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.9);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 120;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 1.15);
    }
  };

  // Game State
  let mode = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
  let bestScore = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0;
  startBest.textContent = `BEST: ${bestScore}`;

  const state = {
    time: 0,
    score: 0,
    level: 1,
    multiplier: 1,
    lockStreak: 0,
    totalLockTime: 0,
    calibration: 0, // 0..100 for leveling up
    stability: 100, // 0..100 health
    // Inclinometer physics (degrees)
    angle: 0,
    angularVel: 0,
    targetAngle: 0,
    targetHalfWidth: 11,
    targetDriftTimer: 0,
    targetDesiredAngle: 0,
    // Wind & gusts
    windBase: 0,
    gustForce: 0,
    gustTimer: 3.5,
    gustActiveTime: 0,
    gustDir: 1,
    // Visual juice
    lightning: 0,
    lightningTimer: 7,
    shake: 0,
    inZone: false,
    critical: false,
  };

  // Input
  const input = {
    left: false,
    right: false,
    pointerActive: false,
    pointerSteer: 0, // -1..1
  };

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') input.left = true;
    if (k === 'arrowright' || k === 'd') input.right = true;
    if (k === 'm') toggleMute();
    if (k === 'p' && (mode === 'playing' || mode === 'paused')) togglePause();
    if ((k === ' ' || k === 'enter') && (mode === 'start' || mode === 'gameover')) {
      e.preventDefault();
      startGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') input.left = false;
    if (k === 'arrowright' || k === 'd') input.right = false;
  });

  function updatePointerSteer(clientX) {
    const nx = (clientX / Math.max(width, 1)) * 2 - 1;
    input.pointerSteer = Math.max(-1, Math.min(1, nx * 1.4));
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'playing') return;
    input.pointerActive = true;
    updatePointerSteer(e.clientX);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!input.pointerActive) return;
    updatePointerSteer(e.clientX);
  });
  window.addEventListener('pointerup', () => {
    input.pointerActive = false;
    input.pointerSteer = 0;
  });

  // Buttons
  btnStart.addEventListener('click', startGame);
  btnRestart.addEventListener('click', startGame);
  btnRestartPause.addEventListener('click', startGame);
  btnPause.addEventListener('click', togglePause);
  btnResume.addEventListener('click', togglePause);
  btnMute.addEventListener('click', toggleMute);

  function toggleMute() {
    audio.init();
    audio.setMuted(!audio.muted);
  }

  function togglePause() {
    if (mode === 'playing') {
      mode = 'paused';
      overlayPause.classList.remove('hidden');
      audio.updateRain(0.15);
    } else if (mode === 'paused') {
      mode = 'playing';
      overlayPause.classList.add('hidden');
      lastTs = performance.now();
    }
  }

  function resetState() {
    state.time = 0;
    state.score = 0;
    state.level = 1;
    state.multiplier = 1;
    state.lockStreak = 0;
    state.totalLockTime = 0;
    state.calibration = 0;
    state.stability = 100;
    state.angle = 0;
    state.angularVel = 0;
    state.targetAngle = 0;
    state.targetHalfWidth = 11.5;
    state.targetDriftTimer = 1.6;
    state.targetDesiredAngle = 0;
    state.windBase = 0;
    state.gustForce = 0;
    state.gustTimer = 3.2;
    state.gustActiveTime = 0;
    state.lightning = 0;
    state.lightningTimer = 6.5;
    state.shake = 0;
    state.inZone = false;
    state.critical = false;
    gustBanner.classList.add('hidden');
  }

  function startGame() {
    audio.init();
    resetState();
    mode = 'playing';
    overlayStart.classList.add('hidden');
    overlayPause.classList.add('hidden');
    overlayGameover.classList.add('hidden');
    hud.classList.remove('hidden');
    lastTs = performance.now();
  }

  function endGame() {
    mode = 'gameover';
    gustBanner.classList.add('hidden');
    const finalScore = Math.floor(state.score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }
    goScore.textContent = finalScore;
    goBest.textContent = bestScore;
    goLevel.textContent = state.level;
    goTime.textContent = `${state.totalLockTime.toFixed(1)}s`;
    startBest.textContent = `BEST: ${bestScore}`;
    overlayGameover.classList.remove('hidden');
    audio.chime(196, 0.45, 0.1);
  }

  // Rain & Splash Particles
  const RAIN_COUNT = 180;
  const raindrops = Array.from({ length: RAIN_COUNT }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    len: 14 + Math.random() * 20,
    speed: 480 + Math.random() * 340,
    alpha: 0.14 + Math.random() * 0.28,
  }));

  const splashes = [];
  function spawnSplash(x, y, count = 2) {
    for (let i = 0; i < count; i++) {
      splashes.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 90,
        vy: -40 - Math.random() * 80,
        life: 0.25 + Math.random() * 0.18,
        maxLife: 0.43,
      });
    }
  }

  // Cloud layers
  const clouds = Array.from({ length: 7 }, (_, i) => ({
    x: (i / 7) * 1.3 - 0.15,
    y: 0.08 + Math.random() * 0.24,
    r: 120 + Math.random() * 140,
    speed: 0.008 + Math.random() * 0.014,
  }));

  function update(dt) {
    state.time += dt;

    // Gentle idle animation on start screen
    if (mode !== 'playing') {
      state.angle = Math.sin(state.time * 0.9) * 8;
      state.targetAngle = Math.sin(state.time * 0.45) * 6;
      updateWeather(dt, 0.35);
      return;
    }

    const levelFactor = Math.min(1 + (state.level - 1) * 0.22, 3.0);

    // Target zone drift
    state.targetDriftTimer -= dt;
    if (state.targetDriftTimer <= 0) {
      const range = Math.min(24, 10 + state.level * 2.5);
      state.targetDesiredAngle = (Math.random() * 2 - 1) * range;
      state.targetDriftTimer = Math.max(1.2, 3.0 - state.level * 0.18);
    }
    state.targetAngle += (state.targetDesiredAngle - state.targetAngle) * Math.min(1, dt * 1.15);

    // Wind & crosswind gusts
    state.windBase = Math.sin(state.time * 0.65) * (10 + state.level * 2.8) +
                     Math.sin(state.time * 1.7 + 1.2) * (6 + state.level * 1.6);

    if (state.gustActiveTime > 0) {
      state.gustActiveTime -= dt;
      const pulse = Math.sin((state.gustActiveTime / 2.2) * Math.PI);
      state.gustForce = state.gustDir * (26 + state.level * 5.5) * Math.max(0.25, pulse);
      if (state.gustActiveTime <= 0) {
        state.gustForce = 0;
        gustBanner.classList.add('hidden');
        state.gustTimer = Math.max(2.6, 5.8 - state.level * 0.35);
      }
    } else {
      state.gustTimer -= dt;
      if (state.gustTimer <= 0) {
        state.gustDir = Math.random() < 0.5 ? -1 : 1;
        state.gustActiveTime = 2.2;
        gustBanner.textContent = state.gustDir > 0 ? 'EASTERLY GUST →' : '← WESTERLY GUST';
        gustBanner.classList.remove('hidden');
        state.shake = Math.max(state.shake, 4);
      }
    }

    // Player steering input
    let steer = 0;
    if (input.left) steer -= 1;
    if (input.right) steer += 1;
    if (input.pointerActive && Math.abs(input.pointerSteer) > 0.08) {
      steer = input.pointerSteer;
    }

    // Physics: player torque + wind + slight pendulum gravity away from 0
    const playerTorque = steer * 112;
    const gravityPull = Math.sin((state.angle * Math.PI) / 180) * 18;
    const windTorque = state.windBase + state.gustForce;

    state.angularVel += (playerTorque + windTorque + gravityPull) * dt;
    state.angularVel *= Math.pow(0.16, dt); // smooth damping
    state.angle += state.angularVel * dt;

    // Hard clamp at dial stops
    if (state.angle > 45) {
      state.angle = 45;
      state.angularVel = Math.min(0, state.angularVel) * -0.35;
      state.shake = Math.max(state.shake, 5);
    } else if (state.angle < -45) {
      state.angle = -45;
      state.angularVel = Math.max(0, state.angularVel) * -0.35;
      state.shake = Math.max(state.shake, 5);
    }

    // Check zone lock
    const diff = Math.abs(state.angle - state.targetAngle);
    state.inZone = diff <= state.targetHalfWidth;
    state.critical = Math.abs(state.angle) >= 34;

    if (state.inZone) {
      state.lockStreak += dt;
      state.totalLockTime += dt;
      state.multiplier = Math.min(5, 1 + Math.floor(state.lockStreak / 2.5));
      state.score += dt * 40 * state.multiplier;
      state.calibration += dt * (22 / Math.pow(levelFactor, 0.35));
      state.stability = Math.min(100, state.stability + dt * 6);

      if (state.calibration >= 100) {
        state.calibration -= 100;
        state.level += 1;
        state.targetHalfWidth = Math.max(5.5, 11.5 - (state.level - 1) * 0.65);
        state.score += 150 * state.level;
        state.lightning = 0.35;
        audio.chime(587.33 + state.level * 22, 0.35, 0.09);
      }
    } else {
      state.lockStreak = Math.max(0, state.lockStreak - dt * 1.4);
      state.multiplier = Math.max(1, 1 + Math.floor(state.lockStreak / 2.5));
      const drain = state.critical ? 24 : 5.5 + (diff / 45) * 9;
      state.stability -= drain * dt;
      if (state.critical) {
        state.shake = Math.max(state.shake, 3);
      }
    }

    if (state.stability <= 0) {
      state.stability = 0;
      endGame();
    }

    // Lightning
    state.lightningTimer -= dt;
    if (state.lightningTimer <= 0) {
      state.lightning = 0.55 + Math.random() * 0.35;
      state.lightningTimer = Math.max(4.5, 10 - state.level * 0.5) + Math.random() * 4;
      audio.thunder();
      state.shake = Math.max(state.shake, 6);
    }

    // Update weather
    const weatherIntensity = Math.min(1, 0.32 + state.level * 0.1 + (state.gustActiveTime > 0 ? 0.35 : 0));
    updateWeather(dt, weatherIntensity);
    audio.updateRain(weatherIntensity);

    // Update HUD
    hudScore.textContent = Math.floor(state.score);
    hudLevel.textContent = state.level;
    hudMult.textContent = `x${state.multiplier}`;
    const stabPct = Math.round(state.stability);
    hudStabilityText.textContent = `${stabPct}%`;
    hudStabilityFill.style.width = `${stabPct}%`;
    hudStabilityFill.classList.toggle('low', stabPct < 35);
  }

  function updateWeather(dt, intensity) {
    state.lightning = Math.max(0, state.lightning - dt * 1.8);
    state.shake = Math.max(0, state.shake - dt * 18);

    const windSlant = (state.windBase + state.gustForce) * 3.8 + 70;
    const dialRadius = Math.min(width, height) * 0.25;
    const cx = width * 0.5;
    const cy = height * 0.54;

    for (const d of raindrops) {
      d.x += windSlant * dt * (0.7 + intensity * 0.5);
      d.y += d.speed * dt * (0.85 + intensity * 0.45);
      if (d.y > height + 30 || d.x > width + 60 || d.x < -60) {
        if (Math.random() < 0.08 && d.y > height - 10) {
          spawnSplash(d.x, height - 2, 1);
        }
        d.x = Math.random() * (width + 200) - 100;
        d.y = -30 - Math.random() * 80;
      }
      // Occasional splash off top rim of the inclinometer
      const dx = d.x - cx;
      const dy = d.y - cy;
      if (dy < 0 && Math.abs(Math.hypot(dx, dy) - dialRadius) < 6 && Math.random() < 0.14) {
        spawnSplash(d.x, d.y, 1);
      }
    }

    for (let i = splashes.length - 1; i >= 0; i--) {
      const s = splashes[i];
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 320 * dt;
      if (s.life <= 0) splashes.splice(i, 1);
    }

    for (const c of clouds) {
      c.x += c.speed * dt * (1 + intensity * 1.2);
      if (c.x > 1.25) c.x = -0.25;
    }
  }

  // Rendering
  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#0a1820');
    grad.addColorStop(0.55, '#132a32');
    grad.addColorStop(1, '#091418');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Lightning flash overlay
    if (state.lightning > 0.01) {
      ctx.fillStyle = `rgba(210, 238, 248, ${state.lightning * 0.28})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Drifting clouds
    for (const c of clouds) {
      const g = ctx.createRadialGradient(c.x * width, c.y * height, 10, c.x * width, c.y * height, c.r);
      g.addColorStop(0, 'rgba(34, 62, 70, 0.34)');
      g.addColorStop(1, 'rgba(10, 24, 32, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x * width, c.y * height, c.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant mountain ridges
    drawRidge(height * 0.68, 52, 0.0028, 0.5, '#0f232b');
    drawRidge(height * 0.78, 38, 0.0042, 2.1, '#0b1b22');
    drawRidge(height * 0.89, 26, 0.0055, 4.0, '#071217');
  }

  function drawRidge(baseY, amp, freq, phase, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width + 24; x += 24) {
      const y = baseY - Math.sin(x * freq + phase) * amp - Math.sin(x * freq * 2.3 + phase) * (amp * 0.35);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
  }

  function drawInclinometer() {
    const cx = width * 0.5;
    const cy = height * 0.54;
    const r = Math.min(width, height) * 0.27;

    // Tripod legs
    ctx.save();
    ctx.strokeStyle = 'rgba(28, 42, 48, 0.92)';
    ctx.lineWidth = Math.max(8, r * 0.075);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.35, cy + r * 0.72);
    ctx.lineTo(cx - r * 1.15, height + 30);
    ctx.moveTo(cx + r * 0.35, cy + r * 0.72);
    ctx.lineTo(cx + r * 1.15, height + 30);
    ctx.moveTo(cx, cy + r * 0.82);
    ctx.lineTo(cx, height + 30);
    ctx.stroke();

    // Subtle rim glow when locked
    if (state.inZone && mode === 'playing') {
      const glow = ctx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r * 1.24);
      glow.addColorStop(0, 'rgba(88, 199, 184, 0.28)');
      glow.addColorStop(1, 'rgba(88, 199, 184, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer brass bezel
    const brassGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    brassGrad.addColorStop(0, '#f2cb72');
    brassGrad.addColorStop(0.45, '#b8832c');
    brassGrad.addColorStop(1, '#5e3f12');
    ctx.fillStyle = brassGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 14, 0, Math.PI * 2);
    ctx.fill();

    // Inner dial glass face
    const faceGrad = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.25, r * 0.1, cx, cy, r);
    faceGrad.addColorStop(0, '#163038');
    faceGrad.addColorStop(0.75, '#0c1c22');
    faceGrad.addColorStop(1, '#071115');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Calibration progress ring (outer arc inside bezel)
    if (mode === 'playing' && state.calibration > 0) {
      const progressAngle = (state.calibration / 100) * Math.PI * 2;
      ctx.strokeStyle = '#58c7b8';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + progressAngle);
      ctx.stroke();
    }

    // Degree scale arc (-45° to +45° along the bottom)
    const arcR = r * 0.8;
    const degToRad = (d) => Math.PI / 2 - (d * Math.PI) / 180;

    // Critical red arcs
    ctx.strokeStyle = 'rgba(228, 92, 78, 0.55)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, degToRad(45), degToRad(34));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, degToRad(-34), degToRad(-45));
    ctx.stroke();

    // Target golden calibration arc
    const tStart = degToRad(state.targetAngle + state.targetHalfWidth);
    const tEnd = degToRad(state.targetAngle - state.targetHalfWidth);
    ctx.strokeStyle = state.inZone ? 'rgba(88, 199, 184, 0.9)' : 'rgba(242, 203, 114, 0.78)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, tStart, tEnd);
    ctx.stroke();

    // Tick marks
    ctx.lineCap = 'butt';
    for (let deg = -45; deg <= 45; deg += 5) {
      const a = degToRad(deg);
      const isMajor = deg % 15 === 0;
      const r1 = arcR - (isMajor ? 14 : 7);
      const r2 = arcR + (isMajor ? 12 : 6);
      ctx.strokeStyle = isMajor ? 'rgba(238, 245, 244, 0.85)' : 'rgba(154, 179, 181, 0.45)';
      ctx.lineWidth = isMajor ? 2.5 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();

      if (isMajor) {
        const lr = arcR - 28;
        ctx.fillStyle = 'rgba(220, 236, 238, 0.8)';
        ctx.font = `600 ${Math.max(10, Math.round(r * 0.08))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.abs(deg)}°`, cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
      }
    }

    // Horizon line (tilts opposite to instrument)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-state.angle * Math.PI) / 180);
    ctx.strokeStyle = 'rgba(155, 200, 204, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.68, 0);
    ctx.lineTo(r * 0.68, 0);
    ctx.stroke();
    ctx.restore();

    // Plumb-bob needle
    const needleAngle = degToRad(state.angle);
    const nx = cx + Math.cos(needleAngle) * (arcR + 4);
    const ny = cy + Math.sin(needleAngle) * (arcR + 4);

    ctx.strokeStyle = state.inZone ? '#58c7b8' : state.critical ? '#e45c4e' : '#f2cb72';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.stroke();

    // Weighted brass bob
    ctx.fillStyle = state.inZone ? '#58c7b8' : '#f2cb72';
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(needleAngle) * (arcR * 0.56),
      cy + Math.sin(needleAngle) * (arcR * 0.56),
      Math.max(8, r * 0.065),
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Center pivot cap
    ctx.fillStyle = '#d9a441';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(9, r * 0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#182429';
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(4, r * 0.03), 0, Math.PI * 2);
    ctx.fill();

    // Digital angle readout on upper dial
    ctx.fillStyle = 'rgba(238, 245, 244, 0.92)';
    ctx.font = `700 ${Math.max(18, Math.round(r * 0.17))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sign = state.angle > 0.05 ? '+' : state.angle < -0.05 ? '-' : '';
    ctx.fillText(`${sign}${Math.abs(state.angle).toFixed(1)}°`, cx, cy - r * 0.36);

    ctx.fillStyle = state.inZone ? '#58c7b8' : 'rgba(154, 179, 181, 0.72)';
    ctx.font = `600 ${Math.max(9, Math.round(r * 0.065))}px ui-monospace, monospace`;
    ctx.fillText(state.inZone ? 'LOCKED' : 'ALIGNING', cx, cy - r * 0.19);

    ctx.restore();
  }

  function drawRain() {
    const slant = (state.windBase + state.gustForce) * 0.14 + 3.5;
    ctx.lineCap = 'round';
    for (const d of raindrops) {
      ctx.strokeStyle = `rgba(186, 224, 232, ${d.alpha})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + slant, d.y + d.len);
      ctx.stroke();
    }

    for (const s of splashes) {
      const a = Math.max(0, s.life / s.maxLife) * 0.65;
      ctx.fillStyle = `rgba(198, 235, 242, ${a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function render() {
    ctx.save();
    if (state.shake > 0.1) {
      const sx = (Math.random() - 0.5) * state.shake * 2;
      const sy = (Math.random() - 0.5) * state.shake * 2;
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawInclinometer();
    drawRain();
    ctx.restore();
  }

  // Main Loop
  let lastTs = performance.now();
  function loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
