(() => {
  'use strict';

  // ── World & Physics Constants ──────────────────────────────────────────
  const WORLD_W = 1200;
  const WORLD_H = 700;
  const LAVA_Y = 656;
  const GRAVITY = 880;
  const SUB_STEPS = 4;
  const FIXED_DT = 1 / 60;
  const MAX_CHARGE_TIME = 0.72;
  const MAX_BLAST_RADIUS = 290;
  const MAX_BLAST_FORCE = 980;
  const INHALE_RADIUS = 300;
  const INHALE_FORCE = 680;
  const MAX_CRATE_SPEED = 1150;
  const MAX_CIRCLE_SPEED = 1280;

  // ── DOM References ─────────────────────────────────────────────────────
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  // Full-viewport HiDPI backing store with centered 1200x700 physics coordinate mapping
  const view = { w: 1200, h: 700, scale: 1, ox: 0, oy: 0, dpr: 1 };
  let quarryCache = null;

  function buildQuarryCache(w, h) {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(w));
    off.height = Math.max(1, Math.round(h));
    const q = off.getContext('2d');

    // 1. Deep caldera sky fading from indigo-obsidian to warm quarry haze
    const sky = q.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#070b13');
    sky.addColorStop(0.28, '#0c1522');
    sky.addColorStop(0.56, '#141720');
    sky.addColorStop(0.82, '#2a1618');
    sky.addColorStop(1, '#581d0d');
    q.fillStyle = sky;
    q.fillRect(0, 0, w, h);

    // Subtle cool cyan skylight opening at the top of the quarry caldera
    const topGlow = q.createRadialGradient(w * 0.5, -h * 0.08, 10, w * 0.5, h * 0.16, Math.max(w, h) * 0.58);
    topGlow.addColorStop(0, 'rgba(92, 240, 224, 0.2)');
    topGlow.addColorStop(0.45, 'rgba(28, 86, 102, 0.12)');
    topGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    q.fillStyle = topGlow;
    q.fillRect(0, 0, w, h);

    // Warm molten bounce glow from the deep quarry pit floor
    const botGlow = q.createRadialGradient(w * 0.5, h * 1.05, 20, w * 0.5, h * 0.94, Math.max(w, h) * 0.65);
    botGlow.addColorStop(0, 'rgba(255, 112, 32, 0.42)');
    botGlow.addColorStop(0.48, 'rgba(182, 48, 18, 0.2)');
    botGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    q.fillStyle = botGlow;
    q.fillRect(0, 0, w, h);

    // 2. Diagonal soft caldera light shafts cutting through quarry haze
    q.save();
    for (let i = 0; i < 4; i++) {
      const rx = w * (0.2 + i * 0.2);
      const shaft = q.createLinearGradient(rx, 0, rx + w * 0.14, h * 0.78);
      shaft.addColorStop(0, i % 2 === 0 ? 'rgba(128, 255, 236, 0.055)' : 'rgba(255, 210, 150, 0.032)');
      shaft.addColorStop(1, 'rgba(0, 0, 0, 0)');
      q.fillStyle = shaft;
      q.beginPath();
      q.moveTo(rx - w * 0.035, 0);
      q.lineTo(rx + w * 0.055, 0);
      q.lineTo(rx + w * 0.21, h * 0.85);
      q.lineTo(rx + w * 0.07, h * 0.85);
      q.closePath();
      q.fill();
    }
    q.restore();

    // Deterministic pseudo-random helper so quarry facets stay crisp & consistent
    let seed = 42071;
    const prand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Helper: draw a faceted obsidian volcanic-glass polygon with specular edge sheen
    function drawFacetPoly(pts, baseColor, rimTop, rimHot, sheenAlpha) {
      q.beginPath();
      pts.forEach(([px, py], i) => {
        if (i === 0) q.moveTo(px, py);
        else q.lineTo(px, py);
      });
      q.closePath();
      q.fillStyle = baseColor;
      q.fill();

      // Internal angular obsidian cleavage facets
      let cx = 0, cy = 0;
      for (const [px, py] of pts) { cx += px; cy += py; }
      cx /= pts.length;
      cy = (cy / pts.length) * 0.92;

      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if (Math.hypot(bx - ax, by - ay) < 18) continue;
        const facetTone = prand();
        q.beginPath();
        q.moveTo(ax, ay);
        q.lineTo(bx, by);
        q.lineTo(cx + (prand() - 0.5) * 42, cy + (prand() - 0.5) * 34);
        q.closePath();
        if (facetTone > 0.72) {
          q.fillStyle = `rgba(116, 232, 224, ${sheenAlpha * (0.65 + facetTone * 0.45)})`;
        } else if (facetTone > 0.46) {
          q.fillStyle = `rgba(255, 134, 52, ${sheenAlpha * 0.55})`;
        } else {
          q.fillStyle = `rgba(0, 0, 0, ${0.18 + facetTone * 0.28})`;
        }
        q.fill();
      }

      // Crisp vitric fracture rim lines
      q.strokeStyle = rimTop;
      q.lineWidth = 1.25;
      q.beginPath();
      q.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < Math.min(pts.length, Math.ceil(pts.length * 0.65)); i++) {
        q.lineTo(pts[i][0], pts[i][1]);
      }
      q.stroke();

      if (rimHot) {
        q.strokeStyle = rimHot;
        q.lineWidth = 1;
        q.beginPath();
        for (let i = Math.floor(pts.length * 0.5); i < pts.length; i++) {
          if (i === Math.floor(pts.length * 0.5)) q.moveTo(pts[i][0], pts[i][1]);
          else q.lineTo(pts[i][0], pts[i][1]);
        }
        q.stroke();
      }
    }

    // 3. Distant volcanic glass spires & quarry rim silhouette
    const backPts = [[0, h]];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const tx = (i / steps) * w;
      const dip = 1 - Math.sin((i / steps) * Math.PI); // deeper valley in center
      const ty = h * (0.28 + (1 - dip) * 0.22 - prand() * 0.14);
      backPts.push([tx, ty]);
    }
    backPts.push([w, h]);
    drawFacetPoly(backPts, '#0c121b', 'rgba(98, 224, 214, 0.22)', 'rgba(255, 118, 42, 0.14)', 0.08);

    // 4. Stepped volcanic glass quarry terraces (left wall)
    drawFacetPoly(
      [[0, h * 0.08], [w * 0.17, h * 0.16], [w * 0.23, h * 0.31], [w * 0.14, h * 0.44], [w * 0.24, h * 0.6], [w * 0.18, h * 0.78], [w * 0.08, h], [0, h]],
      '#0b1018', 'rgba(118, 250, 232, 0.38)', 'rgba(255, 128, 46, 0.3)', 0.14
    );
    drawFacetPoly(
      [[0, h * 0.26], [w * 0.12, h * 0.32], [w * 0.16, h * 0.49], [w * 0.09, h * 0.64], [w * 0.15, h * 0.84], [w * 0.05, h], [0, h]],
      '#080b12', 'rgba(148, 255, 240, 0.45)', 'rgba(255, 148, 56, 0.36)', 0.18
    );

    // 5. Stepped volcanic glass quarry terraces (right wall)
    drawFacetPoly(
      [[w, h * 0.06], [w * 0.82, h * 0.15], [w * 0.77, h * 0.29], [w * 0.86, h * 0.45], [w * 0.76, h * 0.62], [w * 0.83, h * 0.81], [w * 0.92, h], [w, h]],
      '#0b1018', 'rgba(118, 250, 232, 0.38)', 'rgba(255, 128, 46, 0.3)', 0.14
    );
    drawFacetPoly(
      [[w, h * 0.28], [w * 0.88, h * 0.36], [w * 0.84, h * 0.54], [w * 0.91, h * 0.69], [w * 0.86, h * 0.87], [w * 0.96, h], [w, h]],
      '#080b12', 'rgba(148, 255, 240, 0.45)', 'rgba(255, 148, 56, 0.36)', 0.18
    );

    // 6. Sharp basaltic glass shard monoliths framing the quarry floor
    drawFacetPoly(
      [[w * 0.27, h], [w * 0.31, h * 0.64], [w * 0.35, h * 0.49], [w * 0.38, h * 0.68], [w * 0.42, h]],
      '#0e141f', 'rgba(110, 238, 224, 0.24)', 'rgba(255, 118, 42, 0.26)', 0.12
    );
    drawFacetPoly(
      [[w * 0.58, h], [w * 0.63, h * 0.61], [w * 0.67, h * 0.44], [w * 0.71, h * 0.66], [w * 0.75, h]],
      '#0e141f', 'rgba(110, 238, 224, 0.24)', 'rgba(255, 118, 42, 0.26)', 0.12
    );

    // 7. Etched horizontal quarry bench strata lines (quarried step cuts!)
    q.save();
    for (let i = 0; i < 6; i++) {
      const sy = h * (0.2 + i * 0.115);
      q.strokeStyle = i % 2 === 0 ? 'rgba(128, 238, 226, 0.08)' : 'rgba(255, 146, 72, 0.07)';
      q.lineWidth = 1;
      q.beginPath();
      q.moveTo(0, sy);
      q.lineTo(w * (0.18 + prand() * 0.08), sy + (prand() - 0.5) * 8);
      q.moveTo(w, sy - 6);
      q.lineTo(w * (0.82 - prand() * 0.08), sy + (prand() - 0.5) * 8);
      q.stroke();
    }
    q.restore();

    // 8. Fine glittering volcanic glass micro-facets across the cliffs
    q.save();
    for (let i = 0; i < 42; i++) {
      const side = i % 2 === 0 ? prand() * 0.21 : 0.79 + prand() * 0.21;
      const sx = side * w;
      const sy = h * (0.1 + prand() * 0.8);
      const sw = 12 + prand() * 36;
      const sh = 10 + prand() * 28;
      q.fillStyle = prand() > 0.35
        ? `rgba(140, 255, 240, ${0.03 + prand() * 0.09})`
        : `rgba(255, 152, 74, ${0.03 + prand() * 0.08})`;
      q.beginPath();
      q.moveTo(sx, sy);
      q.lineTo(sx + sw, sy - sh * 0.35);
      q.lineTo(sx + sw * 0.55, sy + sh);
      q.closePath();
      q.fill();
    }
    q.restore();

    return off;
  }

  function syncCanvasResolution() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = w;
    view.h = h;
    view.dpr = dpr;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Reserve subtle breathing room for the floating top HUD & bottom hint strip
    const topPad = 70;
    const botPad = 42;
    const availH = Math.max(200, h - topPad - botPad);
    const scale = Math.min(w / WORLD_W, availH / WORLD_H);
    view.scale = scale;
    view.ox = (w - WORLD_W * scale) * 0.5;
    view.oy = topPad + (availH - WORLD_H * scale) * 0.5;

    quarryCache = buildQuarryCache(w, h);
  }
  syncCanvasResolution();
  window.addEventListener('resize', syncCanvasResolution);

  const ui = {
    hudBar: document.getElementById('hud-bar'),
    hintBanner: document.getElementById('hint-banner'),
    levelLabel: document.getElementById('level-label'),
    blastCount: document.getElementById('blast-count'),
    parLabel: document.getElementById('par-label'),
    timerValue: document.getElementById('timer-value'),
    timerPill: document.getElementById('timer-pill'),
    pressureFill: document.getElementById('pressure-fill'),
    pressureReadout: document.getElementById('pressure-readout'),
    tempPill: document.getElementById('temp-pill'),
    tempFill: document.getElementById('temp-fill'),
    tempReadout: document.getElementById('temp-readout'),
    tempState: document.getElementById('temp-state'),
    hearthsPill: document.getElementById('hearths-pill'),
    hearthsReadout: document.getElementById('hearths-readout'),
    objectiveFill: document.getElementById('objective-fill'),
    btnTutorial: document.getElementById('btn-tutorial'),
    tutorialPanel: document.getElementById('tutorial-panel'),
    btnCloseTutorial: document.getElementById('btn-close-tutorial'),
    levelSelect: document.getElementById('level-select'),
    levelTip: document.getElementById('level-tip'),
    btnRestart: document.getElementById('btn-restart'),
    btnHudNext: document.getElementById('btn-hud-next'),
    btnAudio: document.getElementById('btn-audio'),
    btnFullscreen: document.getElementById('btn-fullscreen'),
    btnTitleFullscreen: document.getElementById('btn-title-fullscreen'),
    btnPause: document.getElementById('btn-pause'),
    sandboxBar: document.getElementById('sandbox-bar'),
    btnClearSandbox: document.getElementById('btn-clear-sandbox'),
    overlayStart: document.getElementById('overlay-start'),
    overlayWin: document.getElementById('overlay-win'),
    overlayLose: document.getElementById('overlay-lose'),
    overlayPause: document.getElementById('overlay-pause'),
    loseHearths: document.getElementById('lose-hearths'),
    loseBlasts: document.getElementById('lose-blasts'),
    loseLimit: document.getElementById('lose-limit'),
    btnLoseRetry: document.getElementById('btn-lose-retry'),
    btnStart: document.getElementById('btn-start'),
    btnSandboxStart: document.getElementById('btn-sandbox-start'),
    winTitle: document.getElementById('win-title'),
    winStars: document.getElementById('win-stars'),
    winBlasts: document.getElementById('win-blasts'),
    winTime: document.getElementById('win-time'),
    winPar: document.getElementById('win-par'),
    btnReplay: document.getElementById('btn-replay'),
    btnNext: document.getElementById('btn-next'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseRestart: document.getElementById('btn-pause-restart'),
  };

  // ── Procedural Web Audio Synthesizer ───────────────────────────────────
  class ForgeAudio {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.noiseBuffer = null;
      this.lastImpactAt = 0;
      this.inhaleGain = null;
      this.inhaleFilter = null;
    }

    unlock() {
      if (!this.enabled) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.noiseBuffer = this._makeNoiseBuffer(2.0);
        this._initInhaleLoop();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setEnabled(flag) {
      this.enabled = flag;
      if (!flag && this.inhaleGain && this.ctx) {
        this.inhaleGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
    }

    _makeNoiseBuffer(duration) {
      const length = Math.floor(this.ctx.sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.06 * white) / 1.06;
        data[i] = white * 0.55 + last * 1.4;
      }
      return buffer;
    }

    _initInhaleLoop() {
      if (!this.ctx || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 260;
      filter.Q.value = 2.0;

      const gain = this.ctx.createGain();
      gain.gain.value = 0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();

      this.inhaleFilter = filter;
      this.inhaleGain = gain;
    }

    setInhaleActive(active, intensity = 0.7) {
      if (!this.enabled || !this.ctx || !this.inhaleGain) return;
      const t = this.ctx.currentTime;
      const target = active ? 0.14 * intensity : 0;
      this.inhaleGain.gain.setTargetAtTime(target, t, 0.06);
      this.inhaleFilter.frequency.setTargetAtTime(active ? 280 + intensity * 240 : 220, t, 0.08);
    }

    playBlast(power) {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const t = this.ctx.currentTime;
      const p = Math.max(0.25, Math.min(1, power));

      // Pressurized air whoosh
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(190 + p * 340, t);
      filter.frequency.exponentialRampToValueAtTime(90 + p * 120, t + 0.34);
      filter.Q.value = 0.9;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.26 + p * 0.24, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32 + p * 0.18);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.55);

      // Sub thump punch
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(120 + p * 55, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.18);

      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.18 * p, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

      osc.connect(og);
      og.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.22);
    }

    playImpact(speed, metallic = false) {
      if (!this.enabled || !this.ctx) return;
      const now = performance.now();
      if (speed < 85 || now - this.lastImpactAt < 38) return;
      this.lastImpactAt = now;

      const t = this.ctx.currentTime;
      const vol = Math.min(0.22, ((speed - 70) / 560) * 0.22);

      const osc = this.ctx.createOscillator();
      osc.type = metallic ? 'triangle' : 'sine';
      const baseFreq = metallic ? 240 + Math.random() * 140 : 95 + Math.random() * 45;
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, t + (metallic ? 0.14 : 0.09));

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (metallic ? 0.15 : 0.1));

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    }

    playChime(pitchFactor = 1) {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime;
      const base = 523.25 * pitchFactor;
      [1, 2.01].forEach((mult, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(base * mult, t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(i === 0 ? 0.18 : 0.06, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + (i === 0 ? 0.55 : 0.28));
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.6);
      });
    }

    playBreak() {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, t);
      filter.frequency.exponentialRampToValueAtTime(220, t + 0.35);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

      src.connect(filter);
      filter.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.4);
    }

    playBoom() {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const t = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.45);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.28, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(og);
      og.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(110, t + 0.55);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.36, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
      src.connect(f);
      f.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.62);
    }

    playGateOpen() {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(84, t);
      osc.frequency.linearRampToValueAtTime(142, t + 0.35);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 340;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(f);
      f.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.45);
    }

    playSizzle() {
      if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 1800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      src.connect(f);
      f.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + 0.45);
    }

    playWin() {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime;
      const notes = [392.0, 493.88, 587.33, 783.99];
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t + i * 0.085);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, t + i * 0.085);
        g.gain.linearRampToValueAtTime(0.15, t + i * 0.085 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.085 + 0.72);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(t + i * 0.085);
        osc.stop(t + i * 0.085 + 0.78);
      });
    }
  }

  const audio = new ForgeAudio();

  // ── Math Helpers ───────────────────────────────────────────────────────
  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  const rand = (min, max) => min + Math.random() * (max - min);

  function closestPointOnOBB(px, py, bx, by, bw, bh, angle) {
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const dx = px - bx;
    const dy = py - by;
    const localX = dx * cos - dy * sin;
    const localY = dx * sin + dy * cos;

    const hw = bw * 0.5;
    const hh = bh * 0.5;
    const cx = clamp(localX, -hw, hw);
    const cy = clamp(localY, -hh, hh);

    const wCos = Math.cos(angle);
    const wSin = Math.sin(angle);
    return {
      x: bx + cx * wCos - cy * wSin,
      y: by + cx * wSin + cy * wCos,
      localX,
      localY,
      cx,
      cy,
      inside: Math.abs(localX) <= hw && Math.abs(localY) <= hh,
    };
  }

  function getOBBCorners(x, y, w, h, angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hw = w * 0.5;
    const hh = h * 0.5;
    return [
      { x: x + (-hw * cos - -hh * sin), y: y + (-hw * sin + -hh * cos) },
      { x: x + (hw * cos - -hh * sin), y: y + (hw * sin + -hh * cos) },
      { x: x + (hw * cos - hh * sin), y: y + (hw * sin + hh * cos) },
      { x: x + (-hw * cos - hh * sin), y: y + (-hw * sin + hh * cos) },
    ];
  }

  // ── Level Definitions ──────────────────────────────────────────────────
  const LEVELS = [
    {
      name: 'First Spark',
      par: 4,
      tip: 'Press E or click the 2 Air Bladders to heat both linked Hearths, then guide the Ember Core to the Crucible!',
      sandbox: false,
      core: { x: 185, y: 444 },
      crucible: { x: 995, y: 426 },
      platforms: [
        { x: 175, y: 500, w: 300, h: 48, angle: 0, kind: 'basalt' },
        { x: 495, y: 468, w: 220, h: 28, angle: -0.14, kind: 'iron' },
        { x: 980, y: 480, w: 320, h: 48, angle: 0, kind: 'basalt' },
        { x: 1148, y: 360, w: 28, h: 220, angle: 0, kind: 'basalt' },
        { x: 298, y: 446, w: 26, h: 54, angle: 0.08, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      bumpers: [
        { x: 675, y: 270, r: 28, pitch: 1.0 },
        { x: 855, y: 235, r: 22, pitch: 1.25 },
      ],
      crates: [
        { x: 890, y: 432, w: 40, h: 40, angle: 0 },
      ],
      bombs: [],
      pendulums: [],
      levers: [],
      vents: [],
      plates: [],
      bladders: [
        { x: 128, y: 458, angle: -0.18, range: 360, force: 980 },
        { x: 468, y: 440, angle: -0.22, range: 380, force: 980 },
      ],
      hearths: [
        { x: 995, y: 456, w: 76, temp: 520, targetTemp: 740, airFactor: 1.0, coolRate: 0.06, isMain: true, flickerPhase: 0 },
        { x: 84, y: 472, w: 50, temp: 490, targetTemp: 700, airFactor: 0.92, coolRate: 0.058, isMain: false, flickerPhase: 1.6 },
      ],
      hints: [
        { x: 185, y: 360, text: '1. WASD / Arrows to move' },
        { x: 145, y: 392, text: '2. Press E or Click Air Bladders' },
        { x: 500, y: 385, text: '3. Pump 2nd Bladder to stoke both Hearths' },
        { x: 995, y: 325, text: '4. Deliver Ember Core → Crucible' },
      ],
    },
    {
      name: 'The See-Saw Bridge',
      par: 4,
      tip: 'Roll onto the iron lever and blast the counterweight crate — or launch off the ramp!',
      sandbox: false,
      core: { x: 140, y: 350 },
      crucible: { x: 1005, y: 342 },
      platforms: [
        { x: 160, y: 406, w: 270, h: 44, angle: 0, kind: 'basalt' },
        { x: 1005, y: 396, w: 290, h: 44, angle: 0, kind: 'basalt' },
        { x: 1152, y: 270, w: 26, h: 220, angle: 0, kind: 'basalt' },
        { x: 560, y: 585, w: 130, h: 150, angle: 0, kind: 'basalt' },
        { x: 905, y: 344, w: 30, h: 56, angle: 0.08, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      levers: [
        { px: 560, py: 492, w: 350, h: 22, angle: -0.14, minAngle: -0.46, maxAngle: 0.46, spring: 1.8 },
      ],
      crates: [
        { x: 682, y: 435, w: 46, h: 46, angle: -0.14 },
        { x: 682, y: 386, w: 36, h: 36, angle: -0.14 },
      ],
      bumpers: [
        { x: 830, y: 235, r: 25, pitch: 1.12 },
        { x: 430, y: 195, r: 22, pitch: 0.92 },
      ],
      bombs: [],
      pendulums: [],
      vents: [
        { x: 825, y: 525, w: 105, h: 265, strength: 490 },
      ],
      plates: [],
      bladders: [
        { x: 244, y: 366, angle: -0.18, range: 320, force: 940 },
        { x: 560, y: 468, angle: -0.32, range: 350, force: 980 },
        { x: 825, y: 626, angle: -1.57, range: 390, force: 1040 },
      ],
      hearths: [
        { x: 1005, y: 372, w: 76, temp: 540, targetTemp: 760, airFactor: 1.0, coolRate: 0.062, isMain: true, flickerPhase: 0 },
        { x: 825, y: 644, w: 58, temp: 580, targetTemp: 720, airFactor: 0.9, coolRate: 0.056, isMain: false, flickerPhase: 1.4 },
        { x: 112, y: 378, w: 48, temp: 490, targetTemp: 700, airFactor: 0.86, coolRate: 0.064, isMain: false, flickerPhase: 2.8 },
      ],
      fogStart: 0.16,
      cleavagePlanes: [
        { x: 395, y: 318, w: 22, h: 120, cycle: 7.5, timer: 2.0 },
        { x: 645, y: 310, w: 22, h: 115, cycle: 8.5, timer: 4.8 },
        { x: 870, y: 295, w: 22, h: 110, cycle: 9.2, timer: 6.4 },
      ],
    },
    {
      name: 'Iron Pendulum',
      par: 4,
      tip: 'Blast the hanging wrecking ball into the cracked basalt wall — watch the brimstone ignite!',
      sandbox: false,
      core: { x: 135, y: 454 },
      crucible: { x: 1020, y: 416 },
      platforms: [
        { x: 380, y: 510, w: 690, h: 46, angle: 0, kind: 'basalt' },
        { x: 660, y: 392, w: 40, h: 186, angle: 0, kind: 'breakable', hp: 2, maxHp: 2 },
        { x: 775, y: 496, w: 120, h: 24, angle: -0.22, kind: 'iron' },
        { x: 1010, y: 470, w: 280, h: 46, angle: 0, kind: 'basalt' },
        { x: 1152, y: 345, w: 26, h: 230, angle: 0, kind: 'basalt' },
        { x: 902, y: 420, w: 30, h: 54, angle: -0.06, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      pendulums: [
        { ax: 515, ay: 98, length: 300, r: 34, angle: -0.32 },
      ],
      bombs: [
        { x: 598, y: 463 },
      ],
      crates: [
        { x: 325, y: 462, w: 44, h: 44, angle: 0 },
      ],
      bumpers: [
        { x: 840, y: 270, r: 24, pitch: 1.33 },
      ],
      levers: [],
      vents: [],
      plates: [],
      bladders: [
        { x: 388, y: 469, angle: -0.28, range: 350, force: 1060 },
      ],
    },
    {
      name: 'Thermal Shaft',
      par: 5,
      tip: 'Ride the glowing magma updrafts upward and bounce off the crystal chimes!',
      sandbox: false,
      core: { x: 155, y: 506 },
      crucible: { x: 1045, y: 214 },
      platforms: [
        { x: 205, y: 562, w: 320, h: 46, angle: 0, kind: 'basalt' },
        { x: 605, y: 490, w: 36, h: 310, angle: 0, kind: 'basalt' },
        { x: 715, y: 345, w: 190, h: 30, angle: 0, kind: 'iron' },
        { x: 1045, y: 268, w: 240, h: 40, angle: 0, kind: 'basalt' },
        { x: 1166, y: 150, w: 26, h: 220, angle: 0, kind: 'basalt' },
        { x: 780, y: 300, w: 30, h: 58, angle: 0.12, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      vents: [
        { x: 460, y: 400, w: 150, h: 520, strength: 1080 },
        { x: 895, y: 420, w: 120, h: 470, strength: 980 },
      ],
      bumpers: [
        { x: 520, y: 168, r: 28, pitch: 1.05 },
        { x: 755, y: 145, r: 24, pitch: 1.25 },
        { x: 350, y: 280, r: 20, pitch: 0.9 },
      ],
      crates: [
        { x: 675, y: 308, w: 38, h: 38, angle: 0 },
      ],
      bombs: [],
      pendulums: [],
      levers: [],
      plates: [],
      bladders: [
        { x: 278, y: 521, angle: -1.08, range: 360, force: 1040 },
        { x: 642, y: 312, angle: -0.45, range: 370, force: 1020 },
      ],
    },
    {
      name: 'The Crucible Vault',
      par: 5,
      tip: 'Blast the crate off the upper shelf onto the glowing plate to unlock the iron vault gate!',
      sandbox: false,
      core: { x: 145, y: 486 },
      crucible: { x: 1055, y: 486 },
      platforms: [
        { x: 590, y: 540, w: 1140, h: 44, angle: 0, kind: 'basalt' },
        { x: 1168, y: 410, w: 26, h: 240, angle: 0, kind: 'basalt' },
        // Upper shelf holding the counterweight crate and brimstone bomb
        { x: 495, y: 286, w: 280, h: 30, angle: 0, kind: 'iron' },
        // Vault wall cap & sliding iron gate
        { x: 905, y: 220, w: 40, h: 175, angle: 0, kind: 'basalt' },
        {
          x: 905, y: 412, w: 30, h: 214, angle: 0,
          kind: 'gate', gateId: 'vault', closedY: 412, openY: 232,
        },
        // Small deflecting stop to hold the dropped crate on the pressure plate
        { x: 762, y: 500, w: 22, h: 40, angle: 0, kind: 'iron' },
        { x: 605, y: 241, w: 32, h: 58, angle: -0.1, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      plates: [
        { x: 645, y: 511, w: 120, h: 14, gateId: 'vault', pressed: false },
      ],
      crates: [
        { x: 445, y: 242, w: 50, h: 50, angle: 0 },
      ],
      bombs: [
        { x: 560, y: 247 },
      ],
      pendulums: [
        { ax: 325, ay: 65, length: 220, r: 28, angle: -0.45 },
      ],
      bumpers: [
        { x: 765, y: 185, r: 25, pitch: 1.18 },
      ],
      levers: [],
      vents: [],
      bladders: [
        { x: 380, y: 253, angle: 0.04, range: 310, force: 920 },
        { x: 248, y: 500, angle: -0.08, range: 390, force: 980 },
      ],
    },
    {
      name: 'Forge Sandbox',
      par: null,
      tip: 'Pick an object from the top bar to spawn it, or select Bellows to blast everything around!',
      sandbox: true,
      core: { x: 220, y: 465 },
      crucible: { x: 1035, y: 466 },
      platforms: [
        { x: 230, y: 520, w: 350, h: 44, angle: 0, kind: 'basalt' },
        { x: 1020, y: 520, w: 310, h: 44, angle: 0, kind: 'basalt' },
        { x: 615, y: 590, w: 120, h: 140, angle: 0, kind: 'basalt' },
        { x: 285, y: 270, w: 190, h: 26, angle: 0.16, kind: 'iron' },
        { x: 925, y: 250, w: 190, h: 26, angle: -0.16, kind: 'iron' },
        { x: 112, y: 468, w: 32, h: 60, angle: -0.08, kind: 'glass', hp: 1, maxHp: 1 },
        { x: 904, y: 468, w: 32, h: 60, angle: 0.08, kind: 'glass', hp: 1, maxHp: 1 },
      ],
      levers: [
        { px: 615, py: 495, w: 340, h: 22, angle: 0, minAngle: -0.48, maxAngle: 0.48, spring: 1.5 },
      ],
      pendulums: [
        { ax: 615, ay: 60, length: 230, r: 30, angle: 0.35 },
      ],
      vents: [
        { x: 455, y: 420, w: 110, h: 460, strength: 880 },
      ],
      bumpers: [
        { x: 485, y: 185, r: 24, pitch: 0.95 },
        { x: 755, y: 185, r: 24, pitch: 1.25 },
        { x: 830, y: 390, r: 22, pitch: 1.4 },
      ],
      crates: [
        { x: 280, y: 225, w: 42, h: 42, angle: 0.16 },
        { x: 930, y: 205, w: 42, h: 42, angle: -0.16 },
        { x: 615, y: 445, w: 46, h: 46, angle: 0 },
      ],
      bombs: [
        { x: 350, y: 472 },
      ],
      plates: [],
      bladders: [
        { x: 185, y: 480, angle: -0.42, range: 360, force: 980 },
        { x: 745, y: 480, angle: -1.57, range: 380, force: 1040 },
      ],
    },
  ];

  // ── Cached Procedural Stone Pattern ────────────────────────────────────
  function createStonePattern(base, speckLight, speckDark) {
    const off = document.createElement('canvas');
    off.width = 64;
    off.height = 64;
    const octx = off.getContext('2d');
    octx.fillStyle = base;
    octx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * 64;
      const y = Math.random() * 64;
      const s = 1 + Math.random() * 2.5;
      octx.fillStyle = Math.random() > 0.5 ? speckLight : speckDark;
      octx.fillRect(x, y, s, s);
    }
    octx.strokeStyle = 'rgba(0,0,0,0.22)';
    octx.lineWidth = 1;
    octx.beginPath();
    octx.moveTo(0, 22);
    octx.lineTo(64, 22);
    octx.moveTo(0, 50);
    octx.lineTo(64, 50);
    octx.moveTo(28, 0);
    octx.lineTo(28, 22);
    octx.moveTo(48, 22);
    octx.lineTo(48, 50);
    octx.moveTo(14, 50);
    octx.lineTo(14, 64);
    octx.stroke();
    return ctx.createPattern(off, 'repeat');
  }

  const basaltPattern = createStonePattern('#2b2330', 'rgba(255,210,180,0.06)', 'rgba(0,0,0,0.34)');
  const ironPattern = createStonePattern('#3b3e48', 'rgba(210,230,255,0.08)', 'rgba(0,0,0,0.3)');
  const crackedPattern = createStonePattern('#442c28', 'rgba(255,140,60,0.12)', 'rgba(0,0,0,0.4)');

  // ── Game State ─────────────────────────────────────────────────────────
  const state = {
    mode: 'title', // 'title' | 'playing' | 'paused' | 'win'
    levelIdx: 0,
    blasts: 0,
    elapsed: 0,
    timeLeft: 75,
    timeLimit: 75,
    fogDensity: 0.08,
    fogBanks: [],
    cleavagePlanes: [],
    time: 0,
    shake: 0,
    respawnTimer: 0,
    winHoldTimer: 0,
    spawnMode: 'none',

    circles: [],
    boxes: [],
    platforms: [],
    levers: [],
    pendulums: [],
    bumpers: [],
    vents: [],
    plates: [],
    airBladders: [],
    pipePulses: [],
    vitricBellows: null,
    forgeAirflow: 0.2,
    hearths: [],
    particles: [],
    shockwaves: [],
    debris: [],
    floatTexts: [],
    ambientEmbers: [],
    lavaBubbles: [],
    crucible: null,
    coreRef: null,
    player: null,

    // Input & Bellows
    pointer: { x: 400, y: 350, down: false, rightDown: false, inside: false },
    charge: { active: false, startX: 0, startY: 0, time: 0, dirX: 1, dirY: 0, isDirectional: false },
    keys: {
      shift: false,
      left: false,
      right: false,
      up: false,
      down: false,
    },
    bellowsAnim: { x: 400, y: 350, angle: 0, recoil: 0, open: 1 },
  };

  // Pre-seed ambient volcanic embers
  for (let i = 0; i < 42; i++) {
    state.ambientEmbers.push({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      vx: rand(-14, 14),
      vy: rand(-48, -14),
      r: rand(1, 2.8),
      alpha: rand(0.25, 0.8),
      phase: rand(0, Math.PI * 2),
    });
  }

  for (let i = 0; i < 12; i++) {
    state.lavaBubbles.push({
      x: rand(24, WORLD_W - 24),
      r: rand(5, 13),
      t: rand(0, Math.PI * 2),
      speed: rand(1.1, 2.4),
    });
  }

  // ── Populate Level Selector ────────────────────────────────────────────
  LEVELS.forEach((lvl, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = lvl.sandbox ? `Sandbox · ${lvl.name}` : `Level ${idx + 1} · ${lvl.name}`;
    ui.levelSelect.appendChild(opt);
  });

  // ── Entity Factories ───────────────────────────────────────────────────
  function makeOrb(x, y, extra = false) {
    return {
      x, y, vx: 0, vy: 0,
      r: 22,
      mass: 2.0, invMass: 0.5,
      restitution: 0.58,
      friction: 0.992,
      angle: 0, angVel: 0,
      type: 'orb',
      heat: 1.0,
      alive: true,
      extra,
      trail: [],
    };
  }

  function makeBomb(x, y, extra = false) {
    return {
      x, y, vx: 0, vy: 0,
      r: 20,
      mass: 1.6, invMass: 1 / 1.6,
      restitution: 0.45,
      friction: 0.988,
      angle: 0, angVel: 0,
      type: 'bomb',
      heat: 0.6,
      fuse: -1, // >= 0 counts down to detonation
      alive: true,
      extra,
      trail: [],
    };
  }

  function makeCrate(x, y, w = 44, h = 44, angle = 0, extra = false) {
    const area = (w * h) / 1600;
    const mass = 2.6 * area;
    const inertia = (mass * (w * w + h * h)) / 12;
    return {
      x, y, vx: 0, vy: 0,
      w, h,
      angle, angVel: 0,
      mass, invMass: 1 / mass,
      inertia, invInertia: 1 / inertia,
      restitution: 0.25,
      friction: 0.42,
      alive: true,
      extra,
    };
  }

  function loadLevel(idx, keepMode = false) {
    const safeIdx = clamp(idx, 0, LEVELS.length - 1);
    const def = LEVELS[safeIdx];
    state.levelIdx = safeIdx;
    state.blasts = 0;
    state.elapsed = 0;
    state.timeLimit = def.sandbox ? 0 : (safeIdx === 0 ? 75 : 90);
    state.timeLeft = state.timeLimit;
    state.fogDensity = def.fogStart ?? (def.sandbox ? 0.05 : 0.08);
    state.fogBanks = Array.from({ length: 14 }, (_, i) => ({
      x: rand(-200, WORLD_W + 200),
      y: rand(60, LAVA_Y - 40),
      rx: rand(170, 320),
      ry: rand(55, 115),
      speed: rand(14, 34) * (i % 2 === 0 ? 1 : -1),
      alpha: rand(0.14, 0.28),
      phase: rand(0, Math.PI * 2),
    }));
    state.respawnTimer = 0;
    state.winHoldTimer = 0;
    state.charge.active = false;
    state.charge.time = 0;

    state.circles = [];
    state.boxes = [];
    state.platforms = def.platforms.map((p) => ({
      ...p,
      alive: true,
      hp: p.hp ?? 999,
      maxHp: p.maxHp ?? 999,
      flash: 0,
      openProgress: 0,
      wasOpen: false,
    }));
    state.levers = def.levers.map((l) => ({
      ...l,
      angVel: 0,
      inertia: 18000,
    }));
    state.pendulums = def.pendulums.map((p) => {
      const bx = p.ax + Math.sin(p.angle) * p.length;
      const by = p.ay + Math.cos(p.angle) * p.length;
      const bob = {
        x: bx, y: by, vx: 0, vy: 0,
        r: p.r,
        mass: 5.5, invMass: 1 / 5.5,
        restitution: 0.72,
        friction: 0.996,
        angle: 0, angVel: 0,
        type: 'pendulum',
        heat: 0.3,
        alive: true,
        trail: [],
      };
      state.circles.push(bob);
      return { ax: p.ax, ay: p.ay, length: p.length, bob };
    });
    state.bumpers = def.bumpers.map((b) => ({ ...b, flash: 0 }));
    state.vents = def.vents.map((v) => ({ ...v }));
    state.plates = def.plates.map((p) => ({ ...p, pressed: false, pressAnim: 0 }));
    state.vitricBellows = {
      x: Math.min(WORLD_W - 76, def.crucible.x + 86),
      y: def.crucible.y + 8,
      pumpPhase: 0,
      surge: 0,
      tankPressure: 108,  // kPa (slightly above atmospheric 101.3 kPa baseline)
      airflowLs: 21,      // Torricelli orifice airflow L/s
    };
    state.airBladders = (def.bladders || []).map((bl) => makeAirBladder(bl, false));
    state.pipePulses = [];
    state.forgeAirflow = 0.2;
    state.particles = [];
    state.shockwaves = [];
    state.debris = [];
    state.floatTexts = [];

    const core = makeOrb(def.core.x, def.core.y, false);
    state.coreRef = core;
    state.circles.push(core);

    // Spawn the 2D Forge Keeper character cleanly behind the Ember Core
    const px = Math.max(48, def.core.x - 68);
    const py = def.core.y - 6;
    state.player = makePlayer(px, py);

    def.crates.forEach((c) => state.boxes.push(makeCrate(c.x, c.y, c.w, c.h, c.angle, false)));
    def.bombs.forEach((b) => state.circles.push(makeBomb(b.x, b.y, false)));

    state.crucible = {
      x: def.crucible.x,
      y: def.crucible.y,
      w: 88,
      h: 46,
      glow: 0,
    };

    // Create connected Forge Hearths linked through the Vitric Edge Bellows assembly
    if (Array.isArray(def.hearths) && def.hearths.length > 0) {
      state.hearths = def.hearths.map((h) => ({ ...h, met: false }));
    } else {
      state.hearths = [
        {
          x: def.crucible.x,
          y: def.crucible.y + 30,
          w: 76,
          temp: 520,
          targetTemp: 760,
          met: false,
          airFactor: 1.0,
          coolRate: 0.064,
          isMain: true,
          flickerPhase: 0,
        },
      ];
      // Add secondary vent-side forge hearths for levels with magma updraft vents
      def.vents.forEach((v, i) => {
        state.hearths.push({
          x: v.x,
          y: LAVA_Y - 12,
          w: Math.min(82, v.w * 0.68),
          temp: 640,
          targetTemp: 720,
          met: false,
          airFactor: 0.88,
          coolRate: 0.055,
          isMain: false,
          flickerPhase: i * 1.9 + 0.7,
        });
      });
      // Also place a hearth brazier on the starting ledge if clear of the player/core
      if (state.airBladders.length > 0) {
        const b0 = state.airBladders[0];
        const hx = clamp(b0.x - 42, 54, WORLD_W - 80);
        if (Math.abs(hx - def.crucible.x) > 180) {
          state.hearths.push({
            x: hx,
            y: b0.y + 18,
            w: 44,
            temp: 460,
            targetTemp: 700,
            met: false,
            airFactor: 0.82,
            coolRate: 0.068,
            isMain: false,
            flickerPhase: 2.6,
          });
        }
      }
    }
    state.linkedHearthsMet = 0;
    state.allHearthsLinked = false;
    state.hearthHoldTimer = 0;

    // Periodic shattering glass cleavage planes (crack → shatter → temp shard obstacle)
    if (Array.isArray(def.cleavagePlanes) && def.cleavagePlanes.length > 0) {
      state.cleavagePlanes = def.cleavagePlanes.map((cp) => ({
        ...cp,
        phase: 'idle',
        obstacleTimer: 0,
        obstacleRef: null,
      }));
    } else {
      state.cleavagePlanes = def.sandbox ? [] : [
        {
          x: clamp(def.core.x + 210, 260, WORLD_W - 280),
          y: clamp(def.core.y - 40, 180, 440),
          w: 22,
          h: 120,
          cycle: 9.0,
          timer: 2.5,
          phase: 'idle', // 'idle' | 'cracking' | 'shattered'
          obstacleTimer: 0,
          obstacleRef: null,
        },
        {
          x: clamp(def.crucible.x - 190, 320, WORLD_W - 220),
          y: clamp(def.crucible.y - 60, 160, 430),
          w: 22,
          h: 110,
          cycle: 10.5,
          timer: 6.2,
          phase: 'idle',
          obstacleTimer: 0,
          obstacleRef: null,
        },
      ];
    }

    // UI sync
    ui.levelSelect.value = String(safeIdx);
    ui.levelLabel.textContent = def.sandbox ? `Sandbox · ${def.name}` : `Level ${safeIdx + 1} · ${def.name}`;
    ui.blastCount.textContent = '0';
    ui.parLabel.textContent = def.par ? `/ ${def.par}` : '∞';
    ui.timerValue.textContent = '0.0s';
    ui.levelTip.textContent = def.tip;
    ui.pressureFill.style.width = '0%';
    ui.sandboxBar.classList.toggle('hidden', !def.sandbox);

    if (!def.sandbox) {
      setSpawnMode('none');
    }

    if (!keepMode) {
      state.mode = 'playing';
      ui.overlayStart.classList.add('hidden');
      ui.overlayWin.classList.add('hidden');
      ui.overlayLose?.classList.add('hidden');
      ui.overlayPause.classList.add('hidden');
      ui.hudBar.classList.remove('is-title-hidden');
      ui.hintBanner.classList.remove('is-title-hidden');
      if (ui.tutorialPanel) {
        const showGuide = safeIdx === 0;
        ui.tutorialPanel.classList.toggle('hidden', !showGuide);
        ui.btnTutorial?.setAttribute('aria-pressed', String(showGuide));
      }
    }
  }

  function setSpawnMode(mode) {
    state.spawnMode = mode;
    ui.sandboxBar.querySelectorAll('.spawn-btn[data-spawn]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.spawn === mode);
    });
  }

  // ── Particles, Shockwaves & Debris ─────────────────────────────────────
  function spawnParticles(x, y, count, opts = {}) {
    const {
      speedMin = 40, speedMax = 220,
      angleMin = 0, angleMax = Math.PI * 2,
      lifeMin = 0.25, lifeMax = 0.7,
      sizeMin = 2, sizeMax = 5,
      colors = ['#ff9b42', '#ffd473', '#ff5219'],
      gravity = 240,
      drag = 0.96,
    } = opts;

    for (let i = 0; i < count; i++) {
      const a = rand(angleMin, angleMax);
      const sp = rand(speedMin, speedMax);
      state.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: rand(lifeMin, lifeMax),
        maxLife: 1,
        r: rand(sizeMin, sizeMax),
        color: colors[Math.floor(Math.random() * colors.length)],
        gravity,
        drag,
      });
      state.particles[state.particles.length - 1].maxLife = state.particles[state.particles.length - 1].life;
    }
  }

  function spawnShockwave(x, y, maxR, color = 'rgba(255, 196, 110, 0.85)', width = 5, duration = 0.36) {
    state.shockwaves.push({ x, y, r: 10, maxR, color, width, life: duration, maxLife: duration });
  }

  function spawnFloatText(x, y, text, color = '#ffd47a') {
    state.floatTexts.push({ x, y, vy: -52, text, color, life: 0.95, maxLife: 0.95 });
  }

  function shatterPlatform(p) {
    p.alive = false;
    const isGlass = p.kind === 'glass';
    state.shake = Math.max(state.shake, isGlass ? 7 : 11);
    if (isGlass) {
      audio.playChime(1.42);
      audio.playBreak();
      spawnShockwave(p.x, p.y, 96, 'rgba(92, 252, 232, 0.92)', 4, 0.28);
      spawnParticles(p.x, p.y, 26, {
        speedMin: 110, speedMax: 360,
        colors: ['#bafff4', '#4cf2d6', '#1e7874', '#ffffff'],
        sizeMin: 2.5, sizeMax: 6,
        lifeMin: 0.35, lifeMax: 0.85,
        gravity: 460,
      });
    } else {
      audio.playBreak();
      spawnShockwave(p.x, p.y, 120, 'rgba(255, 130, 50, 0.8)', 6, 0.3);
      spawnParticles(p.x, p.y, 28, {
        speedMin: 80, speedMax: 340,
        colors: ['#ff8a36', '#c95c2b', '#6d4a40', '#ffd07d'],
        sizeMin: 3, sizeMax: 7,
        lifeMin: 0.4, lifeMax: 0.9,
        gravity: 520,
      });
    }

    const cols = Math.max(2, Math.round(p.w / 20));
    const rows = Math.max(3, Math.round(p.h / 26));
    for (let ix = 0; ix < cols; ix++) {
      for (let iy = 0; iy < rows; iy++) {
        const dx = (ix + 0.5) / cols - 0.5;
        const dy = (iy + 0.5) / rows - 0.5;
        state.debris.push({
          x: p.x + dx * p.w,
          y: p.y + dy * p.h,
          vx: dx * 340 + rand(-140, 140),
          vy: dy * 190 + rand(-240, -30),
          w: isGlass ? rand(8, 16) : rand(12, 20),
          h: isGlass ? rand(10, 22) : rand(10, 18),
          angle: rand(0, Math.PI * 2),
          angVel: rand(-11, 11),
          life: rand(0.95, 1.7),
          color: isGlass
            ? (Math.random() > 0.35 ? '#4cf2d6' : '#19353c')
            : (Math.random() > 0.35 ? '#4c3430' : '#ff7b29'),
          diamond: isGlass,
        });
      }
    }
  }

  function detonateBomb(bomb) {
    if (!bomb.alive) return;
    bomb.alive = false;
    audio.playBoom();
    state.shake = Math.max(state.shake, 16);
    const blastR = 230;
    const blastF = 980;

    spawnShockwave(bomb.x, bomb.y, blastR, 'rgba(255, 165, 65, 0.95)', 10, 0.42);
    spawnShockwave(bomb.x, bomb.y, blastR * 0.65, 'rgba(255, 244, 200, 0.95)', 5, 0.25);
    spawnParticles(bomb.x, bomb.y, 44, {
      speedMin: 120, speedMax: 520,
      colors: ['#fff2be', '#ffae3b', '#ff5414', '#402620'],
      sizeMin: 3, sizeMax: 8,
      lifeMin: 0.35, lifeMax: 0.95,
      gravity: 340,
    });
    spawnFloatText(bomb.x, bomb.y - 26, 'BOOM!', '#ffbf5e');

    // Impulse circles
    for (const c of state.circles) {
      if (!c.alive || c === bomb) continue;
      const dx = c.x - bomb.x;
      const dy = c.y - bomb.y;
      const d = Math.hypot(dx, dy);
      if (d < blastR && d > 0.001) {
        const falloff = 1 - d / blastR;
        const j = blastF * falloff * falloff;
        c.vx += (dx / d) * j * c.invMass * 1.4;
        c.vy += (dy / d) * j * c.invMass * 1.4 - 90 * falloff;
        c.heat = Math.min(1.5, c.heat + falloff);
        if (c.type === 'bomb' && c.fuse < 0) c.fuse = 0.22;
      }
    }

    // Impulse crates
    for (const b of state.boxes) {
      if (!b.alive) continue;
      const dx = b.x - bomb.x;
      const dy = b.y - bomb.y;
      const d = Math.hypot(dx, dy);
      if (d < blastR && d > 0.001) {
        const falloff = 1 - d / blastR;
        const j = blastF * falloff * 1.25;
        b.vx += (dx / d) * j * b.invMass;
        b.vy += (dy / d) * j * b.invMass - 140 * falloff;
        b.angVel += ((Math.random() - 0.5) * 8 + (dx > 0 ? 3 : -3)) * falloff;
      }
    }

    // Shatter nearby breakable walls & volcanic glass rocks
    for (const p of state.platforms) {
      if (!p.alive || (p.kind !== 'breakable' && p.kind !== 'glass')) continue;
      const cp = closestPointOnOBB(bomb.x, bomb.y, p.x, p.y, p.w, p.h, p.angle);
      if (dist(bomb.x, bomb.y, cp.x, cp.y) < blastR * 0.85) {
        shatterPlatform(p);
      }
    }

    // Knockback impulse on the Forge Keeper player
    if (state.player) {
      const pl = state.player;
      const dx = pl.x - bomb.x;
      const dy = pl.y - bomb.y;
      const d = Math.hypot(dx, dy);
      if (d < blastR && d > 0.001) {
        const falloff = 1 - d / blastR;
        pl.vx += (dx / d) * 540 * falloff;
        pl.vy += (dy / d) * 480 * falloff - 180 * falloff;
        pl.grounded = false;
        pl.squashX = 0.78;
        pl.squashY = 1.25;
      }
    }
  }

  // ── Bellows Blast & Inhale Actions ─────────────────────────────────────
  function executeBlast() {
    const ch = state.charge;
    const power = clamp(0.28 + (ch.time / MAX_CHARGE_TIME) * 0.72, 0.28, 1);
    const overpressure = 1 + Math.max(0, state.forgeAirflow - 0.3) * 0.35;
    const radius = lerp(175, MAX_BLAST_RADIUS, power);
    const force = lerp(420, MAX_BLAST_FORCE, power) * overpressure;

    audio.playBlast(power);
    state.blasts += 1;
    ui.blastCount.textContent = String(state.blasts);
    state.shake = Math.max(state.shake, 3 + power * 8);
    state.bellowsAnim.recoil = 1.0;

    if (ch.isDirectional) {
      // Directional air cone blast along (dirX, dirY)
      const ox = ch.startX;
      const oy = ch.startY;
      const angle = Math.atan2(ch.dirY, ch.dirX);
      spawnShockwave(ox + ch.dirX * 26, oy + ch.dirY * 26, radius * 0.55, 'rgba(255, 224, 165, 0.78)', 5, 0.28);
      spawnParticles(ox + ch.dirX * 16, oy + ch.dirY * 16, Math.round(14 + power * 18), {
        speedMin: 220 + power * 140,
        speedMax: 480 + power * 280,
        angleMin: angle - 0.38,
        angleMax: angle + 0.38,
        colors: ['#fff2cf', '#ffc46e', '#ff822e', '#d6f5ff'],
        sizeMin: 2.5, sizeMax: 5.5,
        lifeMin: 0.22, lifeMax: 0.48,
        gravity: 40,
        drag: 0.94,
      });

      const applyCone = (obj, isBox) => {
        const dx = obj.x - ox;
        const dy = obj.y - oy;
        const d = Math.hypot(dx, dy);
        if (d > radius * 1.18) return;
        const forward = dx * ch.dirX + dy * ch.dirY;
        if (forward < -36) return;
        const perp = Math.abs(-dx * ch.dirY + dy * ch.dirX);
        const coneHalf = 36 + Math.max(0, forward) * 0.52;
        if (perp > coneHalf) return;

        const falloff = clamp(1 - d / (radius * 1.2), 0.15, 1);
        const imp = force * falloff * (isBox ? 1.1 : 1.0);
        obj.vx += ch.dirX * imp * obj.invMass * 1.18;
        obj.vy += ch.dirY * imp * obj.invMass * 1.18;
        if (isBox) {
          obj.angVel += ((dy * ch.dirX - dx * ch.dirY) * 0.008) * falloff;
        }
      };

      state.circles.forEach((c) => { if (c.alive) applyCone(c, false); });
      state.boxes.forEach((b) => { if (b.alive) applyCone(b, true); });

      // Push levers inside cone
      for (const l of state.levers) {
        for (const side of [-0.75, 0.75]) {
          const sx = l.px + Math.cos(l.angle) * l.w * 0.5 * side;
          const sy = l.py + Math.sin(l.angle) * l.w * 0.5 * side;
          const dx = sx - ox;
          const dy = sy - oy;
          const d = Math.hypot(dx, dy);
          if (d < radius && dx * ch.dirX + dy * ch.dirY > -20) {
            const rx = sx - l.px;
            const ry = sy - l.py;
            const torque = rx * ch.dirY - ry * ch.dirX;
            l.angVel += (torque * force * 0.015 * (1 - d / radius)) / l.inertia;
          }
        }
      }
    } else {
      // Radial pressure pulse centered at click point
      const ox = ch.startX;
      const oy = ch.startY;
      spawnShockwave(ox, oy, radius * 0.85, 'rgba(255, 208, 128, 0.9)', 7, 0.34);
      spawnShockwave(ox, oy, radius * 0.45, 'rgba(255, 250, 225, 0.9)', 3, 0.2);
      spawnParticles(ox, oy, Math.round(16 + power * 20), {
        speedMin: 180 + power * 120,
        speedMax: 420 + power * 220,
        colors: ['#fff2cf', '#ffc062', '#ff7b29', '#a6f4e4'],
        sizeMin: 2, sizeMax: 5,
        lifeMin: 0.2, lifeMax: 0.5,
        gravity: 30,
        drag: 0.93,
      });

      const applyRadial = (obj, isBox) => {
        const dx = obj.x - ox;
        const dy = obj.y - oy;
        const d = Math.hypot(dx, dy);
        if (d > radius) return;
        const nx = d > 1 ? dx / d : 0;
        const ny = d > 1 ? dy / d : -1;
        const falloff = clamp(1 - d / radius, 0.12, 1);
        const imp = force * (0.45 + 0.72 * falloff);
        obj.vx += nx * imp * obj.invMass * (isBox ? 1.05 : 1.0);
        obj.vy += ny * imp * obj.invMass * (isBox ? 1.05 : 1.0);
        if (isBox) {
          obj.angVel += (nx > 0 ? 1 : -1) * falloff * 3.8;
        }
      };

      state.circles.forEach((c) => { if (c.alive) applyRadial(c, false); });
      state.boxes.forEach((b) => { if (b.alive) applyRadial(b, true); });

      for (const l of state.levers) {
        const cp = closestPointOnOBB(ox, oy, l.px, l.py, l.w, l.h, l.angle);
        const d = dist(ox, oy, cp.x, cp.y);
        if (d < radius && d > 1) {
          const rx = cp.x - l.px;
          const ry = cp.y - l.py;
          const nx = (cp.x - ox) / d;
          const ny = (cp.y - oy) / d;
          const torque = rx * ny - ry * nx;
          l.angVel += (torque * force * 0.02 * (1 - d / radius)) / l.inertia;
        }
      }
    }

    // Visual reset
    ch.active = false;
    ch.time = 0;
    ui.pressureFill.style.width = '0%';
  }

  function applyInhale(dt) {
    const ox = state.pointer.x;
    const oy = state.pointer.y;

    if (Math.random() < 0.65) {
      const a = rand(0, Math.PI * 2);
      const r = rand(80, INHALE_RADIUS * 0.72);
      state.particles.push({
        x: ox + Math.cos(a) * r,
        y: oy + Math.sin(a) * r,
        vx: -Math.cos(a) * rand(210, 340),
        vy: -Math.sin(a) * rand(210, 340),
        life: 0.3,
        maxLife: 0.3,
        r: rand(1.8, 3.2),
        color: '#80ffe4',
        gravity: 0,
        drag: 0.99,
      });
    }

    const pull = (obj) => {
      const dx = ox - obj.x;
      const dy = oy - obj.y;
      const d = Math.hypot(dx, dy);
      if (d > INHALE_RADIUS || d < 18) return;
      const nx = dx / d;
      const ny = dy / d;
      const falloff = clamp(1 - d / INHALE_RADIUS, 0.15, 1);
      const f = INHALE_FORCE * (0.45 + 0.55 * falloff);
      obj.vx += nx * f * obj.invMass * dt * 1.45;
      obj.vy += ny * f * obj.invMass * dt * 1.45;
      // Slight damping so inhaled objects hover comfortably instead of orbiting wildly
      obj.vx *= Math.pow(0.75, dt * 10);
      obj.vy *= Math.pow(0.75, dt * 10);
    };

    state.circles.forEach((c) => { if (c.alive) pull(c); });
    state.boxes.forEach((b) => { if (b.alive) pull(b); });
  }

  // ── Collision Resolution ───────────────────────────────────────────────
  function collideCircleWithOBB(c, bx, by, bw, bh, angle, restitution, dynamicInfo = null) {
    const cp = closestPointOnOBB(c.x, c.y, bx, by, bw, bh, angle);
    let dx = c.x - cp.x;
    let dy = c.y - cp.y;
    let d = Math.hypot(dx, dy);

    if (d >= c.r && !cp.inside) return null;

    let nx, ny, pen;
    if (cp.inside) {
      // Push out along nearest face
      const hw = bw * 0.5;
      const hh = bh * 0.5;
      const penX = hw - Math.abs(cp.localX);
      const penY = hh - Math.abs(cp.localY);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      if (penX < penY) {
        const sign = cp.localX >= 0 ? 1 : -1;
        nx = sign * cos;
        ny = sign * sin;
        pen = penX + c.r;
      } else {
        const sign = cp.localY >= 0 ? 1 : -1;
        nx = -sign * sin;
        ny = sign * cos;
        pen = penY + c.r;
      }
    } else if (d > 0.0001) {
      nx = dx / d;
      ny = dy / d;
      pen = c.r - d;
    } else {
      nx = 0;
      ny = -1;
      pen = c.r;
    }

    if (!dynamicInfo) {
      // Static obstacle
      c.x += nx * pen;
      c.y += ny * pen;
      const vn = c.vx * nx + c.vy * ny;
      if (vn < 0) {
        const j = -(1 + restitution) * vn;
        c.vx += j * nx;
        c.vy += j * ny;
        // Rolling / surface friction
        const tx = -ny;
        const ty = nx;
        const vt = c.vx * tx + c.vy * ty;
        c.vx -= vt * 0.045 * tx;
        c.vy -= vt * 0.045 * ty;
        c.angVel = vt / c.r;
        return { speed: -vn, nx, ny, cx: cp.x, cy: cp.y };
      }
      return { speed: 0, nx, ny, cx: cp.x, cy: cp.y };
    }

    if (dynamicInfo.kind === 'lever') {
      const l = dynamicInfo.ref;
      c.x += nx * pen;
      c.y += ny * pen;
      const rx = cp.x - l.px;
      const ry = cp.y - l.py;
      const vpx = -l.angVel * ry;
      const vpy = l.angVel * rx;
      const rvx = c.vx - vpx;
      const rvy = c.vy - vpy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const rCrossN = rx * ny - ry * nx;
        const denom = c.invMass + (rCrossN * rCrossN) / l.inertia;
        const j = -(1 + restitution) * vn / denom;
        c.vx += j * nx * c.invMass;
        c.vy += j * ny * c.invMass;
        l.angVel -= (rCrossN * j) / l.inertia;

        const tx = -ny;
        const ty = nx;
        const vt = rvx * tx + rvy * ty;
        c.vx -= vt * 0.05 * tx;
        c.vy -= vt * 0.05 * ty;
        c.angVel = vt / c.r;
        return { speed: -vn, nx, ny, cx: cp.x, cy: cp.y };
      }
      return { speed: 0, nx, ny, cx: cp.x, cy: cp.y };
    }

    if (dynamicInfo.kind === 'box') {
      const b = dynamicInfo.ref;
      const totalInv = c.invMass + b.invMass;
      const corr = pen / totalInv * 0.85;
      c.x += nx * corr * c.invMass;
      c.y += ny * corr * c.invMass;
      b.x -= nx * corr * b.invMass;
      b.y -= ny * corr * b.invMass;

      const rx = cp.x - b.x;
      const ry = cp.y - b.y;
      const vbx = b.vx - b.angVel * ry;
      const vby = b.vy + b.angVel * rx;
      const rvx = c.vx - vbx;
      const rvy = c.vy - vby;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const rCrossN = rx * ny - ry * nx;
        const denom = c.invMass + b.invMass + rCrossN * rCrossN * b.invInertia;
        const j = -(1 + restitution) * vn / denom;
        c.vx += j * nx * c.invMass;
        c.vy += j * ny * c.invMass;
        b.vx -= j * nx * b.invMass;
        b.vy -= j * ny * b.invMass;
        b.angVel -= rCrossN * j * b.invInertia;

        // Tangential friction
        const tx = -ny;
        const ty = nx;
        const vt = rvx * tx + rvy * ty;
        const jt = clamp(-vt * 0.3 / denom, -Math.abs(j) * 0.5, Math.abs(j) * 0.5);
        c.vx += jt * tx * c.invMass;
        c.vy += jt * ty * c.invMass;
        b.vx -= jt * tx * b.invMass;
        b.vy -= jt * ty * b.invMass;
        b.angVel -= (rx * ty - ry * tx) * jt * b.invInertia;
        return { speed: -vn, nx, ny, cx: cp.x, cy: cp.y };
      }
      return { speed: 0, nx, ny, cx: cp.x, cy: cp.y };
    }

    return null;
  }

  function collideBoxCornersWithOBB(b, ox, oy, ow, oh, oAngle, restitution, leverRef = null) {
    const corners = getOBBCorners(b.x, b.y, b.w, b.h, b.angle);
    const cos = Math.cos(-oAngle);
    const sin = Math.sin(-oAngle);
    const wCos = Math.cos(oAngle);
    const wSin = Math.sin(oAngle);
    const hw = ow * 0.5;
    const hh = oh * 0.5;
    let maxSpeed = 0;

    for (const pt of corners) {
      const dx = pt.x - ox;
      const dy = pt.y - oy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      if (Math.abs(lx) < hw && Math.abs(ly) < hh) {
        const penX = hw - Math.abs(lx);
        const penY = hh - Math.abs(ly);
        let nx, ny, pen;
        if (penX < penY) {
          const s = lx >= 0 ? 1 : -1;
          nx = s * wCos;
          ny = s * wSin;
          pen = penX;
        } else {
          const s = ly >= 0 ? 1 : -1;
          nx = -s * wSin;
          ny = s * wCos;
          pen = penY;
        }

        b.x += nx * pen * 0.55;
        b.y += ny * pen * 0.55;

        const rx = pt.x - b.x;
        const ry = pt.y - b.y;
        const vbx = b.vx - b.angVel * ry;
        const vby = b.vy + b.angVel * rx;

        let vlx = 0, vly = 0, lrx = 0, lry = 0;
        if (leverRef) {
          lrx = pt.x - leverRef.px;
          lry = pt.y - leverRef.py;
          vlx = -leverRef.angVel * lry;
          vly = leverRef.angVel * lrx;
        }

        const rvx = vbx - vlx;
        const rvy = vby - vly;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const rCrossN = rx * ny - ry * nx;
          let denom = b.invMass + rCrossN * rCrossN * b.invInertia;
          let lCrossN = 0;
          if (leverRef) {
            lCrossN = lrx * ny - lry * nx;
            denom += (lCrossN * lCrossN) / leverRef.inertia;
          }
          const e = Math.abs(vn) < 55 ? 0 : restitution;
          const j = -(1 + e) * vn / denom;
          b.vx += j * nx * b.invMass;
          b.vy += j * ny * b.invMass;
          b.angVel += rCrossN * j * b.invInertia;
          if (leverRef) {
            leverRef.angVel -= (lCrossN * j) / leverRef.inertia;
          }

          // Friction
          const tx = -ny;
          const ty = nx;
          const vt = rvx * tx + rvy * ty;
          const jt = clamp(-vt * 0.48 / denom, -Math.abs(j) * b.friction, Math.abs(j) * b.friction);
          b.vx += jt * tx * b.invMass;
          b.vy += jt * ty * b.invMass;
          b.angVel += (rx * ty - ry * tx) * jt * b.invInertia;
          if (-vn > maxSpeed) maxSpeed = -vn;
        }
      }
    }
    return maxSpeed;
  }

  function collideBoxPair(a, b) {
    // Simple effective radius separation + impulse for crisp crate stacking/bumping
    const ra = Math.min(a.w, a.h) * 0.52;
    const rb = Math.min(b.w, b.h) * 0.52;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const minDist = ra + rb;
    if (d >= minDist || d < 0.001) return;

    const nx = dx / d;
    const ny = dy / d;
    const pen = minDist - d;
    const totalInv = a.invMass + b.invMass;
    a.x -= nx * pen * (a.invMass / totalInv) * 0.8;
    a.y -= ny * pen * (a.invMass / totalInv) * 0.8;
    b.x += nx * pen * (b.invMass / totalInv) * 0.8;
    b.y += ny * pen * (b.invMass / totalInv) * 0.8;

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const e = Math.abs(vn) < 40 ? 0 : 0.22;
      const j = -(1 + e) * vn / totalInv;
      a.vx -= j * nx * a.invMass;
      a.vy -= j * ny * a.invMass;
      b.vx += j * nx * b.invMass;
      b.vy += j * ny * b.invMass;
      const damp = 0.85;
      a.angVel *= damp;
      b.angVel *= damp;
      audio.playImpact(-vn, false);
    }
  }

  // ── 2D Player Character (Forge Keeper) ─────────────────────────────────
  function makePlayer(x, y) {
    return {
      x, y,
      spawnX: x, spawnY: y,
      vx: 0, vy: 0,
      w: 28, h: 42, r: 16,
      facing: 1,
      grounded: false,
      onSurface: null,
      coyoteTimer: 0,
      jumpBuffer: 0,
      jumpHeld: false,
      runPhase: 0,
      tilt: 0,
      squashX: 1, squashY: 1,
      invuln: 0,
      lastHitAt: 0,
      cloak: Array.from({ length: 5 }, () => ({ x, y })),
    };
  }

  // Unified collision solver: Player capsule (head + body) vs platforms, rocks,
  // levers, gates, crucible, crates, bumpers, Ember Core, bombs, and pendulums.
  function resolvePlayerCollisions(p, subDt) {
    // 1. World chamber boundaries (left, right, ceiling)
    if (p.x < p.w * 0.5 + 8) { p.x = p.w * 0.5 + 8; if (p.vx < 0) p.vx = 0; }
    if (p.x > WORLD_W - p.w * 0.5 - 8) { p.x = WORLD_W - p.w * 0.5 - 8; if (p.vx > 0) p.vx = 0; }
    if (p.y < p.h * 0.5 + 8) { p.y = p.h * 0.5 + 8; if (p.vy < 0) p.vy = 0; }

    // Helper: test a single circle part against an oriented box & write back offset
    const resolveCapsulePart = (offY, rad, ox, oy, ow, oh, oAngle, restitution, dynamicInfo) => {
      const part = { x: p.x, y: p.y + offY, vx: p.vx, vy: p.vy, r: rad, invMass: 0.45, angVel: 0 };
      const hit = collideCircleWithOBB(part, ox, oy, ow, oh, oAngle, restitution, dynamicInfo);
      if (hit) {
        p.x = part.x;
        p.y = part.y - offY;
        p.vx = part.vx;
        p.vy = part.vy;
      }
      return hit;
    };

    const now = performance.now();

    // 2. Platforms, iron ramps, gates, breakable basalt & volcanic glass rocks
    for (const pl of state.platforms) {
      if (!pl.alive) continue;
      // Dual-circle capsule (feet/torso + helmet/head) prevents ceiling & corner clipping
      const bodyHit = resolveCapsulePart(6, 15, pl.x, pl.y, pl.w, pl.h, pl.angle, 0.0, null);
      const headHit = resolveCapsulePart(-9, 12, pl.x, pl.y, pl.w, pl.h, pl.angle, 0.0, null);
      const hit = bodyHit && (!headHit || bodyHit.speed >= headHit.speed) ? bodyHit : headHit;

      if (bodyHit && bodyHit.ny < -0.52) {
        p.grounded = true;
        p.onSurface = pl.kind;
      }

      if (hit && hit.speed > 130) {
        if (pl.kind === 'glass') {
          if (hit.speed > 255) {
            shatterPlatform(pl);
          } else if (now - p.lastHitAt > 140) {
            p.lastHitAt = now;
            pl.flash = 1;
            audio.playChime(1.55);
            spawnParticles(hit.cx, hit.cy, 5, {
              speedMin: 40, speedMax: 130,
              colors: ['#bafff4', '#4cf2d6'],
              sizeMin: 1.5, sizeMax: 3,
              lifeMin: 0.14, lifeMax: 0.3,
              gravity: 180,
            });
          }
        } else if (pl.kind === 'breakable' && hit.speed > 220 && now - p.lastHitAt > 180) {
          p.lastHitAt = now;
          pl.flash = 0.7;
          audio.playImpact(hit.speed, false);
          spawnParticles(hit.cx, hit.cy, 5, {
            speedMin: 40, speedMax: 120,
            colors: ['#ff8a36', '#704438'],
            sizeMin: 1.8, sizeMax: 3.2,
            lifeMin: 0.15, lifeMax: 0.32,
            gravity: 240,
          });
        }
      }
    }

    // 3. Hinged iron levers (see-saws) — player weight tips them physically
    for (const l of state.levers) {
      const hit = resolveCapsulePart(6, 15, l.px, l.py, l.w, l.h, l.angle, 0.0, { kind: 'lever', ref: l });
      resolveCapsulePart(-9, 12, l.px, l.py, l.w, l.h, l.angle, 0.0, { kind: 'lever', ref: l });
      if (hit && hit.ny < -0.52) {
        p.grounded = true;
        p.onSurface = 'lever';
        const rx = p.x - l.px;
        l.angVel += (rx * 1.15 * subDt) / (l.inertia * 0.002);
      }
    }

    // 4. Rune Crucible basin walls (solid rims so player can stand/step on edge)
    if (state.crucible) {
      const cr = state.crucible;
      const lipWalls = [
        { x: cr.x - cr.w * 0.54, y: cr.y + 8, w: 12, h: 42, angle: -0.22 },
        { x: cr.x + cr.w * 0.54, y: cr.y + 8, w: 12, h: 42, angle: 0.22 },
        { x: cr.x, y: cr.y + 28, w: cr.w, h: 12, angle: 0 },
      ];
      for (const lw of lipWalls) {
        const hit = resolveCapsulePart(6, 15, lw.x, lw.y, lw.w, lw.h, lw.angle, 0.0, null);
        if (hit && hit.ny < -0.52) {
          p.grounded = true;
          p.onSurface = 'crucible';
        }
      }
    }

    // 5. Dynamic Obsidian Crates (handles inside/outside cleanly + standable top + push)
    for (const b of state.boxes) {
      if (!b.alive) continue;
      const cp = closestPointOnOBB(p.x, p.y + 5, b.x, b.y, b.w, b.h, b.angle);
      const dx = p.x - cp.x;
      const dy = (p.y + 5) - cp.y;
      const d = Math.hypot(dx, dy);
      const pr = 16;

      if (d < pr || cp.inside) {
        let nx, ny, pen;
        if (cp.inside) {
          const hw = b.w * 0.5;
          const hh = b.h * 0.5;
          const penX = hw - Math.abs(cp.localX);
          const penY = hh - Math.abs(cp.localY);
          const cos = Math.cos(b.angle);
          const sin = Math.sin(b.angle);
          if (penX < penY) {
            const s = cp.localX >= 0 ? 1 : -1;
            nx = s * cos; ny = s * sin; pen = penX + pr;
          } else {
            const s = cp.localY >= 0 ? 1 : -1;
            nx = -s * sin; ny = s * cos; pen = penY + pr;
          }
        } else if (d > 0.0001) {
          nx = dx / d; ny = dy / d; pen = pr - d;
        } else {
          nx = 0; ny = -1; pen = pr;
        }

        // Separate player & crate smoothly
        p.x += nx * pen * 0.68;
        p.y += ny * pen * 0.68;
        b.x -= nx * pen * 0.32;
        b.y -= ny * pen * 0.32;

        if (ny < -0.52) {
          p.grounded = true;
          p.onSurface = 'crate';
          if (p.vy > b.vy) p.vy = b.vy;
        } else {
          const push = clamp(p.vx * 0.92, -245, 245);
          b.vx += (push - b.vx * 0.3) * subDt * 12;
          b.angVel += -nx * 0.14 * subDt;
        }
      }
      // Also prevent helmet clipping into overhead hanging crates
      resolveCapsulePart(-9, 12, b.x, b.y, b.w, b.h, b.angle, 0.0, { kind: 'box', ref: b });
    }

    // 6. Crystal Chime Bumpers (bouncy harmonic deflect!)
    for (const bm of state.bumpers) {
      const dx = p.x - bm.x;
      const dy = p.y - bm.y;
      const d = Math.hypot(dx, dy);
      const minD = bm.r + 17;
      if (d < minD && d > 0.0001) {
        const nx = dx / d;
        const ny = dy / d;
        p.x = bm.x + nx * minD;
        p.y = bm.y + ny * minD;
        p.vx = nx * 415;
        p.vy = Math.min(-345, ny * 465);
        p.grounded = false;
        bm.flash = 1.0;
        audio.playChime(bm.pitch || 1);
        spawnShockwave(bm.x, bm.y, bm.r + 44, 'rgba(76, 242, 214, 0.9)', 4, 0.25);
        spawnParticles(bm.x + nx * bm.r, bm.y + ny * bm.r, 8, {
          speedMin: 70, speedMax: 210,
          colors: ['#4cf2d6', '#b8fff0', '#ffd984'],
          gravity: 90,
        });
      }
    }

    // 7. Interactive circular bodies (Ember Core, Brimstone Bombs, Iron Pendulum)
    for (const c of state.circles) {
      if (!c.alive) continue;
      const dx = c.x - p.x;
      const dy = c.y - (p.y + 3);
      const d = Math.hypot(dx, dy);
      const minD = c.r + 16;
      if (d < minD && d > 0.0001) {
        const nx = dx / d;
        const ny = dy / d;
        const pen = minD - d;

        if (c.type === 'pendulum') {
          // Heavy hanging wrecking sphere pushes player back cleanly and swings tangentially
          p.x -= nx * pen * 0.78;
          p.y -= ny * pen * 0.78;
          c.x += nx * pen * 0.22;
          c.y += ny * pen * 0.22;
          const relVx = p.vx - c.vx;
          const relVy = p.vy - c.vy;
          const vn = relVx * nx + relVy * ny;
          if (vn > 0) {
            c.vx += nx * vn * 0.42;
            c.vy += ny * vn * 0.42;
            p.vx -= nx * Math.max(90, vn * 0.8);
            if (Math.abs(vn) > 130 && now - p.lastHitAt > 120) {
              p.lastHitAt = now;
              audio.playImpact(vn, true);
              state.shake = Math.max(state.shake, Math.min(6, vn * 0.015));
            }
          }
        } else {
          p.x -= nx * pen * 0.42;
          p.y -= ny * pen * 0.42;
          c.x += nx * pen * 0.58;
          c.y += ny * pen * 0.58;
          const relVx = p.vx - c.vx;
          const relVy = p.vy - c.vy;
          const vn = relVx * nx + relVy * ny;
          if (vn > 0) {
            const boost = Math.max(115, vn * 1.18);
            c.vx += nx * boost * c.invMass * 1.15;
            c.vy += ny * boost * c.invMass * 0.85 - (c.type === 'orb' && Math.abs(nx) > 0.4 ? 50 : 0);
            p.vx -= nx * vn * 0.24;
            if (c.type === 'bomb' && vn > 230 && c.fuse < 0) {
              c.fuse = 0.26;
              spawnFloatText(c.x, c.y - 26, 'IGNITED!', '#ffbf5e');
            }
            if (Math.abs(vn) > 120 && now - p.lastHitAt > 100) {
              p.lastHitAt = now;
              audio.playImpact(vn, false);
            }
          }
        }
      }
    }
  }

  function stepPlayer(dt) {
    const p = state.player;
    if (!p) return;

    const inputX = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    const maxSpeed = 325;
    const accel = p.grounded ? 2350 : 1450;
    const decel = p.grounded ? 2050 : 420;
    const jumpSpeed = 520;

    // Smooth horizontal acceleration & friction
    if (inputX !== 0) {
      p.facing = inputX;
      p.vx += inputX * accel * dt;
      if (Math.abs(p.vx) > maxSpeed) {
        p.vx = lerp(p.vx, inputX * maxSpeed, Math.min(1, dt * 14));
      }
    } else if (Math.abs(p.vx) <= decel * dt) {
      p.vx = 0;
    } else {
      p.vx -= Math.sign(p.vx) * decel * dt;
    }

    // Coyote time & jump buffering for crisp platforming feel
    if (p.grounded) p.coyoteTimer = 0.12;
    else p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);

    if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

    if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
      p.vy = -jumpSpeed;
      p.grounded = false;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
      p.squashX = 0.78;
      p.squashY = 1.24;
      audio.playBlast(0.28);
      spawnParticles(p.x, p.y + p.h * 0.5, 8, {
        speedMin: 40, speedMax: 150,
        angleMin: -Math.PI, angleMax: 0,
        colors: ['#88ffe8', '#ffd480', '#ffffff'],
        sizeMin: 2, sizeMax: 4,
        lifeMin: 0.16, lifeMax: 0.36,
        gravity: 160,
      });
    }

    // Variable jump height & optional fast-fall with Down / S
    const gravityScale = state.keys.down && p.vy > -60 ? 1.55 : (!p.jumpHeld && p.vy < -140 ? 2.0 : 1.0);
    p.vy += GRAVITY * gravityScale * dt;

    // Magma updraft vent buoyancy
    for (const v of state.vents) {
      if (Math.abs(p.x - v.x) < v.w * 0.5 + 8 &&
          p.y < v.y + v.h * 0.5 && p.y > v.y - v.h * 0.5) {
        p.vy -= v.strength * 0.92 * dt;
        p.vy = Math.max(p.vy, -460);
      }
    }

    // Clamp terminal velocity & sub-stepped integrate + collision resolution
    p.vy = clamp(p.vy, -760, 880);
    const wasGrounded = p.grounded;
    p.grounded = false;
    p.onSurface = null;

    const pSub = 2;
    const subDt = dt / pSub;
    for (let s = 0; s < pSub; s++) {
      p.x += p.vx * subDt;
      p.y += p.vy * subDt;
      resolvePlayerCollisions(p, subDt);
    }

    // Gentle landing squash feedback
    if (!wasGrounded && p.grounded) {
      p.squashX = 1.24;
      p.squashY = 0.78;
      spawnParticles(p.x, p.y + p.h * 0.5, 6, {
        speedMin: 30, speedMax: 110,
        angleMin: -Math.PI, angleMax: 0,
        colors: p.onSurface === 'glass' ? ['#9effef', '#4cf2d6'] : ['#88ffe8', '#ffb870'],
        sizeMin: 1.8, sizeMax: 3.4,
        lifeMin: 0.14, lifeMax: 0.28,
        gravity: 220,
      });
    }

    // Molten slag safety respawn for player
    if (p.y + p.h * 0.45 > LAVA_Y) {
      audio.playSizzle();
      spawnParticles(p.x, LAVA_Y, 18, {
        speedMin: 60, speedMax: 240,
        angleMin: -Math.PI + 0.3, angleMax: -0.3,
        colors: ['#88ffe8', '#ffad42', '#ff4718'],
        gravity: 260,
      });
      p.x = p.spawnX;
      p.y = p.spawnY;
      p.vx = 0;
      p.vy = -120;
      p.invuln = 1.1;
      spawnShockwave(p.x, p.y, 52, 'rgba(76, 242, 214, 0.8)', 3, 0.28);
      spawnFloatText(p.x, p.y - 34, 'RESPAWN', '#78ffe4');
    }

    // Animation timers
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    p.squashX = lerp(p.squashX, state.keys.down && p.grounded ? 1.16 : 1.0, Math.min(1, dt * 14));
    p.squashY = lerp(p.squashY, state.keys.down && p.grounded ? 0.84 : 1.0, Math.min(1, dt * 14));
    p.tilt = lerp(p.tilt, clamp(p.vx / maxSpeed, -1, 1) * 0.2, Math.min(1, dt * 12));
    if (p.grounded && Math.abs(p.vx) > 20) {
      p.runPhase += Math.abs(p.vx) * dt * 0.055;
    }

    // Flowing scarf / cloak ribbon segments
    let prevX = p.x - p.facing * 6;
    let prevY = p.y - 4;
    for (let i = 0; i < p.cloak.length; i++) {
      const seg = p.cloak[i];
      const wave = Math.sin(state.time * 8 + i * 1.1) * (1.2 + Math.abs(p.vx) * 0.008);
      seg.x = lerp(seg.x, prevX - p.facing * 7.5, Math.min(1, dt * 18));
      seg.y = lerp(seg.y, prevY + 2 + wave + clamp(-p.vy * 0.012, -4, 6), Math.min(1, dt * 16));
      prevX = seg.x;
      prevY = seg.y;
    }
  }

  function drawPlayer() {
    const p = state.player;
    if (!p) return;

    ctx.save();
    if (p.invuln > 0 && Math.floor(state.time * 18) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Flowing amber-cyan Forge Keeper scarf trail
    ctx.beginPath();
    ctx.moveTo(p.x - p.facing * 4, p.y - 6);
    for (const seg of p.cloak) {
      ctx.lineTo(seg.x, seg.y);
    }
    ctx.strokeStyle = '#ff8a2e';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = '#ffd580';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Character body transform with squash/stretch & velocity lean
    ctx.translate(p.x, p.y + p.h * 0.5);
    ctx.rotate(p.tilt);
    ctx.scale(p.squashX, p.squashY);
    ctx.translate(0, -p.h * 0.5);

    // Subtle grounding shadow / aura
    if (p.grounded) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, p.h * 0.5 + 1, 16, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated running legs
    const stride = p.grounded && Math.abs(p.vx) > 20 ? Math.sin(p.runPhase) * 7 : (!p.grounded ? 4 : 0);
    ctx.strokeStyle = '#d4dde4';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 8);
    ctx.lineTo(-4 + stride, 19);
    ctx.moveTo(4, 8);
    ctx.lineTo(4 - stride, 19);
    ctx.stroke();

    // Brass miniature bellows pack on back
    const packX = -p.facing * 12;
    ctx.fillStyle = '#38221c';
    ctx.strokeStyle = '#ffb85c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(packX - 5, -7, 10, 16, 3);
    ctx.fill();
    ctx.stroke();

    // Tiny pack flame/pressure core
    ctx.fillStyle = state.charge.active ? '#fff2b0' : '#ff8c32';
    ctx.beginPath();
    ctx.arc(packX, 1, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Obsidian faceted body cloak
    const bodyGrad = ctx.createLinearGradient(-12, -12, 12, 14);
    bodyGrad.addColorStop(0, '#2a3c4a');
    bodyGrad.addColorStop(0.55, '#121923');
    bodyGrad.addColorStop(1, '#2d1c1b');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#78ffe4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(12, -2);
    ctx.lineTo(11, 12);
    ctx.lineTo(-11, 12);
    ctx.lineTo(-12, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Hooded obsidian head / helmet
    ctx.fillStyle = '#141d29';
    ctx.strokeStyle = '#a2fff0';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -11, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing vitric visor & expressive eye looking in facing direction
    const eyeX = p.facing * 4.2;
    ctx.fillStyle = '#09121a';
    ctx.beginPath();
    ctx.roundRect(eyeX - 6.5, -15, 13, 8, 4);
    ctx.fill();

    ctx.fillStyle = '#4cf2d6';
    ctx.shadowColor = '#4cf2d6';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(eyeX + p.facing * 1.4, -11, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();
  }

  // ── Interactive Air Bladder Mechanic ───────────────────────────────────
  function triggerAirBladder(bl, powerMult = 1.0, countBlast = true) {
    if (!bl || bl.cooldown > 0) return false;
    bl.cooldown = 0.52;
    bl.compress = 1.0;
    bl.compressVel = 0;
    bl.glow = 1.0;

    const dirX = Math.cos(bl.angle);
    const dirY = Math.sin(bl.angle);
    const range = (bl.range || 340) * lerp(0.85, 1.05, powerMult);
    const force = (bl.force || 960) * powerMult;
    const nozzleX = bl.x + dirX * 26;
    const nozzleY = bl.y + dirY * 26;

    if (countBlast) {
      state.blasts += 1;
      ui.blastCount.textContent = String(state.blasts);
    }

    audio.playBlast(clamp(0.75 * powerMult, 0.35, 1));
    state.shake = Math.max(state.shake, 5.5 * powerMult);

    spawnShockwave(nozzleX, nozzleY, 90, 'rgba(130, 255, 238, 0.9)', 5, 0.3);
    spawnShockwave(nozzleX + dirX * 24, nozzleY + dirY * 24, 130, 'rgba(255, 214, 132, 0.72)', 3.5, 0.36);
    spawnParticles(nozzleX, nozzleY, 22, {
      speedMin: 260 * powerMult,
      speedMax: 560 * powerMult,
      angleMin: bl.angle - 0.34,
      angleMax: bl.angle + 0.34,
      colors: ['#e8fffb', '#4cf2d6', '#ffd47a', '#ff8b2e'],
      sizeMin: 2.2, sizeMax: 5.2,
      lifeMin: 0.24, lifeMax: 0.52,
      gravity: 40,
      drag: 0.94,
    });

    const applyJet = (obj, isBox) => {
      const dx = obj.x - bl.x;
      const dy = obj.y - bl.y;
      const d = Math.hypot(dx, dy);
      if (d > range) return;
      const forward = dx * dirX + dy * dirY;
      if (forward < -34) return;
      const perp = Math.abs(-dx * dirY + dy * dirX);
      const halfCone = 44 + Math.max(0, forward) * 0.44;
      if (perp > halfCone) return;

      const falloff = clamp(1 - d / (range * 1.08), 0.22, 1);
      const imp = force * falloff * (isBox ? 1.15 : 1.05);
      obj.vx += dirX * imp * obj.invMass * 1.18;
      obj.vy += dirY * imp * obj.invMass * 1.18;
      if (isBox) {
        obj.angVel += ((dy * dirX - dx * dirY) * 0.008) * falloff;
      }
      if (obj.type === 'orb') {
        obj.heat = Math.min(1.5, obj.heat + 0.35);
      }
    };

    state.circles.forEach((c) => { if (c.alive) applyJet(c, false); });
    state.boxes.forEach((b) => { if (b.alive) applyJet(b, true); });

    // Also propel the Forge Keeper player if standing inside the air jet!
    if (state.player) {
      const pl = state.player;
      const dx = pl.x - bl.x;
      const dy = pl.y - bl.y;
      const d = Math.hypot(dx, dy);
      const forward = dx * dirX + dy * dirY;
      const perp = Math.abs(-dx * dirY + dy * dirX);
      if (d < range * 0.85 && forward > -16 && perp < 44 + Math.max(0, forward) * 0.36) {
        const f = 540 * clamp(1 - d / range, 0.25, 1) * powerMult;
        pl.vx += dirX * f * 0.9;
        pl.vy += dirY * f * 1.05 - 90;
        pl.grounded = false;
        pl.squashX = 0.82;
        pl.squashY = 1.22;
      }
    }

    // Torque nearby hinged levers
    for (const l of state.levers) {
      const cp = closestPointOnOBB(nozzleX, nozzleY, l.px, l.py, l.w, l.h, l.angle);
      const dx = cp.x - bl.x;
      const dy = cp.y - bl.y;
      const d = Math.hypot(dx, dy);
      if (d < range && dx * dirX + dy * dirY > -10) {
        const rx = cp.x - l.px;
        const ry = cp.y - l.py;
        const torque = rx * dirY - ry * dirX;
        l.angVel += (torque * force * 0.02 * (1 - d / range)) / l.inertia;
      }
    }

    // Compress bladder volume sharply (Boyle's Law: P = P_atm * n / V)
    bl.volume = clamp(1.0 - 0.72 * powerMult, 0.26, 0.7);
    bl.pressure = P_ATM * (bl.gas / bl.volume);

    // Inject high-pressure wave into node 0 of the conduit delay line
    const peakWaveP = Math.min(340, bl.pressure);
    if (bl.pipeNodes && bl.pipeNodes.length > 0) {
      bl.pipeNodes[0] = Math.max(bl.pipeNodes[0], peakWaveP);
    }

    // Also launch a visible pressurized pulse synced to the pipe's physical delay!
    spawnPipePulse(bl, 0.34 * powerMult);

    const delayMs = Math.round((bl.pipeDelay || 0.7) * 1000);
    spawnFloatText(bl.x, bl.y - 42, `${Math.round(bl.pressure)} kPa · ${delayMs}ms`, '#80ffe8');
    return true;
  }

  // ── Simplified Pneumatic Physics Constants ─────────────────────────────
  const P_ATM = 101.3;            // Atmospheric baseline pressure (kPa)
  const PIPE_NODES = 7;           // Delay-line discrete pressure segments per pipe
  const PIPE_WAVE_SPEED = 540;    // Pressure propagation speed (px/s)
  const TANK_MAX_GAUGE = 135;     // Max gauge pressure above atm (kPa)
  const NOZZLE_COEFF = 8.4;       // Torricelli orifice coeff: Q = C * sqrt(dP) (L/s)

  function makeAirBladder(def, extra = false) {
    const bl = {
      ...def,
      r: 26,
      compress: 0,
      compressVel: 0,
      cooldown: 0,
      glow: 0,
      hovered: false,
      inRange: false,
      extra,
      // Boyle's law compression state (P = P_atm * n / V)
      volume: 1.0,
      gas: 1.0,
      pressure: P_ATM,
      // Conduit delay line state
      pipeNodes: Array(PIPE_NODES).fill(P_ATM),
      pipeLength: 420,
      pipeDelay: 0.78,
    };
    if (state.vitricBellows) {
      const len = estimateBezierLength(getPipeCurve(bl, state.vitricBellows));
      bl.pipeLength = len;
      bl.pipeDelay = clamp(len / PIPE_WAVE_SPEED, 0.32, 1.9);
    }
    return bl;
  }

  // ── Connected Vitric Edge Bellows & Glass Conduit Pipes ────────────────
  function getPipeCurve(bl, vb) {
    const x0 = bl.x;
    const y0 = bl.y + 12;
    const x2 = vb.x - 18;
    const y2 = vb.y + 12;
    const cx = (x0 + x2) * 0.5;
    const cy = clamp(Math.max(y0, y2) + 86, 120, LAVA_Y - 18);
    return { x0, y0, cx, cy, x2, y2 };
  }

  function estimateBezierLength(c) {
    let len = 0;
    let prev = evalQuadBezier(c, 0);
    for (let i = 1; i <= 12; i++) {
      const pt = evalQuadBezier(c, i / 12);
      len += dist(prev.x, prev.y, pt.x, pt.y);
      prev = pt;
    }
    return Math.max(120, len);
  }

  function evalQuadBezier(c, t) {
    const mt = 1 - t;
    return {
      x: mt * mt * c.x0 + 2 * mt * t * c.cx + t * t * c.x2,
      y: mt * mt * c.y0 + 2 * mt * t * c.cy + t * t * c.y2,
    };
  }

  function spawnPipePulse(bl, boost = 0.34) {
    if (!state.vitricBellows) return;
    const curve = getPipeCurve(bl, state.vitricBellows);
    const len = estimateBezierLength(curve);
    bl.pipeLength = len;
    bl.pipeDelay = clamp(len / PIPE_WAVE_SPEED, 0.32, 1.9);
    // Slight viscous pressure loss for longer conduit pipes
    const attenuation = clamp(1 - (len / 2800), 0.72, 1.0);
    state.pipePulses.push({
      bladder: bl,
      t: 0,
      speed: 1 / bl.pipeDelay,
      boost: boost * attenuation,
      pressure: bl.pressure,
    });
  }

  function stepBellowsSystem(dt) {
    const vb = state.vitricBellows;
    if (!vb) return;

    // 1. Update each bladder's Boyle's law compression & conduit delay-line pressure wave
    let totalInflow = 0;
    for (const bl of state.airBladders) {
      // Re-compute physical conduit length / delay in case viewport/sandbox changed
      const len = estimateBezierLength(getPipeCurve(bl, vb));
      bl.pipeLength = len;
      bl.pipeDelay = clamp(len / PIPE_WAVE_SPEED, 0.32, 1.9);

      // Bladder volume tracks visual accordion compression
      bl.volume = clamp(1.0 - Math.max(0, bl.compress) * 0.72, 0.26, 1.0);
      // Discharge gas down conduit when internal pressure exceeds atmospheric/node 0
      const p0 = bl.pipeNodes[0];
      const targetP = P_ATM * (bl.gas / bl.volume);
      bl.pressure = clamp(targetP, P_ATM * 0.85, 390);
      if (bl.pressure > p0) {
        const qOut = (bl.pressure - p0) * 0.012 * dt;
        bl.gas = Math.max(0.45, bl.gas - qOut * 0.25);
        bl.pipeNodes[0] += (bl.pressure - p0) * Math.min(0.45, dt * 7.5);
      }
      // Intake check-valve refills bladder smoothly with fresh air as it re-inflates
      if (bl.compress < 0.25) {
        bl.gas = lerp(bl.gas, bl.volume, Math.min(1, dt * 4.2));
      }

      // Propagate pressure waves down discrete delay-line pipe segments (with viscous loss)
      const conduct = clamp(PIPE_WAVE_SPEED / len, 0.55, 2.2) * 3.8 * dt;
      const loss = Math.pow(0.84, dt * 6);
      const next = bl.pipeNodes.slice();
      for (let i = 0; i < PIPE_NODES - 1; i++) {
        const dp = bl.pipeNodes[i] - bl.pipeNodes[i + 1];
        const flow = dp * Math.min(0.42, conduct);
        next[i] -= flow * 0.58;
        next[i + 1] += flow * 0.92;
      }
      for (let i = 0; i < PIPE_NODES; i++) {
        next[i] = P_ATM + Math.max(0, (next[i] - P_ATM) * loss);
      }
      bl.pipeNodes = next;

      // Final node drains into Vitric Edge Bellows surge tank when above tank pressure
      const endP = bl.pipeNodes[PIPE_NODES - 1];
      if (endP > vb.tankPressure) {
        const dP = endP - vb.tankPressure;
        totalInflow += dP * 0.85;
        bl.pipeNodes[PIPE_NODES - 1] -= dP * Math.min(0.45, dt * 6);
      }
    }

    // 2. Advance visible pressurized air pulse orbs (matched 1:1 to real pipe delay!)
    for (let i = state.pipePulses.length - 1; i >= 0; i--) {
      const pp = state.pipePulses[i];
      pp.t += pp.speed * dt;
      if (pp.t >= 1) {
        const pGain = pp.boost * TANK_MAX_GAUGE;
        vb.tankPressure = clamp(vb.tankPressure + pGain, P_ATM, P_ATM + TANK_MAX_GAUGE);
        vb.surge = 1.0;
        state.pipePulses.splice(i, 1);

        audio.playBlast(0.45 + state.forgeAirflow * 0.45);
        spawnShockwave(vb.x, vb.y - 6, 86 + state.forgeAirflow * 40, 'rgba(76, 242, 214, 0.85)', 4, 0.32);
        if (state.crucible) {
          state.crucible.glow = Math.min(1, state.crucible.glow + 0.55);
          spawnParticles(state.crucible.x, state.crucible.y, 16, {
            speedMin: 70, speedMax: 240,
            angleMin: -Math.PI + 0.35, angleMax: -0.35,
            colors: ['#fff2be', '#ffd068', '#4cf2d6', '#ff7b29'],
            sizeMin: 2.2, sizeMax: 5.4,
            lifeMin: 0.3, lifeMax: 0.72,
            gravity: -140,
          });
        }
        spawnFloatText(vb.x - 10, vb.y - 58, `${Math.round(vb.tankPressure)} kPa`, vb.tankPressure >= 185 ? '#ffd473' : '#78ffe4');
      }
    }

    // 3. Vitric Edge Bellows surge-tank mass balance & Torricelli orifice airflow
    // Q_forge = C_nozzle * sqrt(max(0, P_tank - P_atm))
    const baseTankP = P_ATM + 8; // simmering draft (~109 kPa)
    vb.tankPressure = clamp(vb.tankPressure + totalInflow * dt, baseTankP, P_ATM + TANK_MAX_GAUGE);
    const gaugeP = Math.max(0, vb.tankPressure - P_ATM);
    vb.airflowLs = NOZZLE_COEFF * Math.sqrt(gaugeP); // realistic nonlinear orifice flow (L/s)

    // Gradual tank exhaust / forge consumption (creates authentic pressure lag)
    const consumeRate = 0.085 * vb.airflowLs + 0.45;
    if (vb.tankPressure > baseTankP) {
      vb.tankPressure = Math.max(baseTankP, vb.tankPressure - consumeRate * dt);
    }

    // Map physical tank gauge pressure into normalized gameplay factor (0.20 .. 1.0)
    const targetAf = clamp(0.18 + ((vb.tankPressure - P_ATM) / TANK_MAX_GAUGE) * 0.82, 0.18, 1.0);
    state.forgeAirflow = lerp(state.forgeAirflow, targetAf, Math.min(1, dt * 8));

    // Animate Vitric Edge Bellows pumping faster when stoked
    vb.pumpPhase += dt * (2.4 + state.forgeAirflow * 7.8);
    vb.surge = Math.max(0, vb.surge - dt * 2.8);

    // Extra lively forge hearth sparks when airflow is high
    if (state.crucible && state.forgeAirflow > 0.34 && Math.random() < state.forgeAirflow * 0.65) {
      spawnParticles(state.crucible.x + rand(-24, 24), state.crucible.y - 4, 1, {
        speedMin: 55 + state.forgeAirflow * 85,
        speedMax: 130 + state.forgeAirflow * 140,
        angleMin: -Math.PI * 0.66, angleMax: -Math.PI * 0.34,
        colors: state.forgeAirflow > 0.72 ? ['#ffffff', '#4cf2d6', '#ffe494'] : ['#ffd068', '#ff8c2b'],
        sizeMin: 2, sizeMax: 4,
        lifeMin: 0.28, lifeMax: 0.65,
        gravity: -110,
      });
    }
  }

  function drawBellowsPipes() {
    const vb = state.vitricBellows;
    if (!vb || state.airBladders.length === 0) return;

    ctx.save();
    for (const bl of state.airBladders) {
      const curve = getPipeCurve(bl, vb);

      // Outer dark brass pipe casing
      ctx.strokeStyle = '#1b161d';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(curve.x0, curve.y0);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.x2, curve.y2);
      ctx.stroke();

      // Segment-by-segment pressure wave color along the delay line!
      const nodes = bl.pipeNodes || [P_ATM, P_ATM];
      const segs = nodes.length - 1;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const a = evalQuadBezier(curve, t0);
        const b = evalQuadBezier(curve, t1);
        const localP = (nodes[i] + nodes[i + 1]) * 0.5;
        const norm = clamp((localP - P_ATM) / 145, 0, 1);

        const r = Math.round(lerp(56, 255, norm));
        const g = Math.round(lerp(220, 212, norm));
        const blc = Math.round(lerp(200, 96, norm));
        ctx.strokeStyle = `rgba(${r}, ${g}, ${blc}, ${0.24 + norm * 0.72})`;
        ctx.lineWidth = 4.6 + norm * 3.0;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Animated dashed airflow streaks rushing toward the forge
      ctx.save();
      ctx.strokeStyle = state.forgeAirflow > 0.65
        ? 'rgba(255, 232, 160, 0.85)'
        : 'rgba(182, 255, 244, 0.65)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 18]);
      ctx.lineDashOffset = -state.time * (36 + (vb.airflowLs || 20) * 1.9);
      ctx.beginPath();
      ctx.moveTo(curve.x0, curve.y0);
      ctx.quadraticCurveTo(curve.cx, curve.cy, curve.x2, curve.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Traveling glowing pressurized air pulse packets!
    for (const pp of state.pipePulses) {
      const curve = getPipeCurve(pp.bladder, vb);
      const pt = evalQuadBezier(curve, clamp(pp.t, 0, 1));
      const pg = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 19);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.45, pp.pressure > 220 ? '#ffd070' : '#4cf2d6');
      pg.addColorStop(1, 'rgba(76, 242, 214, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 19, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawVitricBellows() {
    const vb = state.vitricBellows;
    if (!vb) return;
    const af = state.forgeAirflow;
    const pump = Math.sin(vb.pumpPhase) * (0.06 + af * 0.16);
    const squish = clamp(1 - pump - vb.surge * 0.22, 0.68, 1.12);

    ctx.save();
    ctx.translate(vb.x, vb.y);

    // Radiant forge draft glow behind the bellows unit
    const halo = ctx.createRadialGradient(0, -10, 6, 0, -10, 64 + af * 34);
    halo.addColorStop(0, af > 0.65 ? `rgba(255, 208, 112, ${0.3 + af * 0.25})` : `rgba(76, 242, 214, ${0.18 + af * 0.22})`);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -10, 64 + af * 34, 0, Math.PI * 2);
    ctx.fill();

    // Feed nozzle pipe directly into the Crucible / Forge on the left
    ctx.fillStyle = '#25212a';
    ctx.strokeStyle = af > 0.6 ? '#ffd070' : '#4cf2d6';
    ctx.lineWidth = 2;
    ctx.fillRect(-46, -6, 30, 14);
    ctx.strokeRect(-46, -6, 30, 14);

    // Faceted Obsidian & Brass Vitric Edge Bellows frame
    ctx.fillStyle = '#141a24';
    ctx.strokeStyle = vb.surge > 0.15 ? '#ffffff' : '#85f8e6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-24, -34, 48, 52, 8);
    ctx.fill();
    ctx.stroke();

    // Animated accordion chamber inside the glass housing
    const chH = 30 * squish;
    const chG = ctx.createLinearGradient(-16, -24, 16, 10);
    chG.addColorStop(0, '#1e4e54');
    chG.addColorStop(0.5, af > 0.68 ? '#ffd87a' : '#3adbc0');
    chG.addColorStop(1, '#ff731a');
    ctx.fillStyle = chG;
    ctx.beginPath();
    ctx.roundRect(-14, 12 - Math.max(8, chH * af + 6), 28, Math.max(8, chH * af + 6), 4);
    ctx.fill();

    // Specular diagonal glass streak across the chamber
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, -26);
    ctx.lineTo(10, -8);
    ctx.stroke();

    // Live circular brass airflow dial above the housing
    ctx.fillStyle = '#0d131a';
    ctx.strokeStyle = '#ffd07a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -44, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const dialA = lerp(-Math.PI * 1.15, Math.PI * 0.15, af);
    ctx.strokeStyle = af > 0.72 ? '#ff6a28' : '#4cf2d6';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.lineTo(Math.cos(dialA) * 9, -44 + Math.sin(dialA) * 9);
    ctx.stroke();

    ctx.fillStyle = '#fff5e0';
    ctx.font = 'bold 9.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(vb.tankPressure || P_ATM)} kPa`, 0, 29);
    ctx.fillStyle = '#7fffe8';
    ctx.font = 'bold 8.5px ui-monospace, Menlo, monospace';
    ctx.fillText(`${Math.round(vb.airflowLs || 0)} L/s`, 0, 40);

    ctx.restore();
  }

  function stepAirBladders(dt) {
    const p = state.player;
    for (const bl of state.airBladders) {
      if (bl.cooldown > 0) bl.cooldown = Math.max(0, bl.cooldown - dt);
      if (bl.glow > 0) bl.glow = Math.max(0, bl.glow - dt * 2.4);

      // Springy re-inflation physics
      const springForce = -bl.compress * 32;
      const damp = -bl.compressVel * 7.2;
      bl.compressVel += (springForce + damp) * dt;
      bl.compress = clamp(bl.compress + bl.compressVel * dt, -0.14, 1.0);

      // Range & hover prompts
      bl.inRange = Boolean(p && dist(p.x, p.y, bl.x, bl.y) < 118);
      bl.hovered = Boolean(state.pointer.inside && dist(state.pointer.x, state.pointer.y, bl.x, bl.y) < 42);

      // Player stomping/jumping directly down onto an air bladder compresses it!
      if (p && bl.cooldown <= 0 && p.vy > 180) {
        const d = dist(p.x, p.y + 12, bl.x, bl.y - 4);
        if (d < 34) {
          p.vy = -340;
          p.grounded = false;
          triggerAirBladder(bl, 0.92, true);
        }
      }
    }
  }

  function drawAirBladders() {
    for (const bl of state.airBladders) {
      ctx.save();
      ctx.translate(bl.x, bl.y);

      const activeHighlight = bl.inRange || bl.hovered;
      const ready = bl.cooldown <= 0;

      // Ground halo when player is in E-key range or mouse hovers
      if (activeHighlight) {
        const halo = ctx.createRadialGradient(0, 0, 10, 0, 0, 56);
        halo.addColorStop(0, ready ? 'rgba(76, 242, 214, 0.36)' : 'rgba(255, 160, 72, 0.2)');
        halo.addColorStop(1, 'rgba(76, 242, 214, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, 56, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle directional air guide chevrons streaming out of the nozzle
      ctx.save();
      ctx.rotate(bl.angle);
      ctx.strokeStyle = ready ? 'rgba(116, 252, 232, 0.38)' : 'rgba(255, 172, 92, 0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const ph = (state.time * 1.4 + i / 3) % 1;
        const cx = 32 + ph * 64;
        ctx.globalAlpha = Math.sin(ph * Math.PI) * (activeHighlight ? 0.9 : 0.48);
        ctx.beginPath();
        ctx.moveTo(cx - 6, -8);
        ctx.lineTo(cx + 3, 0);
        ctx.lineTo(cx - 6, 8);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Heavy obsidian/brass mounting pedestal
      ctx.fillStyle = '#1b161f';
      ctx.strokeStyle = '#d49a52';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-24, -18, 22, 36, 5);
      ctx.fill();
      ctx.stroke();

      // Accordion-pleated pressurized air bladder (squishes on compression!)
      const scaleLen = 1 - bl.compress * 0.56;
      const scaleRad = 1 + bl.compress * 0.22;
      const len = 34 * scaleLen;

      const bg = ctx.createLinearGradient(-10, -20 * scaleRad, len, 20 * scaleRad);
      bg.addColorStop(0, '#1e353d');
      bg.addColorStop(0.45, bl.glow > 0.2 ? '#78ffe4' : '#3d241f');
      bg.addColorStop(1, bl.glow > 0.2 ? '#fff2be' : '#ff7b29');
      ctx.fillStyle = bg;

      // Pleat contour
      ctx.beginPath();
      ctx.moveTo(-4, -15 * scaleRad);
      ctx.lineTo(len * 0.35, -21 * scaleRad);
      ctx.lineTo(len * 0.72, -13 * scaleRad);
      ctx.lineTo(len + 6, -9);
      ctx.lineTo(len + 6, 9);
      ctx.lineTo(len * 0.72, 13 * scaleRad);
      ctx.lineTo(len * 0.35, 21 * scaleRad);
      ctx.lineTo(-4, 15 * scaleRad);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = activeHighlight ? '#8fffe9' : '#ffc272';
      ctx.lineWidth = activeHighlight ? 2.4 : 1.8;
      ctx.stroke();

      // Brass pleat ribs
      ctx.strokeStyle = 'rgba(255, 218, 154, 0.5)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(len * 0.35, -20 * scaleRad);
      ctx.lineTo(len * 0.35, 20 * scaleRad);
      ctx.moveTo(len * 0.72, -12 * scaleRad);
      ctx.lineTo(len * 0.72, 12 * scaleRad);
      ctx.stroke();

      // Glowing nozzle collar
      ctx.fillStyle = ready ? '#4cf2d6' : '#8a5d42';
      ctx.beginPath();
      ctx.roundRect(len + 4, -10, 8, 20, 2);
      ctx.fill();
      ctx.restore();

      // Interactive [E] / Click prompt floating above the bladder
      if (activeHighlight && state.mode === 'playing') {
        const bob = Math.sin(state.time * 5.2) * 3;
        const label = bl.inRange ? 'E / Click' : 'Click';
        const pillW = bl.inRange ? 68 : 44;
        ctx.save();
        ctx.translate(0, -44 + bob);
        ctx.fillStyle = 'rgba(9, 14, 22, 0.88)';
        ctx.strokeStyle = ready ? '#4cf2d6' : '#ff9a42';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(-pillW * 0.5, -11, pillW, 21, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = ready ? '#b8fff2' : '#ffd2a0';
        ctx.font = 'bold 10.5px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  // ── Core Physics Step ──────────────────────────────────────────────────
  function stepPhysics(dt) {
    const subDt = dt / SUB_STEPS;
    const isInhaling = (state.pointer.rightDown || state.keys.shift) && state.spawnMode === 'none';

    if (isInhaling) {
      applyInhale(dt);
    }

    stepAirBladders(dt);
    stepBellowsSystem(dt);
    stepForgeHearths(dt);
    stepCleavagePlanes(dt);

    if (state.mode === 'playing') {
      stepPlayer(dt);
    }

    // Update sliding gates & plates first
    for (const plate of state.plates) {
      let triggered = false;
      const px0 = plate.x - plate.w * 0.55;
      const px1 = plate.x + plate.w * 0.55;
      if (state.player && state.player.x > px0 && state.player.x < px1 &&
          Math.abs(state.player.y + state.player.h * 0.5 - plate.y) < 32) {
        triggered = true;
      }
      for (const b of state.boxes) {
        if (!b.alive) continue;
        if (b.x > px0 && b.x < px1 && Math.abs(b.y + b.h * 0.5 - plate.y) < 34) {
          triggered = true;
          break;
        }
      }
      if (!triggered) {
        for (const c of state.circles) {
          if (!c.alive || c.type === 'pendulum') continue;
          if (c.x > px0 && c.x < px1 && Math.abs(c.y + c.r - plate.y) < 30) {
            triggered = true;
            break;
          }
        }
      }
      plate.pressed = triggered;
      plate.pressAnim = lerp(plate.pressAnim, triggered ? 1 : 0, Math.min(1, dt * 10));
    }

    for (const p of state.platforms) {
      if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 4);
      if (p.kind === 'gate') {
        const active = state.plates.some((pl) => pl.gateId === p.gateId && pl.pressed);
        if (active && !p.wasOpen) {
          p.wasOpen = true;
          audio.playGateOpen();
          spawnFloatText(p.x, p.y - 60, 'GATE OPEN', '#38f2c8');
          spawnParticles(p.x, p.y, 16, {
            speedMin: 40, speedMax: 160,
            colors: ['#38f2c8', '#b8fff0', '#ffbe6b'],
            gravity: -60,
          });
        }
        p.openProgress = lerp(p.openProgress, active ? 1 : 0, Math.min(1, dt * 3.8));
        p.y = lerp(p.closedY, p.openY, p.openProgress);
      }
    }

    // Update bomb fuses
    for (const c of state.circles) {
      if (c.alive && c.type === 'bomb' && c.fuse >= 0) {
        c.fuse -= dt;
        if (Math.random() < 0.7) {
          spawnParticles(c.x, c.y - c.r, 1, {
            speedMin: 40, speedMax: 130,
            colors: ['#fff2b0', '#ff8c2b', '#ff3b14'],
            lifeMin: 0.15, lifeMax: 0.35,
            gravity: -90,
          });
        }
        if (c.fuse <= 0) detonateBomb(c);
      }
    }

    // Sub-stepped rigid body integration
    for (let s = 0; s < SUB_STEPS; s++) {
      // 1. Apply forces & integrate circles
      for (const c of state.circles) {
        if (!c.alive) continue;
        c.vy += GRAVITY * subDt;

        // Thermal updraft vents (boosted by connected Vitric Edge Bellows airflow!)
        const airflowBoost = 1 + (state.forgeAirflow - 0.2) * 0.9;
        for (const v of state.vents) {
          if (Math.abs(c.x - v.x) < v.w * 0.5 + c.r * 0.3 &&
              c.y < v.y + v.h * 0.5 && c.y > v.y - v.h * 0.5) {
            const lift = c.type === 'pendulum' ? 0.35 : c.type === 'orb' ? 1.18 : 1.0;
            c.vy -= v.strength * airflowBoost * lift * subDt;
            c.heat = Math.min(1.35, c.heat + subDt * (0.8 + state.forgeAirflow * 0.6));
          }
        }

        // Mild air drag
        c.vx *= Math.pow(c.friction, subDt * 60);
        c.vy *= Math.pow(0.996, subDt * 60);

        const sp = Math.hypot(c.vx, c.vy);
        if (sp > MAX_CIRCLE_SPEED) {
          c.vx = (c.vx / sp) * MAX_CIRCLE_SPEED;
          c.vy = (c.vy / sp) * MAX_CIRCLE_SPEED;
        }

        c.x += c.vx * subDt;
        c.y += c.vy * subDt;
        c.angle += c.angVel * subDt;
      }

      // 2. Apply forces & integrate boxes
      for (const b of state.boxes) {
        if (!b.alive) continue;
        b.vy += GRAVITY * subDt;

        for (const v of state.vents) {
          if (Math.abs(b.x - v.x) < v.w * 0.5 &&
              b.y < v.y + v.h * 0.5 && b.y > v.y - v.h * 0.5) {
            b.vy -= v.strength * 0.62 * subDt;
          }
        }

        b.vx *= Math.pow(0.99, subDt * 60);
        b.vy *= Math.pow(0.995, subDt * 60);
        b.angVel *= Math.pow(0.96, subDt * 60);

        const sp = Math.hypot(b.vx, b.vy);
        if (sp > MAX_CRATE_SPEED) {
          b.vx = (b.vx / sp) * MAX_CRATE_SPEED;
          b.vy = (b.vy / sp) * MAX_CRATE_SPEED;
        }

        b.x += b.vx * subDt;
        b.y += b.vy * subDt;
        b.angle += b.angVel * subDt;
      }

      // 3. Integrate levers (see-saws)
      for (const l of state.levers) {
        l.angVel += -l.angle * l.spring * subDt;
        l.angVel *= Math.pow(0.965, subDt * 60);
        l.angle += l.angVel * subDt;
        if (l.angle < l.minAngle) {
          l.angle = l.minAngle;
          if (l.angVel < 0) l.angVel *= -0.25;
        } else if (l.angle > l.maxAngle) {
          l.angle = l.maxAngle;
          if (l.angVel > 0) l.angVel *= -0.25;
        }
      }

      // 4. Enforce pendulum distance constraints
      for (const pen of state.pendulums) {
        const bob = pen.bob;
        const dx = bob.x - pen.ax;
        const dy = bob.y - pen.ay;
        const d = Math.hypot(dx, dy);
        if (d > 0.001) {
          const nx = dx / d;
          const ny = dy / d;
          bob.x = pen.ax + nx * pen.length;
          bob.y = pen.ay + ny * pen.length;
          const radialV = bob.vx * nx + bob.vy * ny;
          if (radialV > 0) {
            bob.vx -= radialV * nx;
            bob.vy -= radialV * ny;
          }
          // Subtle pendulum damping
          bob.vx *= Math.pow(0.999, subDt * 60);
          bob.vy *= Math.pow(0.999, subDt * 60);
        }
      }

      // 5. World boundary walls (left, right, ceiling)
      for (const c of state.circles) {
        if (!c.alive) continue;
        if (c.x < c.r + 8) { c.x = c.r + 8; if (c.vx < 0) c.vx *= -0.62; }
        if (c.x > WORLD_W - c.r - 8) { c.x = WORLD_W - c.r - 8; if (c.vx > 0) c.vx *= -0.62; }
        if (c.y < c.r + 8) { c.y = c.r + 8; if (c.vy < 0) c.vy *= -0.62; }
      }
      for (const b of state.boxes) {
        if (!b.alive) continue;
        const hw = Math.min(b.w, b.h) * 0.5;
        if (b.x < hw + 8) { b.x = hw + 8; if (b.vx < 0) b.vx *= -0.35; }
        if (b.x > WORLD_W - hw - 8) { b.x = WORLD_W - hw - 8; if (b.vx > 0) b.vx *= -0.35; }
        if (b.y < hw + 8) { b.y = hw + 8; if (b.vy < 0) b.vy *= -0.35; }
      }

      // 6. Circles vs Static Platforms (including breakable & gates)
      for (const c of state.circles) {
        if (!c.alive) continue;
        for (const p of state.platforms) {
          if (!p.alive) continue;
          const hit = collideCircleWithOBB(c, p.x, p.y, p.w, p.h, p.angle, p.kind === 'glass' ? 0.72 : c.restitution * 0.85, null);
          if (hit && hit.speed > 110) {
            if (p.kind === 'glass' && (c.type === 'pendulum' || hit.speed > 210)) {
              shatterPlatform(p);
            } else if (p.kind === 'glass') {
              audio.playChime(1.6);
              p.flash = 1;
            } else if (p.kind === 'breakable' && (c.type === 'pendulum' || hit.speed > 340)) {
              const dmg = c.type === 'pendulum' ? 2 : 1;
              p.hp -= dmg;
              p.flash = 1;
              state.shake = Math.max(state.shake, 5);
              spawnParticles(hit.cx, hit.cy, 8, { speedMin: 60, speedMax: 180, colors: ['#ff8a36', '#704438'] });
              if (p.hp <= 0) shatterPlatform(p);
            } else {
              audio.playImpact(hit.speed, p.kind === 'iron' || p.kind === 'gate');
            }
            if (c.type === 'bomb' && hit.speed > 260 && c.fuse < 0) {
              c.fuse = 0.16;
            }
          }
        }
      }

      // 7. Circles vs Levers
      for (const c of state.circles) {
        if (!c.alive) continue;
        for (const l of state.levers) {
          const hit = collideCircleWithOBB(c, l.px, l.py, l.w, l.h, l.angle, c.restitution * 0.72, { kind: 'lever', ref: l });
          if (hit && hit.speed > 120) audio.playImpact(hit.speed, true);
        }
      }

      // 8. Boxes vs Static Platforms & Levers
      for (const b of state.boxes) {
        if (!b.alive) continue;
        for (const p of state.platforms) {
          if (!p.alive) continue;
          const sp = collideBoxCornersWithOBB(b, p.x, p.y, p.w, p.h, p.angle, b.restitution, null);
          if (sp > 140) audio.playImpact(sp, p.kind === 'iron');
        }
        for (const l of state.levers) {
          collideBoxCornersWithOBB(b, l.px, l.py, l.w, l.h, l.angle, b.restitution * 0.7, l);
        }
      }

      // 9. Box vs Box
      for (let i = 0; i < state.boxes.length; i++) {
        const a = state.boxes[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < state.boxes.length; j++) {
          const b = state.boxes[j];
          if (!b.alive) continue;
          collideBoxPair(a, b);
        }
      }

      // 10. Circles vs Boxes
      for (const c of state.circles) {
        if (!c.alive) continue;
        for (const b of state.boxes) {
          if (!b.alive) continue;
          const hit = collideCircleWithOBB(c, b.x, b.y, b.w, b.h, b.angle, Math.max(c.restitution * 0.7, 0.35), { kind: 'box', ref: b });
          if (hit && hit.speed > 110) {
            audio.playImpact(hit.speed, c.type === 'pendulum');
            if (c.type === 'bomb' && hit.speed > 260 && c.fuse < 0) c.fuse = 0.2;
          }
        }
      }

      // 11. Circles vs Circles
      for (let i = 0; i < state.circles.length; i++) {
        const a = state.circles[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < state.circles.length; j++) {
          const b = state.circles[j];
          if (!b.alive) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const minDist = a.r + b.r;
          if (d < minDist && d > 0.0001) {
            const nx = dx / d;
            const ny = dy / d;
            const pen = minDist - d;
            const totalInv = a.invMass + b.invMass;
            a.x -= nx * pen * (a.invMass / totalInv);
            a.y -= ny * pen * (a.invMass / totalInv);
            b.x += nx * pen * (b.invMass / totalInv);
            b.y += ny * pen * (b.invMass / totalInv);

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              const e = Math.min(a.restitution, b.restitution) + 0.12;
              const imp = -(1 + e) * vn / totalInv;
              a.vx -= imp * nx * a.invMass;
              a.vy -= imp * ny * a.invMass;
              b.vx += imp * nx * b.invMass;
              b.vy += imp * ny * b.invMass;
              const impactSp = -vn;
              if (impactSp > 120) {
                audio.playImpact(impactSp, a.type === 'pendulum' || b.type === 'pendulum');
                if ((a.type === 'bomb' || b.type === 'bomb') && impactSp > 210) {
                  if (a.type === 'bomb' && a.fuse < 0) a.fuse = 0.08;
                  if (b.type === 'bomb' && b.fuse < 0) b.fuse = 0.08;
                }
              }
            }
          }
        }
      }

      // 12. Crystal Chime Bumpers
      for (const bm of state.bumpers) {
        for (const c of state.circles) {
          if (!c.alive) continue;
          const dx = c.x - bm.x;
          const dy = c.y - bm.y;
          const d = Math.hypot(dx, dy);
          const minDist = bm.r + c.r;
          if (d < minDist && d > 0.0001) {
            const nx = dx / d;
            const ny = dy / d;
            c.x = bm.x + nx * minDist;
            c.y = bm.y + ny * minDist;
            const vn = c.vx * nx + c.vy * ny;
            const kick = Math.max(410, -vn * 1.24);
            c.vx = (c.vx - vn * nx) + nx * kick;
            c.vy = (c.vy - vn * ny) + ny * kick;
            bm.flash = 1.0;
            audio.playChime(bm.pitch || 1);
            spawnShockwave(bm.x, bm.y, bm.r + 48, 'rgba(72, 245, 210, 0.9)', 4, 0.25);
            spawnParticles(bm.x + nx * bm.r, bm.y + ny * bm.r, 10, {
              speedMin: 80, speedMax: 240,
              colors: ['#38f2c8', '#b8fff0', '#ffd984'],
              gravity: 80,
            });
          }
        }
      }

      // 13. Crucible basin collision walls & capture zone
      if (state.crucible) {
        const cr = state.crucible;
        // Left & right slanted lip walls so orbs roll smoothly into the bowl
        const lipWalls = [
          { x: cr.x - cr.w * 0.54, y: cr.y + 8, w: 12, h: 42, angle: -0.22 },
          { x: cr.x + cr.w * 0.54, y: cr.y + 8, w: 12, h: 42, angle: 0.22 },
          { x: cr.x, y: cr.y + 28, w: cr.w, h: 12, angle: 0 },
        ];
        for (const c of state.circles) {
          if (!c.alive || c.type === 'pendulum') continue;
          for (const lw of lipWalls) {
            collideCircleWithOBB(c, lw.x, lw.y, lw.w, lw.h, lw.angle, 0.35, null);
          }
          // Gentle magnetic settle funnel when an Ember Core enters the crucible mouth
          if (c.type === 'orb') {
            const dx = cr.x - c.x;
            const dy = (cr.y + 2) - c.y;
            const d = Math.hypot(dx, dy);
            if (d < 82) {
              cr.glow = Math.min(1, cr.glow + subDt * 3.5);
              c.vx += dx * 9.5 * subDt;
              c.vy += dy * 6.5 * subDt;
              c.vx *= Math.pow(0.86, subDt * 20);
              c.vy *= Math.pow(0.86, subDt * 20);
            }
          }
        }
      }

      // 14. Lava hazard check
      for (const c of state.circles) {
        if (!c.alive) continue;
        if (c.y + c.r > LAVA_Y) {
          if (c.type === 'bomb') {
            detonateBomb(c);
          } else if (c.type === 'orb') {
            audio.playSizzle();
            spawnParticles(c.x, LAVA_Y, 26, {
              speedMin: 80, speedMax: 290,
              angleMin: -Math.PI + 0.3, angleMax: -0.3,
              colors: ['#fff2be', '#ff982b', '#ff3b14', '#ffffff'],
              sizeMin: 2, sizeMax: 6,
              lifeMin: 0.3, lifeMax: 0.75,
              gravity: 320,
            });
            spawnShockwave(c.x, LAVA_Y, 75, 'rgba(255, 160, 70, 0.8)', 4, 0.3);
            c.alive = false;
            if (c === state.coreRef && !LEVELS[state.levelIdx].sandbox) {
              spawnFloatText(c.x, LAVA_Y - 38, 'VAPORIZED!', '#ff7645');
              state.respawnTimer = 0.82;
            }
          }
        }
      }
      for (const b of state.boxes) {
        if (!b.alive) continue;
        if (b.y > LAVA_Y + 6) {
          audio.playSizzle();
          spawnParticles(b.x, LAVA_Y, 18, {
            speedMin: 60, speedMax: 220,
            angleMin: -Math.PI + 0.35, angleMax: -0.35,
            colors: ['#ff8828', '#ffcf66', '#4a3028'],
            gravity: 260,
          });
          b.alive = false;
        }
      }
    } // end sub-steps

    // Update trails & bumper glow
    for (const c of state.circles) {
      if (!c.alive) continue;
      if (c.type === 'orb' || c.type === 'pendulum' || c.type === 'bomb') {
        c.trail.push({ x: c.x, y: c.y });
        if (c.trail.length > 14) c.trail.shift();
      }
      c.heat = lerp(c.heat, c.type === 'orb' ? 1.0 : 0.35, Math.min(1, dt * 1.4));
    }
    for (const bm of state.bumpers) {
      if (bm.flash > 0) bm.flash = Math.max(0, bm.flash - dt * 4.5);
    }

    // Check Crucible win condition (non-sandbox levels)
    const def = LEVELS[state.levelIdx];
    if (state.crucible && !def.sandbox && state.coreRef && state.coreRef.alive) {
      const d = dist(state.coreRef.x, state.coreRef.y, state.crucible.x, state.crucible.y + 4);
      const speed = Math.hypot(state.coreRef.vx, state.coreRef.vy);
      state.crucible.glow = lerp(state.crucible.glow, d < 120 ? 1 : 0.25, Math.min(1, dt * 4));
      if (d < 44 && speed < 260) {
        state.winHoldTimer += dt;
        if (Math.random() < 0.65) {
          spawnParticles(state.crucible.x, state.crucible.y, 2, {
            speedMin: 40, speedMax: 150,
            angleMin: -Math.PI, angleMax: 0,
            colors: ['#38f2c8', '#bafff0', '#ffe28a'],
            gravity: -120,
          });
        }
        if (state.winHoldTimer >= 0.42) {
          triggerLevelWin();
        }
      } else {
        state.winHoldTimer = Math.max(0, state.winHoldTimer - dt * 2);
      }
    } else if (state.crucible && def.sandbox) {
      // Sandbox fun chime when any orb lands in crucible!
      for (const c of state.circles) {
        if (c.alive && c.type === 'orb') {
          if (dist(c.x, c.y, state.crucible.x, state.crucible.y + 4) < 38 && Math.random() < 0.08) {
            spawnParticles(state.crucible.x, state.crucible.y, 4, {
              speedMin: 60, speedMax: 180,
              angleMin: -Math.PI, angleMax: 0,
              colors: ['#38f2c8', '#ffd573'],
              gravity: -90,
            });
          }
        }
      }
    }

    // Auto respawn if core fell into lava
    if (state.respawnTimer > 0) {
      state.respawnTimer -= dt;
      if (state.respawnTimer <= 0) {
        loadLevel(state.levelIdx, false);
      }
    }
  }

  function triggerLevelWin() {
    if (state.mode === 'win') return;
    state.mode = 'win';
    audio.setInhaleActive(false);
    audio.playWin();
    state.shake = 6;
    spawnShockwave(state.crucible.x, state.crucible.y, 240, 'rgba(56, 242, 200, 0.9)', 8, 0.6);
    spawnParticles(state.crucible.x, state.crucible.y, 55, {
      speedMin: 90, speedMax: 420,
      colors: ['#38f2c8', '#bafff0', '#ffd56e', '#ff8b2b'],
      sizeMin: 3, sizeMax: 7,
      lifeMin: 0.45, lifeMax: 1.2,
      gravity: 160,
    });

    const def = LEVELS[state.levelIdx];
    let stars = 1;
    if (def.par) {
      if (state.blasts <= def.par) stars = 3;
      else if (state.blasts <= def.par + 2) stars = 2;
    } else {
      stars = 3;
    }

    ui.winTitle.textContent = state.levelIdx === LEVELS.length - 2 ? 'Master Smith!' : `${def.name} Cleared!`;
    ui.winStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    ui.winBlasts.textContent = String(state.blasts);
    ui.winTime.textContent = `${state.elapsed.toFixed(1)}s`;
    ui.winPar.textContent = def.par ? String(def.par) : '—';
    ui.btnNext.textContent = state.levelIdx < LEVELS.length - 2 ? 'Next Forge →' : 'Open Sandbox →';
    ui.overlayWin.classList.remove('hidden');
  }

  // ── Visual Effects Update ──────────────────────────────────────────────
  function updateEffects(dt) {
    state.time += dt;
    state.shake = Math.max(0, state.shake - dt * 28);
    state.bellowsAnim.recoil = Math.max(0, state.bellowsAnim.recoil - dt * 6);

    // Ambient embers
    for (const e of state.ambientEmbers) {
      e.x += (e.vx + Math.sin(state.time * 1.3 + e.phase) * 14) * dt;
      e.y += e.vy * dt;
      if (e.y < -10) {
        e.y = LAVA_Y + rand(-6, 12);
        e.x = rand(0, WORLD_W);
      }
      if (e.x < -10) e.x = WORLD_W + 8;
      if (e.x > WORLD_W + 10) e.x = -8;
    }

    // Lava bubbles
    for (const b of state.lavaBubbles) {
      b.t += dt * b.speed;
      if (b.t > Math.PI * 2) {
        b.t -= Math.PI * 2;
        b.x = rand(28, WORLD_W - 28);
      }
    }

    // Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Shockwaves
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const s = state.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        state.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - s.life / s.maxLife;
      s.r = lerp(12, s.maxR, 1 - Math.pow(1 - prog, 2.6));
    }

    // Debris
    for (let i = state.debris.length - 1; i >= 0; i--) {
      const d = state.debris[i];
      d.life -= dt;
      if (d.life <= 0 || d.y > WORLD_H + 40) {
        state.debris.splice(i, 1);
        continue;
      }
      d.vy += 680 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle += d.angVel * dt;
    }

    // Float texts
    for (let i = state.floatTexts.length - 1; i >= 0; i--) {
      const ft = state.floatTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        state.floatTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
    }

    // Thermal vent ambient sparks
    if (Math.random() < 0.72) {
      for (const v of state.vents) {
        if (Math.random() < 0.55) {
          state.particles.push({
            x: v.x + rand(-v.w * 0.44, v.w * 0.44),
            y: v.y + v.h * 0.46,
            vx: rand(-18, 18),
            vy: rand(-260, -420),
            life: rand(0.45, 0.95),
            maxLife: 1,
            r: rand(2, 4.2),
            color: Math.random() > 0.3 ? 'rgba(255, 190, 96, 0.85)' : 'rgba(255, 240, 200, 0.8)',
            gravity: -110,
            drag: 0.99,
          });
          state.particles[state.particles.length - 1].maxLife = state.particles[state.particles.length - 1].life;
        }
      }
    }
  }

  // ── Rendering ──────────────────────────────────────────────────────────
  function drawQuarryBackdrop() {
    // Full-bleed cached volcanic glass quarry across entire viewport
    if (quarryCache) {
      ctx.drawImage(quarryCache, 0, 0, view.w, view.h);
    } else {
      ctx.fillStyle = '#090b12';
      ctx.fillRect(0, 0, view.w, view.h);
    }

    // Pulsing magma fissure veins running along the quarry walls
    const pulse = 0.22 + Math.sin(state.time * 1.9) * 0.08;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 102, 32, ${pulse})`;
    ctx.lineWidth = 2.2;
    ctx.shadowColor = '#ff6a1e';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(view.w * 0.17, view.h * 0.16);
    ctx.lineTo(view.w * 0.14, view.h * 0.44);
    ctx.lineTo(view.w * 0.18, view.h * 0.78);
    ctx.moveTo(view.w * 0.82, view.h * 0.15);
    ctx.lineTo(view.w * 0.86, view.h * 0.45);
    ctx.lineTo(view.w * 0.83, view.h * 0.81);
    ctx.stroke();

    // Subtle shimmering teal glass highlights drifting along obsidian edges
    const shimmer = 0.16 + Math.sin(state.time * 2.4 + 1.2) * 0.08;
    ctx.strokeStyle = `rgba(112, 252, 234, ${shimmer})`;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = '#4cf2d6';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(view.w * 0.12, view.h * 0.32);
    ctx.lineTo(view.w * 0.16, view.h * 0.49);
    ctx.moveTo(view.w * 0.88, view.h * 0.36);
    ctx.lineTo(view.w * 0.84, view.h * 0.54);
    ctx.moveTo(view.w * 0.35, view.h * 0.49);
    ctx.lineTo(view.w * 0.31, view.h * 0.64);
    ctx.moveTo(view.w * 0.67, view.h * 0.44);
    ctx.lineTo(view.w * 0.63, view.h * 0.61);
    ctx.stroke();
    ctx.restore();
  }

  function drawBackground() {
    // Subtle cyan crucible glow inside the world chamber
    if (state.crucible) {
      const cr = state.crucible;
      const cg = ctx.createRadialGradient(cr.x, cr.y, 14, cr.x, cr.y, 290);
      cg.addColorStop(0, `rgba(76, 242, 214, ${0.16 + cr.glow * 0.16})`);
      cg.addColorStop(1, 'rgba(76, 242, 214, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    }

    // Floating warm embers & cool shimmering volcanic glass dust motes
    for (let i = 0; i < state.ambientEmbers.length; i++) {
      const e = state.ambientEmbers[i];
      const flicker = 0.6 + 0.4 * Math.sin(state.time * 4.5 + e.phase);
      if (i % 4 === 0) {
        // Faceted glass-dust glint
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(state.time * 0.9 + e.phase);
        ctx.fillStyle = `rgba(148, 255, 240, ${e.alpha * flicker * 0.72})`;
        const s = e.r * 1.1;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.65, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.65, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = `rgba(255, 168, 72, ${e.alpha * flicker})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Delicate vitric boundary line marking the active physics arena during gameplay
    if (state.mode !== 'title') {
      ctx.save();
      ctx.strokeStyle = 'rgba(118, 242, 224, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(4, LAVA_Y);
      ctx.lineTo(4, 4);
      ctx.lineTo(WORLD_W - 4, 4);
      ctx.lineTo(WORLD_W - 4, LAVA_Y);
      ctx.stroke();

      // Corner glass brackets
      ctx.strokeStyle = 'rgba(255, 198, 112, 0.52)';
      ctx.lineWidth = 2.5;
      const b = 22;
      ctx.beginPath();
      ctx.moveTo(4, 4 + b); ctx.lineTo(4, 4); ctx.lineTo(4 + b, 4);
      ctx.moveTo(WORLD_W - 4 - b, 4); ctx.lineTo(WORLD_W - 4, 4); ctx.lineTo(WORLD_W - 4, 4 + b);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawVents() {
    for (const v of state.vents) {
      const topY = v.y - v.h * 0.5;
      const botY = v.y + v.h * 0.5;
      const grad = ctx.createLinearGradient(0, botY, 0, topY);
      grad.addColorStop(0, 'rgba(255, 128, 36, 0.28)');
      grad.addColorStop(0.55, 'rgba(255, 186, 92, 0.10)');
      grad.addColorStop(1, 'rgba(255, 224, 165, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(v.x - v.w * 0.5, topY, v.w, v.h);

      // Rising wind chevron ribbons
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 210, 128, 0.32)';
      ctx.lineWidth = 2;
      const count = 5;
      for (let i = 0; i < count; i++) {
        const phase = ((state.time * 0.9 + i / count) % 1);
        const ry = lerp(botY - 12, topY + 18, phase);
        const alpha = Math.sin(phase * Math.PI);
        ctx.globalAlpha = alpha * 0.55;
        ctx.beginPath();
        ctx.moveTo(v.x - v.w * 0.32, ry + 12);
        ctx.lineTo(v.x, ry);
        ctx.lineTo(v.x + v.w * 0.32, ry + 12);
        ctx.stroke();
      }
      ctx.restore();

      // Base grate glow
      ctx.fillStyle = '#3b2016';
      ctx.fillRect(v.x - v.w * 0.48, LAVA_Y - 10, v.w * 0.96, 12);
    }
  }

  function drawQuarryRocksAndStalactites() {
    ctx.save();
    // Hanging jagged obsidian stalactites along the upper quarry ceiling
    const spikes = [
      { x: 64, w: 34, h: 48 },
      { x: 158, w: 22, h: 32 },
      { x: 268, w: 40, h: 56 },
      { x: 408, w: 28, h: 38 },
      { x: 560, w: 36, h: 44 },
      { x: 706, w: 24, h: 30 },
      { x: 842, w: 42, h: 54 },
      { x: 968, w: 26, h: 36 },
      { x: 1094, w: 38, h: 52 },
    ];
    for (let i = 0; i < spikes.length; i++) {
      const sp = spikes[i];
      const sg = ctx.createLinearGradient(sp.x, 0, sp.x, sp.h);
      sg.addColorStop(0, '#0a0f18');
      sg.addColorStop(0.65, '#131b26');
      sg.addColorStop(1, i % 2 === 0 ? '#1b474a' : '#3a1f1b');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(sp.x - sp.w * 0.5, 0);
      ctx.lineTo(sp.x + sp.w * 0.5, 0);
      ctx.lineTo(sp.x + sp.w * 0.14, sp.h * 0.65);
      ctx.lineTo(sp.x, sp.h);
      ctx.lineTo(sp.x - sp.w * 0.18, sp.h * 0.58);
      ctx.closePath();
      ctx.fill();

      // Vitric glass edge glint
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(116, 252, 232, 0.34)' : 'rgba(255, 162, 84, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sp.x - sp.w * 0.5, 0);
      ctx.lineTo(sp.x - sp.w * 0.18, sp.h * 0.58);
      ctx.lineTo(sp.x, sp.h);
      ctx.stroke();
    }

    // Small decorative volcanic glass crystal clusters sprouting on basalt ledges
    for (const p of state.platforms) {
      if (!p.alive || p.kind !== 'basalt' || p.w < 160 || Math.abs(p.angle) > 0.05) continue;
      const topY = p.y - p.h * 0.5;
      const clusterX = p.x - p.w * 0.42;
      const shards = [
        { ox: -10, w: 10, h: 20, tilt: -0.26 },
        { ox: 0, w: 12, h: 28, tilt: 0.06 },
        { ox: 9, w: 9, h: 17, tilt: 0.3 },
      ];
      for (const sh of shards) {
        ctx.save();
        ctx.translate(clusterX + sh.ox, topY + 2);
        ctx.rotate(sh.tilt);
        ctx.fillStyle = 'rgba(22, 54, 62, 0.85)';
        ctx.strokeStyle = 'rgba(104, 248, 228, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-sh.w * 0.5, 0);
        ctx.lineTo(0, -sh.h);
        ctx.lineTo(sh.w * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawPlatforms() {
    for (const p of state.platforms) {
      if (!p.alive) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      const hw = p.w * 0.5;
      const hh = p.h * 0.5;

      // Sculpted jagged volcanic underside for basalt ledges (quarried cliff look)
      if (p.kind === 'basalt' && p.w >= 140 && p.h <= 70) {
        const teeth = Math.max(4, Math.floor(p.w / 56));
        ctx.fillStyle = '#0e1118';
        ctx.beginPath();
        ctx.moveTo(-hw + 4, hh - 2);
        for (let i = 0; i < teeth; i++) {
          const tx = -hw + ((i + 0.5) / teeth) * p.w;
          const depth = 16 + ((i * 37 + Math.round(p.x)) % 22);
          ctx.lineTo(tx, hh + depth);
          const nx = -hw + ((i + 1) / teeth) * p.w;
          ctx.lineTo(nx, hh + (i === teeth - 1 ? -2 : 4));
        }
        ctx.lineTo(hw - 4, hh - 2);
        ctx.closePath();
        ctx.fill();

        // Warm magma rim reflection underneath basalt overhangs
        ctx.strokeStyle = 'rgba(255, 114, 38, 0.34)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
      ctx.fillRect(-hw + 3, -hh + 6, p.w, p.h);

      if (p.kind === 'glass') {
        // Translucent faceted volcanic glass rock obstacle
        const gg = ctx.createLinearGradient(-hw, -hh, hw, hh);
        gg.addColorStop(0, p.flash > 0 ? 'rgba(235,255,252,0.95)' : 'rgba(92, 240, 224, 0.72)');
        gg.addColorStop(0.45, 'rgba(18, 62, 74, 0.88)');
        gg.addColorStop(1, 'rgba(24, 18, 28, 0.94)');
        ctx.fillStyle = gg;

        ctx.beginPath();
        ctx.moveTo(0, -hh - 4);
        ctx.lineTo(hw + 3, -hh * 0.25);
        ctx.lineTo(hw, hh);
        ctx.lineTo(-hw, hh);
        ctx.lineTo(-hw - 3, -hh * 0.15);
        ctx.closePath();
        ctx.fill();

        // Internal cleavage reflection planes
        ctx.fillStyle = 'rgba(168, 255, 246, 0.28)';
        ctx.beginPath();
        ctx.moveTo(0, -hh - 4);
        ctx.lineTo(hw * 0.45, -hh * 0.1);
        ctx.lineTo(-hw * 0.2, hh * 0.35);
        ctx.lineTo(-hw - 3, -hh * 0.15);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#9effef';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#4cf2d6';
        ctx.shadowBlur = 10 + p.flash * 14;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Warm orange bottom bounce inside the volcanic glass
        ctx.strokeStyle = 'rgba(255, 138, 52, 0.6)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-hw + 3, hh - 3);
        ctx.lineTo(hw - 3, hh - 3);
        ctx.stroke();

        ctx.restore();
        continue;
      }

      // Fill material
      if (p.kind === 'iron' || p.kind === 'gate') ctx.fillStyle = ironPattern;
      else if (p.kind === 'breakable') ctx.fillStyle = crackedPattern;
      else ctx.fillStyle = basaltPattern;

      ctx.beginPath();
      ctx.roundRect(-hw, -hh, p.w, p.h, 6);
      ctx.fill();

      // Rim bevel
      ctx.lineWidth = 2;
      if (p.kind === 'gate') {
        ctx.strokeStyle = p.wasOpen ? '#38f2c8' : '#d89b52';
      } else if (p.kind === 'breakable') {
        ctx.strokeStyle = p.flash > 0 ? '#fff2be' : '#ff8a36';
      } else if (p.kind === 'iron') {
        ctx.strokeStyle = 'rgba(180, 208, 226, 0.48)';
      } else {
        ctx.strokeStyle = 'rgba(132, 232, 220, 0.24)';
      }
      ctx.stroke();

      // Specular glass highlight lip along top surface
      ctx.fillStyle = p.kind === 'basalt' ? 'rgba(138, 252, 236, 0.16)' : 'rgba(255, 220, 175, 0.16)';
      ctx.fillRect(-hw + 4, -hh + 2, p.w - 8, 4);

      // Details per material
      if (p.kind === 'breakable') {
        // Glowing magma cracks
        ctx.strokeStyle = `rgba(255, 130, 42, ${0.7 + Math.sin(state.time * 5) * 0.2})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-hw * 0.4, -hh * 0.75);
        ctx.lineTo(hw * 0.2, -hh * 0.28);
        ctx.lineTo(-hw * 0.35, hh * 0.12);
        ctx.lineTo(hw * 0.42, hh * 0.65);
        ctx.moveTo(hw * 0.1, -hh * 0.25);
        ctx.lineTo(hw * 0.5, -hh * 0.5);
        ctx.stroke();
      } else if (p.kind === 'gate') {
        // Iron vault rivets & rune bar
        ctx.strokeStyle = p.wasOpen ? 'rgba(56,242,200,0.85)' : 'rgba(255,155,70,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -hh + 14);
        ctx.lineTo(0, hh - 14);
        ctx.stroke();
      } else if (p.kind === 'iron') {
        // Structural truss bracing across forged iron catwalks/ramps
        ctx.strokeStyle = 'rgba(255, 190, 118, 0.16)';
        ctx.lineWidth = 1.6;
        const segs = Math.max(2, Math.floor(p.w / 38));
        ctx.beginPath();
        for (let i = 0; i < segs; i++) {
          const sx = -hw + 8 + (i / segs) * (p.w - 16);
          const nx = -hw + 8 + ((i + 1) / segs) * (p.w - 16);
          ctx.moveTo(sx, hh - 4);
          ctx.lineTo((sx + nx) * 0.5, -hh + 4);
          ctx.lineTo(nx, hh - 4);
        }
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 210, 150, 0.42)';
        ctx.beginPath();
        ctx.arc(-hw + 12, 0, 3, 0, Math.PI * 2);
        ctx.arc(hw - 12, 0, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'basalt') {
        // Warm magma underside rim bounce on basalt platforms
        ctx.fillStyle = 'rgba(255, 112, 36, 0.18)';
        ctx.fillRect(-hw + 4, hh - 5, p.w - 8, 3);
      }

      ctx.restore();
    }
  }

  function drawPlates() {
    for (const pl of state.plates) {
      // Guide cable under/across to gate
      ctx.save();
      const color = pl.pressed ? '#38f2c8' : '#ff8c38';
      const sink = pl.pressAnim * 7;

      // Recessed base
      ctx.fillStyle = '#1b171f';
      ctx.fillRect(pl.x - pl.w * 0.54, pl.y + 4, pl.w * 1.08, 10);

      // Pressure pad
      ctx.fillStyle = pl.pressed ? '#218c76' : '#5e3c28';
      ctx.beginPath();
      ctx.roundRect(pl.x - pl.w * 0.5, pl.y - 6 + sink, pl.w, pl.h, 4);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = pl.pressed ? 16 : 8;
      ctx.stroke();

      // Label icon
      ctx.shadowBlur = 0;
      ctx.fillStyle = color;
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pl.pressed ? 'OPEN' : 'WEIGHT', pl.x, pl.y + 4 + sink);
      ctx.restore();
    }
  }

  function drawLevers() {
    for (const l of state.levers) {
      ctx.save();
      ctx.translate(l.px, l.py);
      ctx.rotate(l.angle);

      const hw = l.w * 0.5;
      const hh = l.h * 0.5;

      // Iron plank
      ctx.fillStyle = ironPattern;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, l.w, l.h, 6);
      ctx.fill();
      ctx.strokeStyle = '#ffbf70';
      ctx.lineWidth = 2;
      ctx.stroke();

      // End bumper caps
      ctx.fillStyle = '#ff8c34';
      ctx.fillRect(-hw + 4, -hh + 3, 10, l.h - 6);
      ctx.fillRect(hw - 14, -hh + 3, 10, l.h - 6);
      ctx.restore();

      // Central brass pivot axle
      ctx.save();
      ctx.fillStyle = '#251a1d';
      ctx.beginPath();
      ctx.arc(l.px, l.py, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd07d';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffae44';
      ctx.beginPath();
      ctx.arc(l.px, l.py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPendulums() {
    for (const pen of state.pendulums) {
      // Iron chain links
      ctx.save();
      const dx = pen.bob.x - pen.ax;
      const dy = pen.bob.y - pen.ay;
      const steps = 11;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const cx = pen.ax + dx * t;
        const cy = pen.ay + dy * t;
        ctx.fillStyle = i % 2 === 0 ? '#7b7f8c' : '#4a4e5a';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#c4ccd6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pen.ax, pen.ay);
      ctx.lineTo(pen.bob.x, pen.bob.y);
      ctx.stroke();

      // Anchor bracket
      ctx.fillStyle = '#28232d';
      ctx.beginPath();
      ctx.arc(pen.ax, pen.ay, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffb862';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBumpers() {
    for (const bm of state.bumpers) {
      ctx.save();
      const pulse = 1 + bm.flash * 0.16;
      const r = bm.r * pulse;

      // Halo
      const g = ctx.createRadialGradient(bm.x, bm.y, r * 0.3, bm.x, bm.y, r * 2.1);
      g.addColorStop(0, `rgba(56, 242, 200, ${0.28 + bm.flash * 0.45})`);
      g.addColorStop(1, 'rgba(56, 242, 200, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Crystal core
      const cg = ctx.createRadialGradient(bm.x - r * 0.3, bm.y - r * 0.3, 2, bm.x, bm.y, r);
      cg.addColorStop(0, '#e8fff9');
      cg.addColorStop(0.55, bm.flash > 0.2 ? '#78ffe4' : '#2bc9a6');
      cg.addColorStop(1, '#0c4d44');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#9efff0';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Inner rune diamond
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bm.x, bm.y - r * 0.48);
      ctx.lineTo(bm.x + r * 0.42, bm.y);
      ctx.lineTo(bm.x, bm.y + r * 0.48);
      ctx.lineTo(bm.x - r * 0.42, bm.y);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  // ── Forge Hearth Temperature Simulation ────────────────────────────────
  const T_AMBIENT = 380;    // Resting simmering coal temperature (°C)
  const T_MAX = 1350;       // Peak vitric glass-melting forge temperature (°C)

  function getMainHearth() {
    return state.hearths.find((h) => h.isMain) || state.hearths[0] || null;
  }

  function getTempZone(temp) {
    const n = clamp((temp - T_AMBIENT) / (T_MAX - T_AMBIENT), 0, 1);
    if (n < 0.34) return { key: 'cold', label: 'COLD', color: '#63b3ed', text: '#a6e3ff' };
    if (n < 0.67) return { key: 'warm', label: 'WARM', color: '#ff9b2e', text: '#ffd670' };
    return { key: 'hot', label: 'HOT', color: n > 0.86 ? '#8cfff0' : '#ff5524', text: n > 0.86 ? '#c2fff5' : '#ffe6bc' };
  }

  function tempToHex(temp) {
    return getTempZone(temp).color;
  }

  // ── Periodic Shattering Glass Cleavage Planes ──────────────────────────
  function stepCleavagePlanes(dt) {
    if (!state.cleavagePlanes || state.cleavagePlanes.length === 0) return;

    for (const cp of state.cleavagePlanes) {
      if (cp.phase === 'idle') {
        cp.timer -= dt;
        if (cp.timer <= 0) {
          cp.phase = 'cracking';
          cp.timer = 2.2; // telegraph fracture warning
          audio.playChime(1.65);
        }
      } else if (cp.phase === 'cracking') {
        cp.timer -= dt;
        if (Math.random() < 0.25) {
          spawnParticles(cp.x + rand(-8, 8), cp.y + rand(-cp.h * 0.4, cp.h * 0.4), 1, {
            speedMin: 20, speedMax: 80,
            colors: ['#d6fff8', '#4cf2d6'],
            sizeMin: 1.5, sizeMax: 3,
            lifeMin: 0.18, lifeMax: 0.35,
            gravity: 220,
          });
        }
        if (cp.timer <= 0) {
          // Shatter into a temporary glass obstacle & diamond shard burst!
          cp.phase = 'shattered';
          cp.obstacleTimer = 3.8;
          audio.playBreak();
          state.shake = Math.max(state.shake, 6);
          spawnShockwave(cp.x, cp.y, 92, 'rgba(120, 255, 240, 0.9)', 4, 0.3);
          spawnParticles(cp.x, cp.y, 24, {
            speedMin: 90, speedMax: 320,
            colors: ['#e2fffb', '#4cf2d6', '#1e7874', '#ffffff'],
            sizeMin: 2, sizeMax: 5.5,
            lifeMin: 0.35, lifeMax: 0.85,
            gravity: 420,
          });

          const tempWall = {
            x: cp.x,
            y: cp.y + cp.h * 0.16,
            w: 30,
            h: cp.h * 0.62,
            angle: (Math.random() - 0.5) * 0.18,
            kind: 'glass',
            hp: 1,
            maxHp: 1,
            alive: true,
            flash: 1,
            extra: true,
          };
          cp.obstacleRef = tempWall;
          state.platforms.push(tempWall);
          spawnFloatText(cp.x, cp.y - cp.h * 0.55, 'SHATTER!', '#9effef');
        }
      } else if (cp.phase === 'shattered') {
        cp.obstacleTimer -= dt;
        if (cp.obstacleTimer <= 0) {
          if (cp.obstacleRef && cp.obstacleRef.alive) {
            cp.obstacleRef.alive = false;
            spawnParticles(cp.obstacleRef.x, cp.obstacleRef.y, 10, {
              speedMin: 40, speedMax: 140,
              colors: ['#9effef', '#4cf2d6'],
              sizeMin: 2, sizeMax: 4,
              lifeMin: 0.25, lifeMax: 0.55,
              gravity: 160,
            });
          }
          cp.obstacleRef = null;
          cp.phase = 'idle';
          cp.timer = cp.cycle;
        }
      }
    }
  }

  function drawCleavagePlanes() {
    if (!state.cleavagePlanes || state.cleavagePlanes.length === 0) return;
    ctx.save();
    for (const cp of state.cleavagePlanes) {
      if (cp.phase === 'shattered') continue;
      const isCracking = cp.phase === 'cracking';
      const pulse = isCracking ? 0.65 + 0.35 * Math.sin(state.time * 26) : 0.28 + 0.1 * Math.sin(state.time * 3);

      ctx.save();
      ctx.translate(cp.x, cp.y);

      const hw = cp.w * 0.5;
      const hh = cp.h * 0.5;
      ctx.fillStyle = isCracking ? `rgba(120, 255, 240, ${0.22 * pulse})` : 'rgba(76, 242, 214, 0.08)';
      ctx.strokeStyle = isCracking ? `rgba(220, 255, 250, ${0.95 * pulse})` : `rgba(116, 248, 228, ${0.42 * pulse})`;
      ctx.lineWidth = isCracking ? 2.4 : 1.4;
      ctx.setLineDash(isCracking ? [4, 4] : [8, 8]);
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, cp.w, cp.h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Fracture lines growing brighter as shatter nears
      ctx.strokeStyle = isCracking ? '#ffffff' : 'rgba(150, 255, 240, 0.4)';
      ctx.lineWidth = isCracking ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.6, -hh * 0.7);
      ctx.lineTo(hw * 0.5, -hh * 0.2);
      ctx.lineTo(-hw * 0.4, hh * 0.25);
      ctx.lineTo(hw * 0.6, hh * 0.75);
      ctx.stroke();

      if (isCracking) {
        ctx.fillStyle = '#d8fff8';
        ctx.font = 'bold 9.5px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`CRACK ${cp.timer.toFixed(1)}s`, 0, -hh - 10);
      }

      ctx.restore();
    }
    ctx.restore();
  }

  function stepForgeHearths(dt) {
    const airflowLs = state.vitricBellows ? state.vitricBellows.airflowLs : 18;
    const oxygenDrive = Math.max(0, airflowLs - 12);
    const avgTemp = state.hearths.length > 0
      ? state.hearths.reduce((sum, h) => sum + h.temp, 0) / state.hearths.length
      : T_AMBIENT;
    let metCount = 0;

    for (const h of state.hearths) {
      // Temperature increases with incoming airflow & cools over time via Newton's cooling
      const heating = h.airFactor * 2.95 * oxygenDrive;
      const cooling = h.coolRate * (h.temp - T_AMBIENT);
      // Slight thermal equalization across linked bellows manifold
      const manifoldShare = (avgTemp - h.temp) * 0.028;
      h.temp = clamp(h.temp + (heating - cooling + manifoldShare) * dt, T_AMBIENT, T_MAX);
      h.flickerPhase += dt * (4.5 + ((h.temp - T_AMBIENT) / (T_MAX - T_AMBIENT)) * 8.5);
      h.met = h.temp >= (h.targetTemp || 720);
      if (h.met) metCount += 1;

      const heatNorm = clamp((h.temp - T_AMBIENT) / (T_MAX - T_AMBIENT), 0, 1);

      // Rising ember sparks proportional to hearth temperature
      if (Math.random() < 0.12 + heatNorm * 0.62) {
        spawnParticles(h.x + rand(-h.w * 0.36, h.w * 0.36), h.y - 6, 1, {
          speedMin: 40 + heatNorm * 95,
          speedMax: 100 + heatNorm * 150,
          angleMin: -Math.PI * 0.68, angleMax: -Math.PI * 0.32,
          colors: heatNorm > 0.78
            ? ['#ffffff', '#78ffe8', '#ffe492']
            : heatNorm > 0.45
              ? ['#ffd068', '#ff8c2b', '#ff5418']
              : ['#ff7a2e', '#a82a12'],
          sizeMin: 1.6, sizeMax: 3.4 + heatNorm * 1.4,
          lifeMin: 0.25, lifeMax: 0.62,
          gravity: -95 - heatNorm * 80,
        });
      }

      // Warm any Ember Core passing near a stoked hearth
      for (const c of state.circles) {
        if (!c.alive || c.type !== 'orb') continue;
        if (dist(c.x, c.y, h.x, h.y) < 110) {
          c.heat = Math.min(1.5, c.heat + heatNorm * dt * 0.9);
        }
      }
    }

    // Track whether all linked hearths meet their required temperature
    state.linkedHearthsMet = metCount;
    const allMet = state.hearths.length > 0 && metCount === state.hearths.length;
    if (allMet && !state.allHearthsLinked && state.vitricBellows) {
      spawnFloatText(state.vitricBellows.x - 10, state.vitricBellows.y - 74, 'ALL HEARTHS LINKED!', '#8cfff0');
      audio.playChime(1.2);
    }
    state.allHearthsLinked = allMet;

    // Victory hold: maintain all linked hearths at target temperature for 5.0 seconds
    const def = LEVELS[state.levelIdx];
    const HOLD_TARGET = 5.0;
    if (state.mode === 'playing' && !def.sandbox) {
      if (allMet) {
        state.hearthHoldTimer = (state.hearthHoldTimer || 0) + dt;
        if (state.hearthHoldTimer >= HOLD_TARGET) {
          triggerLevelWin();
        }
      } else {
        state.hearthHoldTimer = Math.max(0, (state.hearthHoldTimer || 0) - dt * 1.5);
      }
    }

    // Keep Crucible ambient glow linked to its main hearth temperature
    const main = getMainHearth();
    if (main && state.crucible) {
      const heatNorm = clamp((main.temp - T_AMBIENT) / (T_MAX - T_AMBIENT), 0, 1);
      state.crucible.glow = Math.max(state.crucible.glow, 0.2 + heatNorm * 0.65);
    }
  }

  function drawHearthLinks() {
    const vb = state.vitricBellows;
    if (!vb || state.hearths.length < 2) return;
    ctx.save();
    for (const h of state.hearths) {
      if (h.isMain) continue;
      const x0 = vb.x - 14;
      const y0 = vb.y + 8;
      const x2 = h.x;
      const y2 = h.y + 6;
      const cx = (x0 + x2) * 0.5;
      const cy = clamp(Math.max(y0, y2) + 46, 90, LAVA_Y - 10);

      // Dark iron manifold jacket
      ctx.strokeStyle = 'rgba(20, 18, 24, 0.9)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();

      // Inner thermal link glow (cyan when target met, amber when warming, blue when cold)
      const zone = getTempZone(h.temp);
      ctx.strokeStyle = h.met ? '#4cf2d6' : zone.color;
      ctx.globalAlpha = h.met ? 0.85 : 0.48;
      ctx.lineWidth = h.met ? 3.2 : 2.2;
      ctx.setLineDash([7, 10]);
      ctx.lineDashOffset = -state.time * (h.met ? 58 : 26);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawForgeHearths() {
    drawHearthLinks();
    for (const h of state.hearths) {
      const heatNorm = clamp((h.temp - T_AMBIENT) / (T_MAX - T_AMBIENT), 0, 1);
      const col = tempToHex(h.temp);
      const flicker = 0.88 + 0.12 * Math.sin(h.flickerPhase);

      ctx.save();
      ctx.translate(h.x, h.y);

      // Radiant heat aura scaling with real °C temperature
      const glowR = (h.isMain ? 76 : 52) + heatNorm * 62;
      const hg = ctx.createRadialGradient(0, -10, 4, 0, -10, glowR);
      hg.addColorStop(0, heatNorm > 0.78
        ? `rgba(140, 255, 240, ${0.28 + heatNorm * 0.28})`
        : `rgba(255, 132, 36, ${0.18 + heatNorm * 0.32})`);
      hg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(0, -10, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Secondary quarry brazier stone bed & animated flame tongues
      if (!h.isMain) {
        ctx.fillStyle = '#1b151e';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-h.w * 0.52, -4);
        ctx.lineTo(-h.w * 0.38, 10);
        ctx.lineTo(h.w * 0.38, 10);
        ctx.lineTo(h.w * 0.52, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Multi-tongue reactive flames
        const flameH = (12 + heatNorm * 34) * flicker;
        for (let i = -1; i <= 1; i++) {
          const fx = i * (h.w * 0.2);
          const fh = flameH * (i === 0 ? 1.15 : 0.78);
          const fg = ctx.createLinearGradient(fx, -4, fx, -4 - fh);
          fg.addColorStop(0, '#fff4cf');
          fg.addColorStop(0.45, col);
          fg.addColorStop(1, 'rgba(255, 80, 20, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(fx - 8, -2);
          ctx.quadraticCurveTo(fx + Math.sin(h.flickerPhase + i) * 5, -fh * 0.6, fx, -4 - fh);
          ctx.quadraticCurveTo(fx - Math.sin(h.flickerPhase + i) * 4, -fh * 0.6, fx + 8, -2);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Under-bed glowing coal hearth beneath the Crucible
        ctx.fillStyle = '#1a1114';
        ctx.beginPath();
        ctx.roundRect(-h.w * 0.5, -2, h.w, 12, 4);
        ctx.fill();
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.55 + heatNorm * 0.4;
        ctx.beginPath();
        ctx.roundRect(-h.w * 0.42, 0, h.w * 0.84, 6, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Diegetic thermometer bar with COLD / WARM / HOT zone ticks + readout
      const zone = getTempZone(h.temp);
      const barW = Math.max(54, h.w * 0.82);
      const barY = 16;
      ctx.fillStyle = 'rgba(8, 11, 16, 0.86)';
      ctx.strokeStyle = zone.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-barW * 0.5, barY, barW, 6, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = zone.color;
      ctx.beginPath();
      ctx.roundRect(-barW * 0.5 + 1, barY + 1, Math.max(2, (barW - 2) * heatNorm), 4, 2);
      ctx.fill();

      // Zone divider ticks at 33% (COLD/WARM) and 67% (WARM/HOT)
      ctx.fillStyle = 'rgba(8, 11, 16, 0.8)';
      ctx.fillRect(-barW * 0.5 + barW * 0.333, barY, 1, 6);
      ctx.fillRect(-barW * 0.5 + barW * 0.666, barY, 1, 6);

      // Required target temperature marker tick
      const targetNorm = clamp(((h.targetTemp || 720) - T_AMBIENT) / (T_MAX - T_AMBIENT), 0, 1);
      const tx = -barW * 0.5 + barW * targetNorm;
      ctx.fillStyle = h.met ? '#8cfff0' : '#ffffff';
      ctx.fillRect(tx - 1, barY - 2, 2, 10);

      ctx.fillStyle = h.met ? '#8cfff0' : zone.text;
      ctx.font = 'bold 9px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        h.met ? `${Math.round(h.temp)}°C · OK ✓` : `${Math.round(h.temp)}°/${h.targetTemp || 720}°C`,
        0,
        barY + 16
      );

      ctx.restore();
    }
  }

  function drawCrucible() {
    if (!state.crucible) return;
    const cr = state.crucible;
    const pulse = 0.8 + 0.2 * Math.sin(state.time * 3.5);

    ctx.save();
    // Rising rune beacon beam
    const beam = ctx.createLinearGradient(0, cr.y + 18, 0, cr.y - 160);
    beam.addColorStop(0, `rgba(56, 242, 200, ${0.28 + cr.glow * 0.25})`);
    beam.addColorStop(1, 'rgba(56, 242, 200, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(cr.x - cr.w * 0.46, cr.y - 160, cr.w * 0.92, 178);

    // Floating chevron indicator
    const arrowY = cr.y - 54 + Math.sin(state.time * 4.2) * 5;
    ctx.strokeStyle = `rgba(56, 242, 200, ${0.75 * pulse})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cr.x - 10, arrowY - 7);
    ctx.lineTo(cr.x, arrowY + 3);
    ctx.lineTo(cr.x + 10, arrowY - 7);
    ctx.stroke();

    // Bowl body
    ctx.fillStyle = '#182428';
    ctx.beginPath();
    ctx.moveTo(cr.x - cr.w * 0.56, cr.y - 12);
    ctx.lineTo(cr.x - cr.w * 0.44, cr.y + 28);
    ctx.lineTo(cr.x + cr.w * 0.44, cr.y + 28);
    ctx.lineTo(cr.x + cr.w * 0.56, cr.y - 12);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#38f2c8';
    ctx.lineWidth = 2.8;
    ctx.shadowColor = '#38f2c8';
    ctx.shadowBlur = 12 + cr.glow * 14;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner glowing pool
    const pool = ctx.createRadialGradient(cr.x, cr.y + 8, 4, cr.x, cr.y + 8, cr.w * 0.44);
    pool.addColorStop(0, '#c2fff1');
    pool.addColorStop(0.5, 'rgba(56, 242, 200, 0.72)');
    pool.addColorStop(1, 'rgba(18, 86, 76, 0.2)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(cr.x, cr.y + 4, cr.w * 0.4, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Win hold ring
    if (state.winHoldTimer > 0) {
      const p = clamp(state.winHoldTimer / 0.42, 0, 1);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, 44, -Math.PI * 0.5, -Math.PI * 0.5 + p * Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBoxes() {
    for (const b of state.boxes) {
      if (!b.alive) continue;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);

      const hw = b.w * 0.5;
      const hh = b.h * 0.5;

      ctx.fillStyle = '#2d2433';
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, b.w, b.h, 5);
      ctx.fill();

      ctx.strokeStyle = '#b98f65';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Diagonal iron cross-brace
      ctx.strokeStyle = 'rgba(255, 196, 128, 0.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw + 6, -hh + 6);
      ctx.lineTo(hw - 6, hh - 6);
      ctx.moveTo(hw - 6, -hh + 6);
      ctx.lineTo(-hw + 6, hh - 6);
      ctx.stroke();

      // Corner rivets
      ctx.fillStyle = '#f2ba74';
      [[-hw + 6, -hh + 6], [hw - 6, -hh + 6], [hw - 6, hh - 6], [-hw + 6, hh - 6]].forEach(([rx, ry]) => {
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.restore();
    }
  }

  function drawCircles() {
    for (const c of state.circles) {
      if (!c.alive) continue;

      // Motion ember trail
      if (c.trail.length > 2) {
        ctx.save();
        for (let i = 0; i < c.trail.length; i++) {
          const t = i / c.trail.length;
          const pt = c.trail[i];
          ctx.fillStyle = c.type === 'orb'
            ? `rgba(255, 136, 40, ${t * 0.36})`
            : c.type === 'bomb'
              ? `rgba(255, 80, 30, ${t * 0.25})`
              : `rgba(180, 195, 220, ${t * 0.16})`;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, c.r * (0.28 + t * 0.56), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(c.x, c.y);

      if (c.type === 'orb') {
        // Outer heat halo
        const halo = ctx.createRadialGradient(0, 0, c.r * 0.4, 0, 0, c.r * 2.1);
        halo.addColorStop(0, 'rgba(255, 150, 48, 0.58)');
        halo.addColorStop(1, 'rgba(255, 90, 20, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, c.r * 2.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(c.angle);
        const og = ctx.createRadialGradient(-c.r * 0.3, -c.r * 0.3, 3, 0, 0, c.r);
        og.addColorStop(0, '#fff7cf');
        og.addColorStop(0.45, '#ffaa38');
        og.addColorStop(0.82, '#d93f14');
        og.addColorStop(1, '#5e1408');
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(0, 0, c.r, 0, Math.PI * 2);
        ctx.fill();

        // Spinning forge core glyph so rotation is visible
        ctx.strokeStyle = 'rgba(255, 240, 185, 0.78)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, c.r * 0.54, 0.3, Math.PI - 0.3);
        ctx.moveTo(0, -c.r * 0.55);
        ctx.lineTo(0, -c.r * 0.16);
        ctx.stroke();

        ctx.strokeStyle = '#ffdf9c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, c.r - 1, 0, Math.PI * 2);
        ctx.stroke();
      } else if (c.type === 'bomb') {
        const pulse = c.fuse >= 0 ? Math.sin(state.time * 40) * 0.5 + 0.5 : 0;
        const bg = ctx.createRadialGradient(-5, -5, 3, 0, 0, c.r);
        bg.addColorStop(0, pulse > 0.5 ? '#fff0aa' : '#6e524d');
        bg.addColorStop(0.65, '#3b2421');
        bg.addColorStop(1, '#1d0f0e');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(0, 0, c.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = c.fuse >= 0 ? '#ffef8a' : '#ff5e28';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        // Volatile crack emblem
        ctx.strokeStyle = '#ff9938';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-7, -8);
        ctx.lineTo(2, -1);
        ctx.lineTo(-4, 7);
        ctx.moveTo(2, -1);
        ctx.lineTo(9, 4);
        ctx.stroke();
      } else if (c.type === 'pendulum') {
        const pg = ctx.createRadialGradient(-c.r * 0.3, -c.r * 0.3, 4, 0, 0, c.r);
        pg.addColorStop(0, '#c6cdd9');
        pg.addColorStop(0.45, '#595f6d');
        pg.addColorStop(1, '#1e2028');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(0, 0, c.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ffb562';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.fillStyle = '#2a2e38';
        ctx.beginPath();
        ctx.arc(0, 0, c.r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawLava() {
    ctx.save();
    const minX = -Math.ceil(view.ox / view.scale) - 80;
    const maxX = WORLD_W + Math.ceil((view.w - (view.ox + WORLD_W * view.scale)) / view.scale) + 80;
    const botY = WORLD_H + Math.ceil((view.h - (view.oy + WORLD_H * view.scale)) / view.scale) + 80;

    // Surface glow above lava across entire viewport width
    const upGlow = ctx.createLinearGradient(0, LAVA_Y - 76, 0, LAVA_Y + 6);
    upGlow.addColorStop(0, 'rgba(255, 72, 18, 0)');
    upGlow.addColorStop(1, 'rgba(255, 112, 32, 0.34)');
    ctx.fillStyle = upGlow;
    ctx.fillRect(minX, LAVA_Y - 76, maxX - minX, 82);

    // Undulating molten slag polygon extending seamlessly edge-to-edge
    ctx.beginPath();
    ctx.moveTo(minX, botY);
    for (let x = minX; x <= maxX; x += 26) {
      const wy = LAVA_Y + Math.sin(x * 0.018 + state.time * 2.8) * 5 + Math.cos(x * 0.042 - state.time * 1.9) * 3;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(maxX, botY);
    ctx.closePath();

    const lg = ctx.createLinearGradient(0, LAVA_Y - 4, 0, botY);
    lg.addColorStop(0, '#ffd468');
    lg.addColorStop(0.14, '#ff731a');
    lg.addColorStop(0.45, '#b8250a');
    lg.addColorStop(1, '#360704');
    ctx.fillStyle = lg;
    ctx.fill();

    // Incandescent bright crust crest line along the molten surface
    ctx.strokeStyle = 'rgba(255, 246, 198, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += 26) {
      const wy = LAVA_Y + Math.sin(x * 0.018 + state.time * 2.8) * 5 + Math.cos(x * 0.042 - state.time * 1.9) * 3;
      if (x === minX) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.stroke();

    // Drifting cooled obsidian slag plates bobbing on the magma flow
    for (let i = 0; i < 9; i++) {
      const span = WORLD_W + 240;
      const sx = (((i * 190 + state.time * (14 + (i % 3) * 5)) % span) - 120);
      const sy = LAVA_Y + Math.sin(sx * 0.018 + state.time * 2.8) * 4 + 6;
      const sw = 34 + (i % 4) * 14;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.sin(state.time * 1.8 + i) * 0.06);
      ctx.fillStyle = '#1d1212';
      ctx.strokeStyle = '#ff9d3b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-sw * 0.5, 0);
      ctx.lineTo(-sw * 0.36, -6);
      ctx.lineTo(sw * 0.38, -5);
      ctx.lineTo(sw * 0.5, 1);
      ctx.lineTo(sw * 0.34, 5);
      ctx.lineTo(-sw * 0.38, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Bubbles & periodic molten splash sparks
    for (const b of state.lavaBubbles) {
      const lift = Math.sin(b.t) * 6;
      const r = b.r * (0.45 + 0.55 * Math.sin(b.t * 0.5));
      if (lift > -1) {
        ctx.fillStyle = 'rgba(255, 224, 128, 0.72)';
        ctx.beginPath();
        ctx.arc(b.x, LAVA_Y + 4 - lift, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (Math.random() < 0.14) {
      spawnParticles(rand(40, WORLD_W - 40), LAVA_Y - 2, 1, {
        speedMin: 80, speedMax: 190,
        angleMin: -Math.PI * 0.72, angleMax: -Math.PI * 0.28,
        colors: ['#fff2b8', '#ff9830', '#ff5218'],
        sizeMin: 1.8, sizeMax: 3.6,
        lifeMin: 0.35, lifeMax: 0.75,
        gravity: 320,
      });
    }
    ctx.restore();
  }

  function drawParticlesAndFX() {
    // Debris chunks (supports faceted glass diamond shards!)
    for (const d of state.debris) {
      ctx.save();
      ctx.globalAlpha = clamp(d.life, 0, 1);
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.fillStyle = d.color;
      if (d.diamond) {
        ctx.strokeStyle = '#c8fff6';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -d.h * 0.6);
        ctx.lineTo(d.w * 0.5, 0);
        ctx.lineTo(0, d.h * 0.6);
        ctx.lineTo(-d.w * 0.5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillRect(-d.w * 0.5, -d.h * 0.5, d.w, d.h);
      }
      ctx.restore();
    }

    // Shockwaves
    for (const s of state.shockwaves) {
      const alpha = s.life / s.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width * alpha;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (const p of state.particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating status callouts
    for (const ft of state.floatTexts) {
      const alpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 18px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#120b09';
      ctx.fillText(ft.text, ft.x + 1.5, ft.y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function drawBellowsCursor() {
    if (state.mode !== 'playing' || !state.pointer.inside) return;

    // Sandbox object preview
    if (state.spawnMode !== 'none') {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.translate(state.pointer.x, state.pointer.y);
      ctx.strokeStyle = '#ffd17a';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      if (state.spawnMode === 'crate') {
        ctx.strokeRect(-22, -22, 44, 44);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, state.spawnMode === 'orb' ? 22 : 20, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const inhaling = state.pointer.rightDown || state.keys.shift;
    if (inhaling) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 242, 200, 0.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = state.time * 90;
      ctx.beginPath();
      ctx.arc(state.pointer.x, state.pointer.y, INHALE_RADIUS * 0.42, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(56, 242, 200, 0.9)';
      ctx.beginPath();
      ctx.arc(state.pointer.x, state.pointer.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (state.charge.active) {
      const ch = state.charge;
      const power = clamp(0.28 + (ch.time / MAX_CHARGE_TIME) * 0.72, 0.28, 1);
      const radius = lerp(175, MAX_BLAST_RADIUS, power);

      ctx.save();
      if (ch.isDirectional) {
        const angle = Math.atan2(ch.dirY, ch.dirX);
        // Wind cone preview
        const cg = ctx.createRadialGradient(ch.startX, ch.startY, 10, ch.startX, ch.startY, radius * 1.1);
        cg.addColorStop(0, `rgba(255, 205, 110, ${0.32 * power})`);
        cg.addColorStop(1, 'rgba(255, 140, 48, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(ch.startX, ch.startY);
        ctx.arc(ch.startX, ch.startY, radius * 1.05, angle - 0.44, angle + 0.44);
        ctx.closePath();
        ctx.fill();

        // Aim direction arrow
        ctx.strokeStyle = '#ffda8c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ch.startX, ch.startY);
        const ax = ch.startX + ch.dirX * (45 + power * 80);
        const ay = ch.startY + ch.dirY * (45 + power * 80);
        ctx.lineTo(ax, ay);
        ctx.stroke();

        // Brass & Obsidian Bellows nozzle drawn at start point
        ctx.translate(ch.startX, ch.startY);
        ctx.rotate(angle);
        const squish = lerp(1.0, 0.56, power);
        // Accordion body
        ctx.fillStyle = '#38221d';
        ctx.strokeStyle = '#ffb85c';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-42 * squish, -20 * (1 + (1 - squish) * 0.25));
        ctx.lineTo(8, -9);
        ctx.lineTo(8, 9);
        ctx.lineTo(-42 * squish, 20 * (1 + (1 - squish) * 0.25));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing hot nozzle ring
        ctx.fillStyle = `rgb(255, ${Math.round(lerp(180, 245, power))}, ${Math.round(lerp(90, 200, power))})`;
        ctx.fillRect(6, -10, 10, 20);
      } else {
        // Radial pressure blast ring
        const rg = ctx.createRadialGradient(ch.startX, ch.startY, 8, ch.startX, ch.startY, radius * 0.72);
        rg.addColorStop(0, `rgba(255, 224, 150, ${0.34 * power})`);
        rg.addColorStop(1, 'rgba(255, 118, 34, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(ch.startX, ch.startY, radius * 0.72, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 204, 112, ${0.55 + power * 0.4})`;
        ctx.lineWidth = 2 + power * 2.5;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -state.time * 70;
        ctx.beginPath();
        ctx.arc(ch.startX, ch.startY, radius * 0.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Center charge arc
        ctx.strokeStyle = '#fff0b8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(ch.startX, ch.startY, 22, -Math.PI * 0.5, -Math.PI * 0.5 + power * Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // Idle bellows crosshair reticle
      ctx.save();
      ctx.translate(state.pointer.x, state.pointer.y);
      const r = 15 + state.bellowsAnim.recoil * 10;
      ctx.strokeStyle = 'rgba(255, 198, 112, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 198, 112, 0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawLevelHints() {
    if (state.mode !== 'playing') return;
    const hints = LEVELS[state.levelIdx]?.hints;
    if (!hints || hints.length === 0) return;

    ctx.save();
    ctx.font = '600 11.5px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < hints.length; i++) {
      const h = hints[i];
      const bob = Math.sin(state.time * 2.4 + i * 1.1) * 2.5;
      const tw = ctx.measureText(h.text).width;
      const pw = tw + 18;
      const py = h.y + bob;

      ctx.fillStyle = 'rgba(10, 16, 24, 0.78)';
      ctx.strokeStyle = 'rgba(92, 242, 218, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(h.x - pw * 0.5, py - 12, pw, 24, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e0fff9';
      ctx.fillText(h.text, h.x, py);
    }
    ctx.restore();
  }

  function drawDriftingFog(dt) {
    if (!state.fogBanks || state.fogBanks.length === 0) return;
    const d = clamp(state.fogDensity || 0, 0, 0.82);

    ctx.save();
    // Subtle overall drifting haze that intensifies as countdown falls
    ctx.fillStyle = `rgba(18, 28, 38, ${d * 0.34})`;
    ctx.fillRect(-100, -100, WORLD_W + 200, WORLD_H + 200);

    for (const fb of state.fogBanks) {
      if (state.mode === 'playing') {
        fb.x += fb.speed * dt;
        if (fb.x > WORLD_W + fb.rx + 120) fb.x = -fb.rx - 100;
        if (fb.x < -fb.rx - 120) fb.x = WORLD_W + fb.rx + 100;
      }
      const wy = fb.y + Math.sin(state.time * 0.55 + fb.phase) * 14;
      const g = ctx.createRadialGradient(fb.x, wy, fb.ry * 0.12, fb.x, wy, fb.rx);
      g.addColorStop(0, `rgba(154, 186, 198, ${fb.alpha * (0.28 + d * 1.15)})`);
      g.addColorStop(0.55, `rgba(82, 108, 122, ${fb.alpha * (0.14 + d * 0.72)})`);
      g.addColorStop(1, 'rgba(20, 32, 42, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(fb.x, wy, fb.rx, fb.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function render() {
    ctx.save();
    // Draw full-screen volcanic glass quarry across entire viewport
    drawQuarryBackdrop();

    // Transform into centered 1200x700 physics world space
    ctx.translate(view.ox, view.oy);
    ctx.scale(view.scale, view.scale);

    if (state.shake > 0.2) {
      const sx = (Math.random() - 0.5) * state.shake * 1.4;
      const sy = (Math.random() - 0.5) * state.shake * 1.4;
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawQuarryRocksAndStalactites();
    drawBellowsPipes();
    drawVents();
    drawForgeHearths();
    drawCrucible();
    drawVitricBellows();
    drawPlates();
    drawPlatforms();
    drawCleavagePlanes();
    drawAirBladders();
    drawLevers();
    drawPendulums();
    drawBumpers();
    drawBoxes();
    drawCircles();
    drawPlayer();
    drawLava();
    drawParticlesAndFX();
    drawDriftingFog(FIXED_DT);
    drawLevelHints();
    drawBellowsCursor();

    ctx.restore();
  }

  // ── Input Handling ─────────────────────────────────────────────────────
  function toWorldCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - view.ox) / view.scale,
      y: (clientY - rect.top - view.oy) / view.scale,
    };
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerenter', () => { state.pointer.inside = true; });
  canvas.addEventListener('pointerleave', () => {
    state.pointer.inside = false;
    state.pointer.rightDown = false;
    audio.setInhaleActive(false);
  });

  canvas.addEventListener('pointermove', (e) => {
    const pt = toWorldCoords(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    state.pointer.inside = true;

    if (state.charge.active) {
      const dx = pt.x - state.charge.startX;
      const dy = pt.y - state.charge.startY;
      const d = Math.hypot(dx, dy);
      if (d > 14) {
        state.charge.isDirectional = true;
        state.charge.dirX = dx / d;
        state.charge.dirY = dy / d;
      } else {
        state.charge.isDirectional = false;
      }
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    if (state.mode !== 'playing') return;
    canvas.setPointerCapture(e.pointerId);

    const pt = toWorldCoords(e.clientX, e.clientY);
    state.pointer.x = pt.x;
    state.pointer.y = pt.y;
    state.pointer.inside = true;

    if (e.button === 2) {
      state.pointer.rightDown = true;
      audio.setInhaleActive(true, 0.8);
      return;
    }

    if (e.button === 0) {
      if (state.spawnMode !== 'none' && LEVELS[state.levelIdx].sandbox) {
        if (state.spawnMode === 'orb') state.circles.push(makeOrb(pt.x, pt.y, true));
        else if (state.spawnMode === 'crate') state.boxes.push(makeCrate(pt.x, pt.y, 44, 44, 0, true));
        else if (state.spawnMode === 'bomb') state.circles.push(makeBomb(pt.x, pt.y, true));
        else if (state.spawnMode === 'glass') {
          state.platforms.push({
            x: pt.x, y: pt.y, w: 32, h: 60, angle: (Math.random() - 0.5) * 0.28,
            kind: 'glass', hp: 1, maxHp: 1, alive: true, flash: 0, extra: true,
          });
        } else if (state.spawnMode === 'bladder') {
          state.airBladders.push(makeAirBladder({
            x: pt.x, y: pt.y, angle: -0.55, range: 350, force: 980,
          }, true));
        }
        spawnShockwave(pt.x, pt.y, 48, 'rgba(255, 210, 120, 0.8)', 3, 0.22);
        audio.playImpact(180, false);
        return;
      }

      // Clicking directly on an interactive Air Bladder compresses & fires it!
      for (const bl of state.airBladders) {
        if (dist(pt.x, pt.y, bl.x, bl.y) < 42) {
          triggerAirBladder(bl, 1.0, true);
          return;
        }
      }

      state.pointer.down = true;
      state.charge.active = true;
      state.charge.startX = pt.x;
      state.charge.startY = pt.y;
      state.charge.time = 0;
      state.charge.isDirectional = false;
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (e.button === 2) {
      state.pointer.rightDown = false;
      if (!state.keys.shift) audio.setInhaleActive(false);
      return;
    }
    if (e.button === 0) {
      state.pointer.down = false;
      if (state.charge.active && state.mode === 'playing') {
        executeBlast();
      }
    }
  });

  // Keyboard controls (WASD + Arrow Keys + shortcuts)
  window.addEventListener('keydown', (e) => {
    const lower = e.key.toLowerCase();
    const isMoveKey =
      e.key === 'ArrowLeft' || e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
      e.key === ' ';

    if (isMoveKey && state.mode === 'playing') {
      e.preventDefault();
    }

    if (lower === 'a' || e.key === 'ArrowLeft') {
      state.keys.left = true;
    }
    if (lower === 'd' || e.key === 'ArrowRight') {
      state.keys.right = true;
    }
    if (lower === 's' || e.key === 'ArrowDown') {
      state.keys.down = true;
    }
    if (lower === 'w' || e.key === 'ArrowUp' || (e.key === ' ' && state.mode === 'playing')) {
      state.keys.up = true;
      if (state.player && !e.repeat && state.mode === 'playing') {
        state.player.jumpBuffer = 0.13;
        state.player.jumpHeld = true;
      }
    }

    if (e.key === 'Shift') {
      state.keys.shift = true;
      if (state.mode === 'playing') audio.setInhaleActive(true, 0.8);
      return;
    }
    if (lower === 'e' && state.mode === 'playing' && !e.repeat) {
      // Compress the nearest interactive Air Bladder within reach of the Forge Keeper
      if (state.player) {
        let best = null;
        let bestDist = 135;
        for (const bl of state.airBladders) {
          const d = dist(state.player.x, state.player.y, bl.x, bl.y);
          if (d < bestDist) { bestDist = d; best = bl; }
        }
        if (best) {
          audio.unlock();
          triggerAirBladder(best, 1.0, true);
          return;
        }
      }
    }
    if (lower === 'r' && state.mode !== 'title') {
      loadLevel(state.levelIdx);
    } else if (lower === 'm') {
      toggleAudio();
    } else if (lower === 't') {
      toggleTutorial();
    } else if (lower === 'f') {
      toggleFullscreen();
    } else if (lower === 'p' || e.key === 'Escape') {
      if (state.mode === 'playing') togglePause(true);
      else if (state.mode === 'paused') togglePause(false);
    } else if (/^[1-6]$/.test(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      if (idx < LEVELS.length) loadLevel(idx);
    } else if (e.key === ' ' && state.mode === 'title') {
      e.preventDefault();
      audio.unlock();
      loadLevel(0);
    }
  });

  window.addEventListener('keyup', (e) => {
    const lower = e.key.toLowerCase();
    if (lower === 'a' || e.key === 'ArrowLeft') state.keys.left = false;
    if (lower === 'd' || e.key === 'ArrowRight') state.keys.right = false;
    if (lower === 's' || e.key === 'ArrowDown') state.keys.down = false;
    if (lower === 'w' || e.key === 'ArrowUp' || e.key === ' ') {
      state.keys.up = false;
      if (state.player) state.player.jumpHeld = false;
    }
    if (e.key === 'Shift') {
      state.keys.shift = false;
      if (!state.pointer.rightDown) audio.setInhaleActive(false);
    }
  });

  window.addEventListener('blur', () => {
    state.keys.left = false;
    state.keys.right = false;
    state.keys.up = false;
    state.keys.down = false;
    state.keys.shift = false;
    if (state.player) state.player.jumpHeld = false;
    audio.setInhaleActive(false);
  });

  // ── UI Button Wiring ───────────────────────────────────────────────────
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function syncFullscreenUI() {
    const active = Boolean(document.fullscreenElement);
    if (ui.btnFullscreen) {
      ui.btnFullscreen.setAttribute('aria-pressed', String(active));
      ui.btnFullscreen.textContent = active ? '🡼' : '⛶';
    }
    if (ui.btnTitleFullscreen) {
      ui.btnTitleFullscreen.textContent = active ? 'Exit Fullscreen' : '⛶ Fullscreen';
    }
    syncCanvasResolution();
  }

  document.addEventListener('fullscreenchange', syncFullscreenUI);

  function toggleAudio() {
    const next = !audio.enabled;
    audio.setEnabled(next);
    if (next) audio.unlock();
    ui.btnAudio.setAttribute('aria-pressed', String(next));
    ui.btnAudio.textContent = next ? '🔊' : '🔇';
  }

  function togglePause(pause) {
    if (pause) {
      state.mode = 'paused';
      audio.setInhaleActive(false);
      state.charge.active = false;
      ui.overlayPause.classList.remove('hidden');
    } else {
      state.mode = 'playing';
      ui.overlayPause.classList.add('hidden');
    }
  }

  ui.btnStart.addEventListener('click', () => {
    audio.unlock();
    loadLevel(0);
  });

  ui.btnSandboxStart.addEventListener('click', () => {
    audio.unlock();
    loadLevel(LEVELS.length - 1);
  });

  ui.levelSelect.addEventListener('change', (e) => {
    audio.unlock();
    loadLevel(parseInt(e.target.value, 10));
  });

  ui.btnRestart.addEventListener('click', () => {
    audio.unlock();
    loadLevel(state.levelIdx);
  });

  ui.btnHudNext?.addEventListener('click', () => {
    audio.unlock();
    loadLevel((state.levelIdx + 1) % LEVELS.length);
  });

  function toggleTutorial(forceState) {
    if (!ui.tutorialPanel) return;
    const willShow = typeof forceState === 'boolean'
      ? forceState
      : ui.tutorialPanel.classList.contains('hidden');
    ui.tutorialPanel.classList.toggle('hidden', !willShow);
    ui.btnTutorial?.setAttribute('aria-pressed', String(willShow));
  }

  ui.btnTutorial?.addEventListener('click', () => toggleTutorial());
  ui.btnCloseTutorial?.addEventListener('click', () => toggleTutorial(false));

  ui.btnAudio.addEventListener('click', toggleAudio);
  ui.btnFullscreen?.addEventListener('click', toggleFullscreen);
  ui.btnTitleFullscreen?.addEventListener('click', toggleFullscreen);
  ui.btnPause.addEventListener('click', () => {
    if (state.mode === 'playing') togglePause(true);
    else if (state.mode === 'paused') togglePause(false);
  });
  ui.btnResume.addEventListener('click', () => togglePause(false));
  ui.btnPauseRestart.addEventListener('click', () => loadLevel(state.levelIdx));
  function triggerLevelLose() {
    if (state.mode !== 'playing') return;
    state.mode = 'lose';
    audio.setInhaleActive(false);
    state.charge.active = false;
    audio.playSizzle();
    if (ui.loseHearths) ui.loseHearths.textContent = `${state.linkedHearthsMet || 0}/${state.hearths.length}`;
    if (ui.loseBlasts) ui.loseBlasts.textContent = String(state.blasts);
    if (ui.loseLimit) ui.loseLimit.textContent = `${state.timeLimit}s`;
    ui.overlayLose?.classList.remove('hidden');
  }

  ui.btnLoseRetry?.addEventListener('click', () => {
    audio.unlock();
    loadLevel(state.levelIdx);
  });

  ui.btnReplay.addEventListener('click', () => loadLevel(state.levelIdx));
  ui.btnNext.addEventListener('click', () => {
    const next = (state.levelIdx + 1) % LEVELS.length;
    loadLevel(next);
  });

  ui.sandboxBar.querySelectorAll('.spawn-btn[data-spawn]').forEach((btn) => {
    btn.addEventListener('click', () => setSpawnMode(btn.dataset.spawn));
  });

  ui.btnClearSandbox.addEventListener('click', () => {
    state.circles = state.circles.filter((c) => !c.extra);
    state.boxes = state.boxes.filter((b) => !b.extra);
    state.platforms = state.platforms.filter((p) => !p.extra);
    state.airBladders = state.airBladders.filter((bl) => !bl.extra);
    spawnFloatText(WORLD_W * 0.5, 110, 'CLEARED EXTRA OBJECTS', '#ffd47a');
  });

  // ── Main Fixed-Timestep Loop ───────────────────────────────────────────
  let lastTs = performance.now();
  let accum = 0;

  function tick(ts) {
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;

    if (state.mode === 'playing') {
      state.elapsed += rawDt;

      // Countdown timer & gradually thickening drifting fog
      if (state.timeLimit > 0) {
        state.timeLeft = Math.max(0, state.timeLeft - rawDt);
        ui.timerValue.textContent = `${state.timeLeft.toFixed(1)}s`;
        const progress = 1 - state.timeLeft / state.timeLimit;
        state.fogDensity = lerp(state.fogDensity, clamp(0.08 + progress * 0.62, 0.08, 0.72), Math.min(1, rawDt * 0.6));

        if (ui.timerPill) {
          ui.timerPill.classList.toggle('is-warn', state.timeLeft <= 20 && state.timeLeft > 10);
          ui.timerPill.classList.toggle('is-danger', state.timeLeft <= 10);
        }

        if (state.timeLeft <= 0) {
          triggerLevelLose();
          requestAnimationFrame(tick);
          return;
        }
      } else {
        ui.timerValue.textContent = `${state.elapsed.toFixed(1)}s`;
        if (ui.timerPill) {
          ui.timerPill.classList.remove('is-warn', 'is-danger');
        }
      }

      if (state.charge.active) {
        state.charge.time = Math.min(MAX_CHARGE_TIME, state.charge.time + rawDt);
        const pct = Math.round(clamp((state.charge.time / MAX_CHARGE_TIME) * 100, 12, 100));
        ui.pressureFill.style.width = `${pct}%`;
        ui.pressureFill.classList.toggle('is-stoked', state.forgeAirflow > 0.62);
        if (ui.pressureReadout) {
          const chargeKpa = Math.round(P_ATM + (pct / 100) * 145);
          ui.pressureReadout.textContent = `${chargeKpa} kPa`;
        }
      } else {
        // Show live connected Forge Pressure (kPa) & Airflow (L/s)
        const afPct = Math.round(clamp(state.forgeAirflow * 100, 10, 100));
        ui.pressureFill.style.width = `${afPct}%`;
        ui.pressureFill.classList.toggle('is-stoked', state.forgeAirflow > 0.62);
        if (ui.pressureReadout && state.vitricBellows) {
          const kpa = Math.round(state.vitricBellows.tankPressure);
          const ls = Math.round(state.vitricBellows.airflowLs);
          ui.pressureReadout.textContent = `${kpa} kPa · ${ls} L/s`;
        }
      }

      // Sync live Forge Hearth temperature (°C) and COLD / WARM / HOT indicators
      const mainH = getMainHearth();
      if (mainH && ui.tempFill && ui.tempReadout) {
        const tNorm = clamp((mainH.temp - T_AMBIENT) / (T_MAX - T_AMBIENT), 0.04, 1);
        const zone = getTempZone(mainH.temp);
        ui.tempFill.style.width = `${Math.round(tNorm * 100)}%`;
        ui.tempFill.classList.remove('state-cold', 'state-warm', 'state-hot');
        ui.tempFill.classList.add(`state-${zone.key}`);
        ui.tempFill.classList.toggle('is-whitehot', mainH.temp >= 1120);
        ui.tempReadout.textContent = `${Math.round(mainH.temp)}°C`;

        if (ui.tempPill) {
          ui.tempPill.classList.remove('state-cold', 'state-warm', 'state-hot');
          ui.tempPill.classList.add(`state-${zone.key}`);
        }
        if (ui.tempState) {
          ui.tempState.textContent = zone.label;
          ui.tempState.classList.remove('state-cold', 'state-warm', 'state-hot');
          ui.tempState.classList.add(`state-${zone.key}`);
        }
      }

      // Sync linked hearths count & objective progress bar
      if (ui.hearthsReadout && state.hearths.length > 0) {
        const met = state.linkedHearthsMet || 0;
        const total = state.hearths.length;
        const hold = state.hearthHoldTimer || 0;
        if (state.allHearthsLinked && hold > 0 && !LEVELS[state.levelIdx].sandbox) {
          ui.hearthsReadout.textContent = `${Math.max(0, 5.0 - hold).toFixed(1)}s`;
          if (ui.objectiveFill) {
            ui.objectiveFill.style.width = `${Math.round(clamp(hold / 5.0, 0, 1) * 100)}%`;
          }
        } else {
          ui.hearthsReadout.textContent = `${met}/${total}`;
          if (ui.objectiveFill) {
            ui.objectiveFill.style.width = `${Math.round((met / total) * 100)}%`;
          }
        }
        if (ui.hearthsPill) {
          ui.hearthsPill.classList.toggle('is-all-lit', Boolean(state.allHearthsLinked));
        }
      }

      accum += rawDt;
      while (accum >= FIXED_DT) {
        stepPhysics(FIXED_DT);
        accum -= FIXED_DT;
      }
    } else if (state.mode === 'title') {
      // Gentle living physics preview behind the title card
      accum += rawDt;
      while (accum >= FIXED_DT) {
        stepPhysics(FIXED_DT);
        accum -= FIXED_DT;
      }
    }

    updateEffects(rawDt);
    render();
    requestAnimationFrame(tick);
  }

  // Boot directly into Level 1 live scene behind the title overlay
  loadLevel(0, true);
  requestAnimationFrame(tick);
})();
