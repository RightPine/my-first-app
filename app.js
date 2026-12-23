/**
 * app.js - 「のりものぽん！」メインロジック
 *
 * - 空きスペースタップ：少し小さめサイズでランダムな乗り物がバウンド出現
 * - 出現中の乗り物をもう一度タップ（当たり判定は見た目の約1.45倍）：
 *   0〜360度のランダム方向へ向きを変え（上下逆さまにならない反転＋傾き）、加速して画面外へ
 * - 画面上の待機中の乗り物が最大15台を超えると、一番古い乗り物が自動でランダム方向へ走り去る
 * - マルチタッチ対応＆iPad Safari 誤操作防止（ズーム・スクロール・長押しメニュー無効化）
 */
(function () {
  "use strict";

  const MAX_PARKED_VEHICLES = 15;
  const HIT_AREA_MULTIPLIER = 1.45; // 見た目の約1.45倍の広めの当たり判定

  /**
   * 登場する乗り物リスト（通常枠: 重み3 × 9種 = 27、レア枠: 重み1 × 2種 = 2）
   * すべて真横・右向きの透過PNG（assets/）
   */
  const VEHICLES = [
    // 【通常枠（重み: 3）】
    {
      id: "patrol_car",
      name: "パトカー",
      src: "./assets/patrol_car.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "patrol",
      scale: 0.98,
      aspect: 520 / 223
    },
    {
      id: "fire_truck",
      name: "消防車",
      src: "./assets/fire_truck.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "fire",
      scale: 1.08,
      aspect: 520 / 280
    },
    {
      id: "ambulance",
      name: "救急車",
      src: "./assets/ambulance.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "ambulance",
      scale: 1.02,
      aspect: 520 / 298
    },
    {
      id: "excavator",
      name: "ショベルカー",
      src: "./assets/excavator.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "heavy_car",
      scale: 1.08,
      aspect: 520 / 348
    },
    {
      id: "dump_truck",
      name: "ダンプカー",
      src: "./assets/dump_truck.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "heavy_car",
      scale: 1.06,
      aspect: 520 / 296
    },
    {
      id: "garbage_truck",
      name: "ごみ収集車",
      src: "./assets/garbage_truck.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "heavy_car",
      scale: 1.04,
      aspect: 520 / 260
    },
    {
      id: "subaru_levorg",
      name: "スバル レヴォーグ",
      src: "./assets/subaru_levorg.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "light_car",
      scale: 1.0,
      aspect: 520 / 186
    },
    {
      id: "delica_mini",
      name: "三菱 デリカミニ",
      src: "./assets/delica_mini.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "light_car",
      scale: 0.90,
      aspect: 520 / 302
    },
    {
      id: "toyota_alphard",
      name: "トヨタ アルファード",
      src: "./assets/toyota_alphard.png",
      weight: 3,
      rare: false,
      airborne: false,
      sound: "light_car",
      scale: 1.05,
      aspect: 520 / 225
    },
    // 【レア枠（重み: 1）】
    {
      id: "airplane",
      name: "飛行機",
      src: "./assets/airplane.png",
      weight: 1,
      rare: true,
      airborne: true,
      sound: "airplane",
      scale: 1.14,
      aspect: 520 / 233
    },
    {
      id: "helicopter",
      name: "ヘリコプター",
      src: "./assets/helicopter.png",
      weight: 1,
      rare: true,
      airborne: true,
      sound: "helicopter",
      scale: 1.12,
      aspect: 520 / 211
    }
  ];

  const TOTAL_WEIGHT = VEHICLES.reduce((sum, v) => sum + v.weight, 0);

  const stage = document.getElementById("stage");
  const vehiclesLayer = document.getElementById("vehicles-layer");
  const effectsLayer = document.getElementById("effects-layer");
  const startHint = document.getElementById("start-hint");
  const vehicleCounter = document.getElementById("vehicle-counter");
  const vehicleCounterNum = document.getElementById("vehicle-counter-num");

  const audio = new window.VehicleAudioEngine();

  // 待機中の乗り物（古い順）と走り去り中の乗り物
  const parkedVehicles = [];
  const departingVehicles = [];
  let nextVehicleId = 1;
  let zIndexCounter = 10;
  let hasInteracted = false;
  let rafId = null;
  let lastFrameTime = 0;
  let lastDisplayedCount = 0;

  /**
   * iPad / スマホ Safari（通常表示・ホーム画面全画面起動）の実表示高さを CSS 変数に同期
   * 画面下の隙間や縦方向のはみ出しを防ぐ
   */
  function syncViewportSize() {
    const vv = window.visualViewport;
    const h = vv && vv.height ? Math.round(vv.height) : window.innerHeight;
    if (h > 0) {
      document.documentElement.style.setProperty("--app-height", h + "px");
    }
    if (window.scrollX !== 0 || window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
  }

  function getStageSize() {
    return {
      width: stage.clientWidth || window.innerWidth,
      height: stage.clientHeight || window.innerHeight
    };
  }

  /**
   * 画面に表示されている乗り物の台数をリアルタイムに更新（「0だい」「1だい」…）
   */
  function updateVehicleCounter() {
    if (!vehicleCounterNum) return;
    const count = parkedVehicles.length + departingVehicles.length;
    if (count === lastDisplayedCount) return;
    lastDisplayedCount = count;
    vehicleCounterNum.textContent = String(count);

    if (vehicleCounter) {
      vehicleCounter.classList.remove("is-bumped");
      // リフローを挟んでアニメーションを再トリガー
      void vehicleCounter.offsetWidth;
      vehicleCounter.classList.add("is-bumped");
    }
  }

  syncViewportSize();

  // 全画像をプリロードして初回タップから遅延なく表示できるようにする
  VEHICLES.forEach((v) => {
    const img = new Image();
    img.src = v.src;
  });

  /**
   * 画面サイズに応じた「少し小さめ」の基本幅を算出（iPadで15台並んでも見やすいサイズ）
   */
  function getBaseVehicleWidth() {
    const size = getStageSize();
    const shortSide = Math.min(size.width, size.height);
    return Math.max(92, Math.min(144, shortSide * 0.172));
  }

  /**
   * 重み付きランダムで乗り物を1つ選択（通常=3, レア=1）
   */
  function pickWeightedVehicle() {
    let r = Math.random() * TOTAL_WEIGHT;
    for (let i = 0; i < VEHICLES.length; i++) {
      r -= VEHICLES[i].weight;
      if (r < 0) return VEHICLES[i];
    }
    return VEHICLES[0];
  }

  /**
   * 進行方向（ラジアン）から上下逆さまにならない反転・回転パラメータを計算
   * イラストは「真横・右向き（0度）」が基準。
   * - 右半分（cos >= 0）: 左右反転なし（scaleX = 1）、角度は -90° 〜 +90°
   * - 左半分（cos < 0） : 左右反転あり（scaleX = -1）、角度は -90° 〜 +90°
   *   CSS transform: `rotate(${tiltDeg}deg) scaleX(${flipX})` により常に屋根が上を向く
   */
  function computeOrientation(angleRad) {
    const vx = Math.cos(angleRad);
    const vy = Math.sin(angleRad);
    // -180° 〜 +180° に正規化
    const deg = Math.atan2(vy, vx) * (180 / Math.PI);

    if (vx >= 0) {
      return {
        flipX: 1,
        tiltDeg: deg // [-90, 90]
      };
    }

    const tiltDeg = deg > 0 ? deg - 180 : deg + 180; // [-90, 90]
    return {
      flipX: -1,
      tiltDeg: tiltDeg
    };
  }

  /**
   * 出現時・タップ時の波紋とキラキラエフェクト
   */
  function spawnTapEffect(x, y, isRare) {
    const ripple = document.createElement("div");
    ripple.className = isRare ? "tap-ripple is-rare" : "tap-ripple";
    ripple.style.left = x + "px";
    ripple.style.top = y + "px";
    effectsLayer.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 500);

    const colors = isRare
      ? ["#ffd452", "#ff9e7d", "#87d6ff", "#fff5a8", "#ffb6d9"]
      : ["#fff5b8", "#ffbfa3", "#a8e3ff", "#c5f0b8"];
    const count = isRare ? 8 : 5;

    for (let i = 0; i < count; i++) {
      const sp = document.createElement("div");
      sp.className = "sparkle";
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const dist = (isRare ? 46 : 34) + Math.random() * 24;
      sp.style.left = x + "px";
      sp.style.top = y + "px";
      sp.style.backgroundColor = colors[i % colors.length];
      sp.style.setProperty("--tx", (Math.cos(ang) * dist).toFixed(1) + "px");
      sp.style.setProperty("--ty", (Math.sin(ang) * dist).toFixed(1) + "px");
      effectsLayer.appendChild(sp);
      window.setTimeout(() => sp.remove(), 560);
    }
  }

  /**
   * 走り去るときのぽふぽふ雲（排気ガス・風）エフェクト
   */
  function spawnPuff(x, y, vx, vy) {
    const puff = document.createElement("div");
    puff.className = "puff";
    const size = 12 + Math.random() * 14;
    puff.style.width = size + "px";
    puff.style.height = size + "px";
    puff.style.left = x + "px";
    puff.style.top = y + "px";
    // 進行方向の逆側へふわっと漂う
    const spread = (Math.random() - 0.5) * 18;
    puff.style.setProperty("--px", (-vx * 22 + spread).toFixed(1) + "px");
    puff.style.setProperty("--py", (-vy * 22 - 8 + spread).toFixed(1) + "px");
    effectsLayer.appendChild(puff);
    window.setTimeout(() => puff.remove(), 500);
  }

  /**
   * タップ座標に重なる待機中の乗り物を探す（当たり判定は見た目の 1.45 倍）
   */
  function findHitVehicle(tapX, tapY) {
    // 1. まずイラスト見た目本体に直接ヒットした乗り物を前面（最新）優先で探す
    for (let i = parkedVehicles.length - 1; i >= 0; i--) {
      const v = parkedVehicles[i];
      if (
        Math.abs(tapX - v.x) <= v.width * 0.5 &&
        Math.abs(tapY - v.y) <= v.height * 0.5
      ) {
        return v;
      }
    }

    // 2. 見た目の 1.45 倍に広げた幼児向け当たり判定で最も近い乗り物を探す
    let best = null;
    let bestDistSq = Infinity;

    for (let i = parkedVehicles.length - 1; i >= 0; i--) {
      const v = parkedVehicles[i];
      const halfHitW = (v.width * HIT_AREA_MULTIPLIER) / 2;
      // 背の低い車も幼児が押しやすいよう、高さも最低タップ幅を確保しつつ 1.45 倍以上にする
      const halfHitH = Math.max((v.height * HIT_AREA_MULTIPLIER) / 2, (v.width * 0.82) / 2);

      const dx = tapX - v.x;
      const dy = tapY - v.y;
      if (Math.abs(dx) <= halfHitW && Math.abs(dy) <= halfHitH) {
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          best = v;
        }
      }
    }

    return best;
  }

  /**
   * 空きスペースタップで乗り物を出現させる
   */
  function spawnVehicleAt(tapX, tapY) {
    const def = pickWeightedVehicle();
    const width = getBaseVehicleWidth() * def.scale;
    const height = width / def.aspect;

    // 画面の端ギリギリでも2回目タップが押しやすいよう少し内側に収める
    const size = getStageSize();
    const padX = Math.min(width * 0.42, size.width * 0.15);
    const padY = Math.min(height * 0.48, size.height * 0.15);
    const x = Math.max(padX, Math.min(size.width - padX, tapX));
    const y = Math.max(padY, Math.min(size.height - padY, tapY));

    const el = document.createElement("div");
    el.className = "vehicle is-spawning" + (def.airborne ? " is-airborne" : "");
    el.dataset.vehicleId = String(nextVehicleId);
    el.dataset.type = def.id;
    el.style.width = width.toFixed(1) + "px";
    el.style.height = height.toFixed(1) + "px";
    el.style.zIndex = String(++zIndexCounter);
    el.style.transform = `translate3d(${(x - width / 2).toFixed(1)}px, ${(y - height / 2).toFixed(1)}px, 0)`;

    const bounce = document.createElement("div");
    bounce.className = "vehicle-bounce";

    const img = document.createElement("img");
    img.className = "vehicle-sprite";
    img.src = def.src;
    img.alt = def.name;
    img.draggable = false;

    bounce.appendChild(img);
    el.appendChild(bounce);
    vehiclesLayer.appendChild(el);

    const vehicle = {
      uid: nextVehicleId++,
      def: def,
      el: el,
      bounce: bounce,
      img: img,
      x: x,
      y: y,
      width: width,
      height: height,
      state: "parked",
      flipX: 1,
      tiltDeg: 0
    };

    // バウンド出現が終わったら待機状態へ移行
    window.setTimeout(() => {
      if (vehicle.state === "parked") {
        vehicle.el.classList.remove("is-spawning");
        vehicle.el.classList.add("is-idle");
      }
    }, 390);

    parkedVehicles.push(vehicle);
    spawnTapEffect(x, y, def.rare);
    audio.playPop(def.rare);

    // 最大15台を超えた場合、一番古くからいる乗り物を自動でランダム方向へ走り去らせる
    while (parkedVehicles.length > MAX_PARKED_VEHICLES) {
      const oldest = parkedVehicles[0];
      departVehicle(oldest, true);
    }

    updateVehicleCounter();
  }

  /**
   * 乗り物をランダムな方向（0〜360度）へ向きを変えて加速・画面外へ送り出す
   */
  function departVehicle(vehicle, isAuto) {
    if (!vehicle || vehicle.state !== "parked") return;

    const idx = parkedVehicles.indexOf(vehicle);
    if (idx !== -1) {
      parkedVehicles.splice(idx, 1);
    }

    vehicle.state = "departing";
    vehicle.el.classList.remove("is-spawning", "is-idle");
    vehicle.el.classList.add("is-departing");
    vehicle.el.style.zIndex = String(++zIndexCounter);

    // ランダムな方向（0〜360度）を決定
    const angleRad = Math.random() * Math.PI * 2;
    const vx = Math.cos(angleRad);
    const vy = Math.sin(angleRad);
    const orientation = computeOrientation(angleRad);

    vehicle.angleRad = angleRad;
    vehicle.vx = vx;
    vehicle.vy = vy;
    vehicle.flipX = orientation.flipX;
    vehicle.tiltDeg = orientation.tiltDeg;

    // 向き変更のトランジション（上下逆さまにならない回転＋左右反転）
    vehicle.img.style.transition = "transform 130ms cubic-bezier(0.25, 1.3, 0.5, 1)";
    vehicle.img.style.transform = `rotate(${orientation.tiltDeg.toFixed(2)}deg) scaleX(${orientation.flipX})`;

    // 走り去り物理パラメータ
    const isAir = vehicle.def.airborne;
    vehicle.elapsed = 0;
    vehicle.speed = isAir ? 170 : 120;
    vehicle.accel = isAir ? 1950 : 1650;
    vehicle.maxSpeed = isAir ? 2100 : 1750;
    vehicle.puffTimer = 0;

    // 出発時のぽふっとエフェクト＆効果音
    spawnPuff(
      vehicle.x - vx * (vehicle.width * 0.35),
      vehicle.y - vy * (vehicle.height * 0.2),
      vx,
      vy
    );
    // 自動退場時は複数台重なってもうるさくなりすぎないよう少しだけ控えめな音量
    audio.playDepart(vehicle.def.sound, isAuto ? 0.65 : 1.0);

    departingVehicles.push(vehicle);
    ensureAnimationLoop();
  }

  /**
   * 走り去りアニメーションループ（requestAnimationFrame）
   */
  function ensureAnimationLoop() {
    if (rafId !== null) return;
    lastFrameTime = performance.now();
    rafId = window.requestAnimationFrame(tick);
  }

  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    const size = getStageSize();
    const vw = size.width;
    const vh = size.height;
    let removedAny = false;

    for (let i = departingVehicles.length - 1; i >= 0; i--) {
      const v = departingVehicles[i];
      v.elapsed += dt;

      // 最初の 0.08 秒は方向転換のためゆっくり助走、その後ぐんぐん加速
      if (v.elapsed > 0.07) {
        v.speed = Math.min(v.maxSpeed, v.speed + v.accel * dt);
      }

      v.x += v.vx * v.speed * dt;
      v.y += v.vy * v.speed * dt;

      // 走っている楽しさを出す軽いバウンド揺れ（飛行機・ヘリは滑らか）
      const wobble = v.def.airborne
        ? Math.sin(v.elapsed * 12) * 2.2
        : Math.sin(v.elapsed * 26) * 2.8;

      const drawX = v.x - v.width / 2;
      const drawY = v.y - v.height / 2 + wobble;
      v.el.style.transform = `translate3d(${drawX.toFixed(1)}px, ${drawY.toFixed(1)}px, 0)`;

      // 進行方向の後ろにときどき小さな雲（ぽふっ）を出す
      v.puffTimer += dt;
      if (v.puffTimer >= 0.11 && v.elapsed < 0.75) {
        v.puffTimer = 0;
        spawnPuff(
          v.x - v.vx * (v.width * 0.38),
          v.y - v.vy * (v.height * 0.25),
          v.vx,
          v.vy
        );
      }

      // 画面外に完全に消えたら要素を削除
      const offMargin = Math.max(v.width, v.height) * 1.15;
      if (
        v.x < -offMargin ||
        v.x > vw + offMargin ||
        v.y < -offMargin ||
        v.y > vh + offMargin
      ) {
        v.el.remove();
        departingVehicles.splice(i, 1);
        removedAny = true;
      }
    }

    if (removedAny) {
      updateVehicleCounter();
    }

    if (departingVehicles.length > 0) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  /**
   * 単一タップポイントの処理（マルチタッチ時は各指ごとに同時実行）
   */
  function handleTapPoint(x, y) {
    // 最初のタップで iPad Safari の AudioContext を確実にアンロック
    audio.unlock();

    if (!hasInteracted) {
      hasInteracted = true;
      if (startHint) {
        startHint.classList.add("is-hidden");
        window.setTimeout(() => {
          if (startHint && startHint.parentNode) {
            startHint.remove();
          }
        }, 450);
      }
    }

    const hitVehicle = findHitVehicle(x, y);
    if (hitVehicle) {
      departVehicle(hitVehicle, false);
    } else {
      spawnVehicleAt(x, y);
    }
  }

  // =========================================================================
  // マルチタッチ & iPad Safari 誤操作完全ブロック
  // =========================================================================

  let lastTouchTimestamp = 0;

  // タッチデバイス（iPad / iPhone）：changedTouches をループして両手同時マルチタッチに対応
  stage.addEventListener(
    "touchstart",
    function (e) {
      e.preventDefault();
      lastTouchTimestamp = Date.now();
      const touches = e.changedTouches;
      for (let i = 0; i < touches.length; i++) {
        handleTapPoint(touches[i].clientX, touches[i].clientY);
      }
    },
    { passive: false }
  );

  // デスクトップマウスや非タッチポインタ対応（タッチ直後の合成イベントは除外）
  stage.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "touch") return;
    if (Date.now() - lastTouchTimestamp < 500) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    handleTapPoint(e.clientX, e.clientY);
  });

  // スクロール・バウンス・ピンチズーム・ダブルタップズーム・長押しメニューを徹底無効化
  document.addEventListener(
    "touchmove",
    function (e) {
      e.preventDefault();
    },
    { passive: false }
  );

  ["gesturestart", "gesturechange", "gestureend"].forEach(function (evt) {
    document.addEventListener(
      evt,
      function (e) {
        e.preventDefault();
      },
      { passive: false }
    );
  });

  ["contextmenu", "selectstart", "dragstart", "dblclick"].forEach(function (evt) {
    document.addEventListener(evt, function (e) {
      e.preventDefault();
    });
  });

  // 画面回転（縦↔横）・アドレスバー変化時に表示高さと乗り物座標を同期
  function handleViewportChange() {
    syncViewportSize();
    const size = getStageSize();
    const vw = size.width;
    const vh = size.height;
    for (let i = 0; i < parkedVehicles.length; i++) {
      const v = parkedVehicles[i];
      const padX = Math.min(v.width * 0.42, vw * 0.15);
      const padY = Math.min(v.height * 0.48, vh * 0.15);
      v.x = Math.max(padX, Math.min(vw - padX, v.x));
      v.y = Math.max(padY, Math.min(vh - padY, v.y));
      v.el.style.transform = `translate3d(${(v.x - v.width / 2).toFixed(1)}px, ${(v.y - v.height / 2).toFixed(1)}px, 0)`;
    }
  }

  window.addEventListener("resize", handleViewportChange);
  window.addEventListener("orientationchange", function () {
    handleViewportChange();
    window.setTimeout(handleViewportChange, 150);
  });
  window.addEventListener("pageshow", handleViewportChange);

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", handleViewportChange);
    window.visualViewport.addEventListener("scroll", syncViewportSize);
  }
})();
