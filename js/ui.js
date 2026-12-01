/*
 * ui.js — side panel: controls, live read-outs, cam-phase strip, impact sound.
 * Runs on plain DOM + a small 2D canvas phase diagram (no Pixi needed).
 */
(function (root) {
  'use strict';
  const WTH = root.WTH = root.WTH || {};
  const M = WTH.Mechanics;
  const { CFG, P_RISE0, P_RISE_END, P_REL, TAU, mod } = M;
  const $ = (id) => document.getElementById(id);

  const UI = {
    els: {},
    audio: null,
    soundOn: false,
    strip: null,
    sctx: null,

    init(model, scene) {
      const e = this.els;
      ['rpmSlider', 'rpmSliderVal', 'pauseBtn', 'autoBtn', 'resetBtn',
       'soundBtn', 'pitchChk', 'labelsChk', 'rWheel', 'rCam', 'rForce',
       'rPeak', 'rStrikes', 'rRate', 'rPower', 'forceBar', 'phaseStrip',
       'phaseDeg', 'phaseState'].forEach((id) => { e[id] = $(id); });
      this.strip = e.phaseStrip;
      this.sctx = this.strip.getContext('2d');

      e.rpmSlider.value = String(CFG.DEFAULT_RPM);
      e.rpmSliderVal.textContent = String(CFG.DEFAULT_RPM);

      e.rpmSlider.addEventListener('input', () => {
        model.setSliderRpm(Number(e.rpmSlider.value));
        e.rpmSliderVal.textContent = e.rpmSlider.value;
        this.syncButtons(model);
      });
      e.pauseBtn.addEventListener('click', () => this.togglePause(model));
      e.autoBtn.addEventListener('click', () => { model.toggleAuto(); this.syncButtons(model); });
      e.resetBtn.addEventListener('click', () => {
        model.reset();
        scene.reset();
        e.rpmSlider.value = String(CFG.DEFAULT_RPM);
        e.rpmSliderVal.textContent = String(CFG.DEFAULT_RPM);
        this.syncButtons(model);
      });
      e.pitchChk.addEventListener('change', () => scene.setPitchVisible(e.pitchChk.checked));
      e.labelsChk.addEventListener('change', () => scene.setLabelsVisible(e.labelsChk.checked));
      e.soundBtn.addEventListener('click', () => this.toggleSound());

      root.addEventListener('keydown', (ev) => {
        if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'BUTTON')) return;
        if (ev.code === 'Space') { ev.preventDefault(); this.togglePause(model); }
        else if (ev.key === 'a' || ev.key === 'A') { model.toggleAuto(); this.syncButtons(model); }
        else if (ev.key === 'r' || ev.key === 'R') {
          model.reset(); scene.reset();
          e.rpmSlider.value = String(CFG.DEFAULT_RPM);
          this.syncButtons(model);
        }
      });
      this.syncButtons(model);
    },

    togglePause(model) {
      model.toggleRunning();
      this.syncButtons(model);
    },

    syncButtons(model) {
      const e = this.els;
      e.pauseBtn.textContent = model.running ? '⏸ 暂停' : '▶ 继续';
      e.pauseBtn.classList.toggle('paused', !model.running);
      e.autoBtn.classList.toggle('active', model.auto);
      e.autoBtn.textContent = model.auto ? '● 自动加速中…' : '▶ 自动缓慢加速';
    },

    toggleSound() {
      this.soundOn = !this.soundOn;
      this.els.soundBtn.textContent = this.soundOn ? '音效：开 🔊' : '音效：关';
      this.els.soundBtn.classList.toggle('on', this.soundOn);
      if (this.soundOn) this.ensureAudio();
    },

    ensureAudio() {
      if (!this.audio) {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (AC) this.audio = new AC();
      }
      if (this.audio && this.audio.state === 'suspended') this.audio.resume();
    },

    fx(events) {
      if (!this.soundOn || !this.audio) return;
      for (const ev of events) if (ev.type === 'impact') this.thud(ev.peakKN);
    },

    thud(peakKN) {
      const ac = this.audio;
      if (!ac) return;
      const t = ac.currentTime;
      const vol = Math.min(0.55, 0.18 + peakKN / 45);
      // low body thump
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(120, t);
      o.frequency.exponentialRampToValueAtTime(36, t + 0.2);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.34);
      // stone-on-stone noise click
      const len = Math.floor(ac.sampleRate * 0.09);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      const src = ac.createBufferSource(); src.buffer = buf;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const ng = ac.createGain();
      ng.gain.setValueAtTime(vol * 0.7, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      src.connect(lp).connect(ng).connect(ac.destination);
      src.start(t);
    },

    drawStrip(model) {
      const ctx = this.sctx, W = this.strip.width, H = this.strip.height;
      ctx.clearRect(0, 0, W, H);
      const x0 = 14, x1 = W - 14, y = 34, h = 20;
      const X = (p) => x0 + (mod(p, TAU) / TAU) * (x1 - x0);
      const region = (a, b, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(X(a), y, Math.max(2, X(b) - X(a)), h, 5)
                      : ctx.rect(X(a), y, X(b) - X(a), h);
        ctx.fill();
      };
      region(0, P_RISE0, 'rgba(90,110,130,0.55)');          // base dwell
      region(P_RISE0, P_RISE_END, 'rgba(245,197,66,0.85)'); // rise
      region(P_RISE_END, P_REL, 'rgba(240,138,60,0.9)');    // top dwell
      region(P_REL, TAU, 'rgba(90,110,130,0.55)');          // base / fall
      // release edge
      ctx.strokeStyle = '#ff6b4a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(X(P_REL), y - 5); ctx.lineTo(X(P_REL), y + h + 5); ctx.stroke();
      ctx.fillStyle = '#ff8a6a';
      ctx.beginPath(); ctx.moveTo(X(P_REL), y - 12); ctx.lineTo(X(P_REL) - 7, y - 2); ctx.lineTo(X(P_REL) + 7, y - 2); ctx.fill();
      // labels
      ctx.font = '600 15px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.fillStyle = '#9fb2c8';
      ctx.fillText('基圆', X(P_RISE0 / 2), y + h + 20);
      ctx.fillStyle = '#f5c542';
      ctx.fillText('摆线抬升', X((P_RISE0 + P_RISE_END) / 2), y + h + 20);
      ctx.fillStyle = '#ff9a6a';
      ctx.fillText('释放', X(P_REL), y + h + 20);
      ctx.fillStyle = '#9fb2c8';
      ctx.fillText('落下·停歇', X((P_REL + TAU) / 2), y + h + 20);
      // moving phase marker
      const px = X(model.phase);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(px, y - 8); ctx.lineTo(px, y + h + 4); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(px, y + h / 2, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#0d1620'; ctx.lineWidth = 2; ctx.stroke();
    },

    update(model) {
      const e = this.els;
      e.rWheel.textContent = model.rpm.toFixed(1);
      e.rCam.textContent = model.camRpm.toFixed(2);
      e.rForce.textContent = model.forceDisplayKN.toFixed(1);
      e.rPeak.textContent = model.peakKN.toFixed(1);
      e.rStrikes.textContent = String(model.strikes);
      e.rRate.textContent = model.strikeRatePerMin.toFixed(1);
      e.rPower.textContent = model.avgPowerW.toFixed(0);
      const pct = Math.max(0, Math.min(100, (model.forceDisplayKN / 22) * 100));
      e.forceBar.style.width = pct.toFixed(1) + '%';
      e.forceBar.parentElement.classList.toggle('hot', pct > 55);

      if (model.auto && document.activeElement !== e.rpmSlider) {
        e.rpmSlider.value = String(Math.round(model.targetRpm));
        e.rpmSliderVal.textContent = String(Math.round(model.targetRpm));
      }
      e.phaseDeg.textContent = Math.round((model.phase / TAU) * 360) + '°';
      let stateText;
      if (!model.running) stateText = '已暂停';
      else if (model.state === 'fall') stateText = '释放 · 自由下落';
      else if (model.state === 'rest') stateText = '落碓 · 石臼接触';
      else if (model.phase >= P_RISE0 && model.phase <= P_RISE_END) stateText = '凸轮抬升中';
      else if (model.phase > P_RISE_END && model.phase <= P_REL) stateText = '顶点停留';
      else stateText = '基圆停歇（碓头在臼中）';
      e.phaseState.textContent = stateText;
      e.phaseState.className = 'state-' + model.state;
      this.drawStrip(model);
    },
  };

  WTH.UI = UI;
})(typeof self !== 'undefined' ? self : globalThis);
