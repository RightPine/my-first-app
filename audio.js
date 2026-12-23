/**
 * audio.js - Web Audio API 効果音シンセサイザー（外部音声ファイル不使用・読み上げなし）
 * iPad Safari のオーディオ制限に対応し、初回タップ時に AudioContext を有効化します。
 */
(function (global) {
  "use strict";

  class VehicleAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
      this.isUnlocked = false;
      this.carSoundToggle = 0;
    }

    /**
     * AudioContext を初期化または再開する（iPad Safari 対策）
     */
    unlock() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return false;

      if (!this.ctx) {
        this.ctx = new AudioCtx();

        // 複数同時タップでも音割れしないようコンプレッサーを通す
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.005, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.58, this.ctx.currentTime);

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.noiseBuffer = this._createNoiseBuffer(2.0);
      }

      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(function () {});
      }

      // iOS/iPadOS Safari 用の無音ワンショットで確実にアンロック
      if (!this.isUnlocked) {
        try {
          const silentBuf = this.ctx.createBuffer(1, 1, 22050);
          const src = this.ctx.createBufferSource();
          src.buffer = silentBuf;
          src.connect(this.ctx.destination);
          src.start(0);
          this.isUnlocked = true;
        } catch (e) {
          // 無視
        }
      }

      return true;
    }

    _createNoiseBuffer(durationSec) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * durationSec);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      // 少し耳あたりがやさしいピンク寄りのノイズ
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
      }
      return buffer;
    }

    _ready() {
      this.unlock();
      return Boolean(this.ctx && this.compressor);
    }

    /**
     * 出現時：軽い「ポンッ」という音（レア枠はやさしいキラキラ音付き）
     */
    playPop(isRare) {
      if (!this._ready()) return;
      const now = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";

      // 毎回わずかにピッチを変えて飽きない楽しさを演出
      const pitchJitter = 0.94 + Math.random() * 0.14;
      osc.frequency.setValueAtTime(260 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(660 * pitchJitter, now + 0.065);
      osc.frequency.exponentialRampToValueAtTime(520 * pitchJitter, now + 0.14);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.42, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.18);

      // レア枠（飛行機・ヘリコプター）にはほんのりキラキラ2音を添える
      if (isRare) {
        const notes = [880, 1174.66];
        notes.forEach((freq, idx) => {
          const t = now + 0.055 + idx * 0.065;
          const chime = this.ctx.createOscillator();
          const cGain = this.ctx.createGain();
          chime.type = "triangle";
          chime.frequency.setValueAtTime(freq, t);

          cGain.gain.setValueAtTime(0.001, t);
          cGain.gain.linearRampToValueAtTime(0.16, t + 0.015);
          cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

          chime.connect(cGain);
          cGain.connect(this.compressor);
          chime.start(t);
          chime.stop(t + 0.26);
        });
      }
    }

    /**
     * 走り去り／飛び去り時：車種ごとの効果音を再生
     */
    playDepart(soundType, volumeScale) {
      if (!this._ready()) return;
      const vol = typeof volumeScale === "number" ? volumeScale : 1.0;

      switch (soundType) {
        case "patrol":
          this._playPatrolSiren(vol);
          break;
        case "fire":
          this._playFireTruck(vol);
          break;
        case "ambulance":
          this._playAmbulance(vol);
          break;
        case "airplane":
          this._playAirplane(vol);
          break;
        case "helicopter":
          this._playHelicopter(vol);
          break;
        case "heavy_car":
          this._playCarSound(vol, true);
          break;
        case "light_car":
        default:
          this._playCarSound(vol, false);
          break;
      }
    }

    /**
     * パトカー：ウーウー（サイレン音）
     */
    _playPatrolSiren(vol) {
      const now = this.ctx.currentTime;
      const dur = 1.35;

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = "triangle";
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1600, now);

      // ウー（上昇→下降）×2回
      osc.frequency.setValueAtTime(430, now);
      osc.frequency.linearRampToValueAtTime(790, now + 0.34);
      osc.frequency.linearRampToValueAtTime(450, now + 0.68);
      osc.frequency.linearRampToValueAtTime(790, now + 1.02);
      osc.frequency.linearRampToValueAtTime(420, now + dur);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32 * vol, now + 0.06);
      gain.gain.setValueAtTime(0.30 * vol, now + dur - 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);

      osc.start(now);
      osc.stop(now + dur + 0.03);
    }

    /**
     * 消防車：ウー＋カンカン（サイレン＋鐘の音）
     */
    _playFireTruck(vol) {
      const now = this.ctx.currentTime;
      const dur = 1.38;

      // 1. サイレン（ウー）
      const siren = this.ctx.createOscillator();
      const sFilter = this.ctx.createBiquadFilter();
      const sGain = this.ctx.createGain();

      siren.type = "sawtooth";
      sFilter.type = "lowpass";
      sFilter.frequency.setValueAtTime(1150, now);

      siren.frequency.setValueAtTime(390, now);
      siren.frequency.linearRampToValueAtTime(720, now + 0.45);
      siren.frequency.linearRampToValueAtTime(410, now + 0.92);
      siren.frequency.linearRampToValueAtTime(640, now + dur);

      sGain.gain.setValueAtTime(0.001, now);
      sGain.gain.linearRampToValueAtTime(0.20 * vol, now + 0.07);
      sGain.gain.setValueAtTime(0.18 * vol, now + dur - 0.22);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      siren.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(this.compressor);
      siren.start(now);
      siren.stop(now + dur + 0.03);

      // 2. 鐘の音（カン・カン・カン・カン）
      const strikes = [0.06, 0.36, 0.66, 0.96];
      const baseFreq = 1120;
      const partials = [
        { ratio: 1.0, amp: 0.20, decay: 0.28 },
        { ratio: 2.02, amp: 0.11, decay: 0.20 },
        { ratio: 2.97, amp: 0.07, decay: 0.14 }
      ];

      strikes.forEach((offset) => {
        const t = now + offset;
        partials.forEach((p) => {
          const bOsc = this.ctx.createOscillator();
          const bGain = this.ctx.createGain();
          bOsc.type = "sine";
          bOsc.frequency.setValueAtTime(baseFreq * p.ratio, t);

          bGain.gain.setValueAtTime(0.001, t);
          bGain.gain.linearRampToValueAtTime(p.amp * vol, t + 0.004);
          bGain.gain.exponentialRampToValueAtTime(0.001, t + p.decay);

          bOsc.connect(bGain);
          bGain.connect(this.compressor);
          bOsc.start(t);
          bOsc.stop(t + p.decay + 0.02);
        });
      });
    }

    /**
     * 救急車：ピーポー（日本標準の960Hz / 770Hz 2音サイレン）
     */
    _playAmbulance(vol) {
      const now = this.ctx.currentTime;
      const step = 0.31;
      const dur = step * 4;

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = "triangle";
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2000, now);

      // ピー(960Hz) → ポー(770Hz) → ピー(960Hz) → ポー(770Hz)
      osc.frequency.setValueAtTime(960, now);
      osc.frequency.setValueAtTime(960, now + step - 0.02);
      osc.frequency.linearRampToValueAtTime(770, now + step);
      osc.frequency.setValueAtTime(770, now + step * 2 - 0.02);
      osc.frequency.linearRampToValueAtTime(960, now + step * 2);
      osc.frequency.setValueAtTime(960, now + step * 3 - 0.02);
      osc.frequency.linearRampToValueAtTime(770, now + step * 3);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28 * vol, now + 0.03);
      gain.gain.setValueAtTime(0.26 * vol, now + dur - 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      osc.start(now);
      osc.stop(now + dur + 0.03);
    }

    /**
     * 飛行機：ゴーッというジェット音
     */
    _playAirplane(vol) {
      const now = this.ctx.currentTime;
      const dur = 1.4;

      // ジェット気流ノイズ（バンドパススイープで通過感を演出）
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(1.4, now);
      bp.frequency.setValueAtTime(340, now);
      bp.frequency.exponentialRampToValueAtTime(1450, now + 0.55);
      bp.frequency.exponentialRampToValueAtTime(420, now + dur);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.55 * vol, now + 0.25);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.compressor);
      noise.start(now);
      noise.stop(now + dur + 0.04);

      // ほのかなジェットタービン音
      const turbine = this.ctx.createOscillator();
      const tGain = this.ctx.createGain();
      turbine.type = "sine";
      turbine.frequency.setValueAtTime(480, now);
      turbine.frequency.exponentialRampToValueAtTime(860, now + 0.52);
      turbine.frequency.exponentialRampToValueAtTime(420, now + dur);

      tGain.gain.setValueAtTime(0.001, now);
      tGain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.2);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      turbine.connect(tGain);
      tGain.connect(this.compressor);
      turbine.start(now);
      turbine.stop(now + dur + 0.04);
    }

    /**
     * ヘリコプター：バタバタというプロペラ音
     */
    _playHelicopter(vol) {
      const now = this.ctx.currentTime;
      const dur = 1.35;

      // プロペラの風切りノイズ
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(260, now);
      filter.Q.setValueAtTime(1.2, now);

      // ローターの「バタバタバタ」を振幅変調で生成
      const chopGain = this.ctx.createGain();
      chopGain.gain.setValueAtTime(0.001, now);

      const bladeCount = 15;
      for (let i = 0; i < bladeCount; i++) {
        // 離陸に合わせて徐々に回転が速くなる
        const t = now + i * (0.095 - i * 0.0014);
        if (t > now + dur - 0.06) break;
        const envFade = i < 2 ? 0.65 + i * 0.18 : Math.max(0.12, 1 - (i / bladeCount) * 0.78);
        chopGain.gain.setValueAtTime(0.06 * vol * envFade, t);
        chopGain.gain.linearRampToValueAtTime(0.52 * vol * envFade, t + 0.022);
        chopGain.gain.linearRampToValueAtTime(0.05 * vol * envFade, t + 0.072);

        // 低音のドスッという羽根の響き
        const thump = this.ctx.createOscillator();
        const thGain = this.ctx.createGain();
        thump.type = "sine";
        thump.frequency.setValueAtTime(115, t);
        thump.frequency.exponentialRampToValueAtTime(58, t + 0.055);

        thGain.gain.setValueAtTime(0.001, t);
        thGain.gain.linearRampToValueAtTime(0.20 * vol * envFade, t + 0.008);
        thGain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

        thump.connect(thGain);
        thGain.connect(this.compressor);
        thump.start(t);
        thump.stop(t + 0.065);
      }

      chopGain.gain.linearRampToValueAtTime(0.001, now + dur);

      noise.connect(filter);
      filter.connect(chopGain);
      chopGain.connect(this.compressor);
      noise.start(now);
      noise.stop(now + dur + 0.04);
    }

    /**
     * その他の車：ポップなエンジン音（ブーン）またはクラクション（プップー）
     */
    _playCarSound(vol, isHeavy) {
      // 交互＋少しランダムで「ブーン」と「プップー」を楽しく鳴らし分け
      this.carSoundToggle = (this.carSoundToggle + 1) % 2;
      const playHorn = (this.carSoundToggle === 1) !== (Math.random() < 0.25);

      if (playHorn) {
        this._playHorn(vol, isHeavy);
      } else {
        this._playEngineVroom(vol, isHeavy);
      }
    }

    _playEngineVroom(vol, isHeavy) {
      const now = this.ctx.currentTime;
      const dur = 0.92;
      const base = isHeavy ? 82 : 122;

      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc1.type = "sawtooth";
      osc2.type = "triangle";

      // ポップに加速する「ブーーーン！」
      osc1.frequency.setValueAtTime(base, now);
      osc1.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.22);
      osc1.frequency.exponentialRampToValueAtTime(base * 2.25, now + 0.68);
      osc1.frequency.exponentialRampToValueAtTime(base * 1.95, now + dur);

      osc2.frequency.setValueAtTime(base * 0.5, now);
      osc2.frequency.exponentialRampToValueAtTime(base * 1.12, now + 0.68);
      osc2.frequency.exponentialRampToValueAtTime(base * 0.96, now + dur);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(isHeavy ? 420 : 620, now);
      filter.frequency.exponentialRampToValueAtTime(isHeavy ? 900 : 1300, now + 0.65);
      filter.frequency.exponentialRampToValueAtTime(480, now + dur);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28 * vol, now + 0.05);
      gain.gain.setValueAtTime(0.25 * vol, now + dur - 0.22);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + dur + 0.03);
      osc2.stop(now + dur + 0.03);
    }

    _playHorn(vol, isHeavy) {
      const now = this.ctx.currentTime;
      // 明るい2音和音の「プッ・プーー！」
      const f1 = isHeavy ? 349.23 : 440.0; // F4 or A4
      const f2 = isHeavy ? 440.0 : 554.37; // A4 or C#5

      const honks = [
        { start: 0.0, dur: 0.12 },
        { start: 0.19, dur: 0.26 }
      ];

      honks.forEach((h) => {
        const t = now + h.start;
        [f1, f2].forEach((freq) => {
          const osc = this.ctx.createOscillator();
          const filter = this.ctx.createBiquadFilter();
          const gain = this.ctx.createGain();

          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(freq, t);

          filter.type = "lowpass";
          filter.frequency.setValueAtTime(1400, t);

          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.16 * vol, t + 0.014);
          gain.gain.setValueAtTime(0.15 * vol, t + h.dur - 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, t + h.dur);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.compressor);

          osc.start(t);
          osc.stop(t + h.dur + 0.02);
        });
      });
    }
  }

  global.VehicleAudioEngine = VehicleAudioEngine;
})(window);
