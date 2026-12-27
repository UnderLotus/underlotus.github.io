/* ============================================================
 * sublevel.js —— B1 地下室（Backrooms 閾限空間 × BLAME! 混凝土結構）
 * 延遲初始化：首次下潛時才建立 WebGL 場景與動畫迴圈，回到地表即完全暫停。
 * 支援：拖曳環視（滑鼠／觸控）、WASD／方向鍵漫遊、點擊地板滑行、右側藍圖小地圖。
 * ============================================================ */
(function () {
  "use strict";

  var THREE = window.THREE;
  var PROJECTS = window.PROJECTS || [];
  var container = document.getElementById("sublevel-scene");
  var minimapCanvas = document.getElementById("sublevel-map");
  if (!container || !THREE) return;

  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mobileRender = window.innerWidth <= 640;

  /* ================= 17×17 地下室藍圖 =================
   * # = 實心牆  . = 走道  P = 結構柱  E = 展台(EXP-001)  S = 入口  X = 封閉區段閘門
   */
  var CELL = 6.0;
  var WALL_H = 5.4;
  var GRID_RAW = [
    "#################",
    "#X..#...#...#..X#",
    "###.#.#.#.#.#.###",
    "#...#.#.#...#...#",
    "#.###.#.#.###.#.#",
    "#.#...#...#...#.#",
    "#.#.#####.#.###.#",
    "#...#...#...#...#",
    "#.#.#.......#.#.#",
    "#.#.#.P.E.P.#.#.#",
    "#...#.......#...#",
    "###.#.##.##.#.###",
    "#...#.......#...#",
    "#.#####...#####.#",
    "#...#.......#...#",
    "###.###.S.###.###",
    "########B########"
  ];
  var ROWS = GRID_RAW.length;
  var COLS = GRID_RAW[0].length;

  var SEAL_SIGNS = {
    "1,1": "B2 // ARCHIVE\nSEALED",
    "15,1": "B3 // OPS\nNO MAP DATA",
    "8,16": "SURFACE ↑\nEXIT B1"
  };

  function cellAt(gx, gz) {
    if (gx < 0 || gz < 0 || gx >= COLS || gz >= ROWS) return "#";
    return GRID_RAW[gz].charAt(gx);
  }
  function isSolid(gx, gz) {
    var ch = cellAt(gx, gz);
    return ch === "#" || ch === "P" || ch === "X" || ch === "B";
  }
  function cellToWorld(gx, gz) {
    return {
      x: (gx - (COLS - 1) / 2) * CELL,
      z: (gz - (ROWS - 1) / 2) * CELL
    };
  }
  function worldToCell(wx, wz) {
    return {
      gx: Math.round(wx / CELL + (COLS - 1) / 2),
      gz: Math.round(wz / CELL + (ROWS - 1) / 2)
    };
  }

  /* 簡單的決定性 PRNG */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ================= 程序式質感貼圖（無外部素材） ================= */
  function makeWallTexture() {
    var S = 512, c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    var rng = mulberry32(4109);

    /* 褪色灰黃混凝土牆（非刺眼螢光黃，偏向潮濕舊公家機構牆面） */
    g.fillStyle = "#8C856B";
    g.fillRect(0, 0, S, S);

    /* 細微斑駁顆粒 */
    for (var i = 0; i < 4200; i++) {
      var px = rng() * S, py = rng() * S;
      var w = 1 + rng() * 3, h = 1 + rng() * 4;
      var v = rng() > 0.5 ? "rgba(235,228,198,0.032)" : "rgba(38,34,26,0.045)";
      g.fillStyle = v;
      g.fillRect(px, py, w, h);
    }

    /* 垂直潮氣水痕 */
    for (var s = 0; s < 14; s++) {
      var sx = rng() * S, sw = 12 + rng() * 38;
      var sg = g.createLinearGradient(0, S * 0.55, 0, S);
      sg.addColorStop(0, "rgba(42,38,28,0)");
      sg.addColorStop(1, "rgba(32,29,21," + (0.08 + rng() * 0.14).toFixed(3) + ")");
      g.fillStyle = sg;
      g.fillRect(sx, S * 0.55, sw, S * 0.45);
    }

    /* 上緣陰影與下緣濕氣漸暗 */
    var topShade = g.createLinearGradient(0, 0, 0, 72);
    topShade.addColorStop(0, "rgba(22,20,15,0.42)");
    topShade.addColorStop(1, "rgba(22,20,15,0)");
    g.fillStyle = topShade;
    g.fillRect(0, 0, S, 72);

    var botShade = g.createLinearGradient(0, S - 120, 0, S);
    botShade.addColorStop(0, "rgba(28,25,18,0)");
    botShade.addColorStop(1, "rgba(22,19,14,0.45)");
    g.fillStyle = botShade;
    g.fillRect(0, S - 120, S, 120);

    /* 機構牆面分板垂直縫線與腰帶細線 */
    g.fillStyle = "rgba(38,34,26,0.22)";
    [0, 170, 340].forEach(function (x) {
      g.fillRect(x, 0, 2, S);
      g.fillStyle = "rgba(228,220,190,0.06)";
      g.fillRect(x + 2, 0, 1, S);
      g.fillStyle = "rgba(38,34,26,0.22)";
    });
    g.fillStyle = "rgba(40,36,28,0.18)";
    g.fillRect(0, S * 0.68, S, 2);

    /* 踢腳板（深石板灰） */
    g.fillStyle = "#2E2B24";
    g.fillRect(0, S - 36, S, 36);
    g.fillStyle = "rgba(205,198,170,0.12)";
    g.fillRect(0, S - 37, S, 2);

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function makeFloorTexture() {
    var S = 512, c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    var rng = mulberry32(9907);

    g.fillStyle = "#48443A";
    g.fillRect(0, 0, S, S);

    /* 4×4 低彩度工業織紋地毯／方磚 */
    var step = S / 4;
    for (var y = 0; y < 4; y++) {
      for (var x = 0; x < 4; x++) {
        var shade = (x + y) % 2 === 0 ? "rgba(255,248,225,0.025)" : "rgba(0,0,0,0.035)";
        g.fillStyle = shade;
        g.fillRect(x * step, y * step, step, step);
      }
    }
    for (var i = 0; i < 6500; i++) {
      g.fillStyle = rng() > 0.5 ? "rgba(220,212,186,0.03)" : "rgba(20,18,14,0.05)";
      g.fillRect(rng() * S, rng() * S, 2, 2);
    }
    g.strokeStyle = "rgba(24,22,18,0.28)";
    g.lineWidth = 2;
    for (var k = 0; k <= 4; k++) {
      g.beginPath();
      g.moveTo(k * step, 0); g.lineTo(k * step, S);
      g.moveTo(0, k * step); g.lineTo(S, k * step);
      g.stroke();
    }

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function makeCeilingTexture() {
    var S = 512, c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    var rng = mulberry32(2231);

    g.fillStyle = "#5F5B4F";
    g.fillRect(0, 0, S, S);

    /* 吸音天花板格狀龍骨 */
    var step = S / 4;
    for (var i = 0; i < 3200; i++) {
      g.fillStyle = rng() > 0.5 ? "rgba(240,235,212,0.025)" : "rgba(20,18,14,0.04)";
      g.fillRect(rng() * S, rng() * S, 2, 2);
    }
    g.strokeStyle = "#3A372F";
    g.lineWidth = 4;
    for (var k = 0; k <= 4; k++) {
      g.beginPath();
      g.moveTo(k * step, 0); g.lineTo(k * step, S);
      g.moveTo(0, k * step); g.lineTo(S, k * step);
      g.stroke();
    }

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function makeDoorSignTexture(label, isExit) {
    var c = document.createElement("canvas");
    c.width = 512; c.height = 512;
    var g = c.getContext("2d");

    g.fillStyle = isExit ? "#242725" : "#2D2B26";
    g.fillRect(0, 0, 512, 512);

    /* 門框與金屬縫 */
    g.strokeStyle = isExit ? "rgba(212,178,62,0.55)" : "rgba(180,174,154,0.22)";
    g.lineWidth = 6;
    g.strokeRect(48, 48, 416, 444);

    /* 底部警戒斜條 */
    g.save();
    g.beginPath();
    g.rect(52, 418, 408, 46);
    g.clip();
    g.fillStyle = "#1D1B17";
    g.fillRect(52, 418, 408, 46);
    g.fillStyle = isExit ? "rgba(212,178,62,0.72)" : "rgba(196,162,56,0.42)";
    for (var sx = -40; sx < 520; sx += 44) {
      g.beginPath();
      g.moveTo(sx, 464); g.lineTo(sx + 20, 464); g.lineTo(sx + 48, 418); g.lineTo(sx + 28, 418);
      g.closePath();
      g.fill();
    }
    g.restore();

    /* 標示文字 */
    var lines = label.split("\n");
    g.textAlign = "center";
    g.fillStyle = isExit ? "#D4B23E" : "rgba(226,220,198,0.72)";
    g.font = '700 32px "JetBrains Mono", ui-monospace, monospace';
    g.fillText(lines[0], 256, 210);
    if (lines[1]) {
      g.fillStyle = isExit ? "rgba(234,230,216,0.78)" : "rgba(180,172,148,0.48)";
      g.font = '500 22px "JetBrains Mono", ui-monospace, monospace';
      g.fillText(lines[1], 256, 256);
    }

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeExhibitHoloTexture(icon, code) {
    var S = 512, C = S / 2;
    var c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");

    /* 柔邊暗金投影場 */
    var bg = g.createRadialGradient(C, C, 24, C, C, 232);
    bg.addColorStop(0.0, "rgba(26, 24, 19, 0.86)");
    bg.addColorStop(0.55, "rgba(22, 20, 16, 0.56)");
    bg.addColorStop(0.84, "rgba(19, 18, 15, 0.14)");
    bg.addColorStop(1.0, "rgba(19, 18, 15, 0)");
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);

    /* 細掃描線與角標 */
    var pad = 64, brk = 28;
    var scan = document.createElement("canvas");
    scan.width = scan.height = S;
    var sg = scan.getContext("2d");
    sg.fillStyle = "rgba(212, 178, 62, 0.085)";
    for (var y = 44; y < S - 44; y += 8) sg.fillRect(44, y, S - 88, 1.5);
    sg.strokeStyle = "rgba(212, 178, 62, 0.85)";
    sg.shadowColor = "rgba(212, 178, 62, 0.7)";
    sg.shadowBlur = 12;
    sg.lineWidth = 4;
    sg.beginPath();
    sg.moveTo(pad, pad + brk); sg.lineTo(pad, pad); sg.lineTo(pad + brk, pad);
    sg.moveTo(S - pad - brk, pad); sg.lineTo(S - pad, pad); sg.lineTo(S - pad, pad + brk);
    sg.moveTo(pad, S - pad - brk); sg.lineTo(pad, S - pad); sg.lineTo(pad + brk, S - pad);
    sg.moveTo(S - pad - brk, S - pad); sg.lineTo(S - pad, S - pad); sg.lineTo(S - pad, S - pad - brk);
    sg.stroke();
    sg.fillStyle = "#D4B23E";
    sg.fillRect(pad + 14, pad + 14, 10, 10);
    if (code) {
      sg.font = '700 22px "JetBrains Mono", ui-monospace, monospace';
      sg.fillStyle = "rgba(234, 230, 216, 0.85)";
      sg.textBaseline = "middle";
      sg.fillText(code, pad + 34, pad + 20);
    }
    sg.globalCompositeOperation = "destination-in";
    var fMask = sg.createRadialGradient(C, C, 90, C, C, 242);
    fMask.addColorStop(0.0, "rgba(0,0,0,1)");
    fMask.addColorStop(0.72, "rgba(0,0,0,0.85)");
    fMask.addColorStop(1.0, "rgba(0,0,0,0)");
    sg.fillStyle = fMask;
    sg.fillRect(0, 0, S, S);
    g.drawImage(scan, 0, 0);

    /* 中央圖示（共用 sandbox.js 的 SITE_GLYPHS.drawGlyph） */
    g.save();
    g.shadowColor = "rgba(212, 178, 62, 0.65)";
    g.shadowBlur = 16;
    if (window.SITE_GLYPHS && window.SITE_GLYPHS.drawGlyph) {
      window.SITE_GLYPHS.drawGlyph(g, icon, "#EFEBD9", "#D4B23E", false);
    }
    g.restore();

    /* 細微光柵掃描切隙 */
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0, 0, 0, 0.12)";
    for (var sy = 0; sy < S; sy += 6) g.fillRect(0, sy, S, 1.5);
    g.restore();

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeReticleTexture() {
    var S = 256, C = S / 2;
    var c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    g.strokeStyle = "#D4B23E";
    g.lineWidth = 2.5;
    g.beginPath(); g.arc(C, C, 108, 0, Math.PI * 2); g.stroke();
    g.setLineDash([8, 10]);
    g.lineWidth = 1.6;
    g.beginPath(); g.arc(C, C, 88, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2;
      g.beginPath();
      g.moveTo(C + Math.cos(a) * 96, C + Math.sin(a) * 96);
      g.lineTo(C + Math.cos(a) * 120, C + Math.sin(a) * 120);
      g.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /* ================= 狀態 ================= */
  var initialized = false;
  var active = false;
  var renderer, scene, camera, rafId = 0;
  var clock = null;
  var floorMesh = null;
  var exhibits = [];
  var exitMeshes = [];
  var flickeringLights = [];
  var ray = null;
  var ndc = null;
  var keys = Object.create(null);

  /* 相機狀態（第一人稱視高 + 平滑滑行） */
  var spawnW = cellToWorld(8, 15);
  var player = { x: spawnW.x, z: spawnW.z, y: 2.35, yaw: 0, pitch: 0.02 };
  var targetYaw = 0, targetPitch = 0.02;
  var glide = null; /* { x, z, yaw, pitch, t, dur, openId } */
  var bobTime = 0;

  var dragging = false;
  var downPos = null;
  var lastPtr = { x: 0, y: 0 };

  function init() {
    if (initialized) return;
    initialized = true;

    clock = new THREE.Clock();
    ray = new THREE.Raycaster();
    ndc = new THREE.Vector2();

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobileRender ? 1.25 : 1.5));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.setClearColor(0x13120F, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x13120F);
    scene.fog = new THREE.FogExp2(0x13120F, 0.036);

    camera = new THREE.PerspectiveCamera(
      mobileRender ? 64 : 56,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      90
    );

    /* 基礎微弱環境光（保留深邃霧感） */
    scene.add(new THREE.HemisphereLight(0xDDD7BA, 0x1B1914, 0.32));

    var wallTex = makeWallTexture();
    var floorTex = makeFloorTexture();
    floorTex.repeat.set(COLS, ROWS);
    var ceilTex = makeCeilingTexture();
    ceilTex.repeat.set(COLS, ROWS);

    var wallMat = new THREE.MeshStandardMaterial({
      map: wallTex, roughness: 0.94, metalness: 0.02
    });
    var pillarMat = new THREE.MeshStandardMaterial({
      color: 0x5C584C, roughness: 0.92, metalness: 0.06
    });
    var ductMat = new THREE.MeshStandardMaterial({
      color: 0x353430, roughness: 0.72, metalness: 0.45
    });

    /* 地板與天花板 */
    var totalW = COLS * CELL, totalD = ROWS * CELL;
    floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(totalW, totalD),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.96, metalness: 0.02 })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    scene.add(floorMesh);

    var ceilMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(totalW, totalD),
      new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.95, metalness: 0.0 })
    );
    ceilMesh.rotation.x = Math.PI / 2;
    ceilMesh.position.y = WALL_H;
    scene.add(ceilMesh);

    /* 建置迷宮牆體、結構柱、封閉門與 BLAME! 頂部管線 */
    var wallGeo = new THREE.BoxGeometry(CELL, WALL_H, CELL);
    var pillarGeo = new THREE.BoxGeometry(1.5, WALL_H, 1.5);
    var panelGeo = new THREE.PlaneGeometry(2.8, 0.65);

    var litCells = [
      [8, 14, 1.0, false],
      [8, 11, 0.85, true],   /* 走道中段微閃燈管 */
      [8, 9,  1.65, false],  /* 主廳展品聚光 */
      [5, 9,  0.72, false],
      [11, 9, 0.72, true],   /* 側邊微閃燈管 */
      [8, 5,  0.65, false]
    ];

    for (var gz = 0; gz < ROWS; gz++) {
      for (var gx = 0; gx < COLS; gx++) {
        var ch = cellAt(gx, gz);
        var wp = cellToWorld(gx, gz);
        if (ch === "#") {
          var wMesh = new THREE.Mesh(wallGeo, wallMat);
          wMesh.position.set(wp.x, WALL_H / 2, wp.z);
          scene.add(wMesh);
        } else if (ch === "P") {
          var pMesh = new THREE.Mesh(pillarGeo, pillarMat);
          pMesh.position.set(wp.x, WALL_H / 2, wp.z);
          scene.add(pMesh);
          /* 柱腳基座圈 */
          var pBase = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.35, 1.85), ductMat);
          pBase.position.set(wp.x, 0.175, wp.z);
          scene.add(pBase);
        } else if (ch === "X" || ch === "B") {
          var isExit = (ch === "B");
          var signKey = gx + "," + gz;
          var label = SEAL_SIGNS[signKey] || "SEALED\nNO MAP DATA";
          var doorMat = new THREE.MeshStandardMaterial({
            map: makeDoorSignTexture(label, isExit),
            roughness: 0.78,
            metalness: 0.25,
            emissive: isExit ? new THREE.Color(0xD4B23E) : new THREE.Color(0x000000),
            emissiveIntensity: isExit ? 0.08 : 0
          });
          var dMesh = new THREE.Mesh(wallGeo, doorMat);
          dMesh.position.set(wp.x, WALL_H / 2, wp.z);
          if (isExit) {
            dMesh.userData.isExit = true;
            exitMeshes.push(dMesh);
          }
          scene.add(dMesh);
        }
      }
    }

    /* BLAME! 工業通風管道（沿中央縱軸天花兩側延伸至霧中） */
    var ductGeo = new THREE.BoxGeometry(0.65, 0.48, totalD * 0.72);
    [-2.4, 2.4].forEach(function (dx) {
      var d = new THREE.Mesh(ductGeo, ductMat);
      d.position.set(dx, WALL_H - 0.32, -4);
      scene.add(d);
    });

    /* 嵌入式螢光燈管與點光源 */
    var fixtureMatOn = new THREE.MeshBasicMaterial({ color: 0xF1EEDC, toneMapped: false });
    litCells.forEach(function (lc, idx) {
      var lp = cellToWorld(lc[0], lc[1]);
      var panelMat = lc[3] ? fixtureMatOn.clone() : fixtureMatOn;
      var panel = new THREE.Mesh(panelGeo, panelMat);
      panel.rotation.x = Math.PI / 2;
      panel.position.set(lp.x, WALL_H - 0.03, lp.z);
      scene.add(panel);

      var light = new THREE.PointLight(
        lc[2] > 1.2 ? 0xFFF3CF : 0xE6DFBE,
        lc[2] * 1.45,
        24,
        1.5
      );
      light.position.set(lp.x, WALL_H - 0.55, lp.z);
      scene.add(light);

      if (lc[3]) {
        flickeringLights.push({
          light: light,
          panelMat: panelMat,
          base: lc[2] * 1.45,
          seed: idx * 3.17
        });
      }
    });

    /* 地下專案展台（layer === "sublevel"） */
    var subProjects = PROJECTS.filter(function (p) { return p.layer === "sublevel"; });
    subProjects.forEach(function (p, i) {
      var gPos = (p.landmark && p.landmark.grid) ? p.landmark.grid : [8, 9];
      var ew = cellToWorld(gPos[0], gPos[1]);
      var eg = new THREE.Group();
      eg.position.set(ew.x, 0, ew.z);

      /* 混凝土／暗金屬階梯基座 */
      var plinthBase = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.28, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x2A2822, roughness: 0.72, metalness: 0.35 })
      );
      plinthBase.position.y = 0.14;
      eg.add(plinthBase);

      var plinthTop = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.86, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x3A3730, roughness: 0.65, metalness: 0.4 })
      );
      plinthTop.position.y = 0.68;
      eg.add(plinthTop);

      /* 微光金線邊框 */
      var rimMat = new THREE.MeshBasicMaterial({ color: 0xD4B23E, transparent: true, opacity: 0.72, toneMapped: false });
      var rim = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.045, 1.56), rimMat);
      rim.position.y = 1.12;
      eg.add(rim);

      /* 地面旋轉準星環 */
      var rMat = new THREE.MeshBasicMaterial({
        map: makeReticleTexture(),
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        toneMapped: false
      });
      var ring = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), rMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      eg.add(ring);

      /* 2D 全息符號投影（柱狀 Billboard） */
      var code = p.id.replace(/[^0-9]/g, "").slice(-2) || String(i + 1).padStart(2, "0");
      var holoTex = makeExhibitHoloTexture((p.landmark && p.landmark.icon) || "securitykey", code);
      var holoMat = new THREE.MeshBasicMaterial({
        map: holoTex,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false
      });
      var holo = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 2.75), holoMat);
      holo.position.y = 2.65;
      eg.add(holo);

      /* 透明點擊命中箱 */
      var hit = new THREE.Mesh(
        new THREE.BoxGeometry(3.0, 4.1, 3.0),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
      );
      hit.position.y = 2.05;
      hit.userData.exhibitId = p.id;
      eg.add(hit);

      scene.add(eg);
      exhibits.push({
        id: p.id,
        wx: ew.x,
        wz: ew.z,
        gx: gPos[0],
        gz: gPos[1],
        holo: holo,
        ring: ring,
        hit: hit,
        baseY: 2.65
      });
    });

    /* 互動事件綁定 */
    bindEvents();
  }

  function bindEvents() {
    var dom = renderer.domElement;

    dom.addEventListener("pointerdown", function (e) {
      dragging = true;
      downPos = { x: e.clientX, y: e.clientY };
      lastPtr = { x: e.clientX, y: e.clientY };
      glide = null;
    });
    window.addEventListener("pointermove", function (e) {
      if (!active || !dragging) return;
      var dx = e.clientX - lastPtr.x;
      var dy = e.clientY - lastPtr.y;
      lastPtr = { x: e.clientX, y: e.clientY };
      targetYaw -= dx * 0.0046;
      targetPitch = Math.max(-0.42, Math.min(0.42, targetPitch - dy * 0.0036));
    });
    window.addEventListener("pointerup", function (e) {
      if (!active || !dragging) return;
      dragging = false;
      if (!downPos) return;
      var moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 7) return;
      handleTap(e);
    });

    window.addEventListener("keydown", function (e) {
      if (!active) return;
      var k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].indexOf(k) >= 0) {
        keys[k] = true;
        glide = null;
      }
    });
    window.addEventListener("keyup", function (e) {
      keys[e.key.toLowerCase()] = false;
    });

    window.addEventListener("resize", function () {
      if (!initialized) return;
      var w = container.clientWidth || window.innerWidth;
      var h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
  }

  function handleTap(e) {
    var rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);

    /* 1. 點展品 → 開啟詳情卡 */
    var hitTargets = exhibits.map(function (ex) { return ex.hit; });
    var exHits = ray.intersectObjects(hitTargets, false);
    if (exHits.length) {
      var id = exHits[0].object.userData.exhibitId;
      focusExhibit(id, true);
      return;
    }

    /* 2. 點出口閘門 → 返回地表 */
    var exitHits = ray.intersectObjects(exitMeshes, false);
    if (exitHits.length) {
      document.dispatchEvent(new CustomEvent("sublevel:ascend"));
      return;
    }

    /* 3. 點地板 → 平滑滑行到該格 */
    if (floorMesh) {
      var fHits = ray.intersectObject(floorMesh, false);
      if (fHits.length) {
        var pt = fHits[0].point;
        var cell = worldToCell(pt.x, pt.z);
        if (!isSolid(cell.gx, cell.gz)) {
          var dest = cellToWorld(cell.gx, cell.gz);
          var lookYaw = Math.atan2(-(dest.x - player.x), -(dest.z - player.z));
          glide = {
            x: dest.x, z: dest.z,
            yaw: lookYaw, pitch: 0.0,
            t: 0, dur: RM ? 0.01 : 0.75,
            openId: null
          };
        }
      }
    }
  }

  function canWalk(wx, wz) {
    var pad = 1.05;
    var pts = [
      [wx - pad, wz - pad], [wx + pad, wz - pad],
      [wx - pad, wz + pad], [wx + pad, wz + pad]
    ];
    for (var i = 0; i < pts.length; i++) {
      var c = worldToCell(pts[i][0], pts[i][1]);
      if (isSolid(c.gx, c.gz)) return false;
    }
    return true;
  }

  function focusExhibit(id, emitSelect) {
    var ex = exhibits.find(function (x) { return x.id === id; });
    if (!ex) return;
    /* 站到展台正南側約 6.8 單位處，正面凝視全息投影 */
    glide = {
      x: ex.wx,
      z: ex.wz + 6.8,
      yaw: 0,
      pitch: 0.04,
      t: 0,
      dur: RM ? 0.01 : 0.9,
      openId: emitSelect ? id : null
    };
    if (emitSelect) {
      document.dispatchEvent(new CustomEvent("sandbox:select", { detail: { id: id } }));
    }
  }

  function angleLerp(cur, tgt, f) {
    var d = tgt - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return cur + d * f;
  }

  /* ================= 右下角藍圖小地圖 ================= */
  function drawMinimap() {
    if (!minimapCanvas) return;
    var ctx = minimapCanvas.getContext("2d");
    var W = minimapCanvas.width, H = minimapCanvas.height;
    ctx.clearRect(0, 0, W, H);

    var s = W / COLS;
    for (var gz = 0; gz < ROWS; gz++) {
      for (var gx = 0; gx < COLS; gx++) {
        var ch = cellAt(gx, gz);
        if (ch === "#") {
          ctx.fillStyle = "rgba(234, 230, 216, 0.16)";
          ctx.fillRect(gx * s, gz * s, s, s);
        } else if (ch === "P") {
          ctx.fillStyle = "rgba(234, 230, 216, 0.34)";
          ctx.fillRect(gx * s + 1.5, gz * s + 1.5, s - 3, s - 3);
        } else if (ch === "X") {
          ctx.fillStyle = "rgba(196, 162, 56, 0.48)";
          ctx.fillRect(gx * s, gz * s, s, s);
        } else if (ch === "B") {
          ctx.fillStyle = "rgba(212, 178, 62, 0.78)";
          ctx.fillRect(gx * s, gz * s, s, s);
        }
      }
    }

    /* 展品標記點 */
    exhibits.forEach(function (ex) {
      ctx.fillStyle = "#D4B23E";
      ctx.fillRect((ex.gx + 0.15) * s, (ex.gz + 0.15) * s, s * 0.7, s * 0.7);
    });

    /* 玩家位置與視線扇形 */
    var px = (player.x / CELL + (COLS - 1) / 2 + 0.5) * s;
    var pz = (player.z / CELL + (ROWS - 1) / 2 + 0.5) * s;
    var dirX = -Math.sin(player.yaw);
    var dirZ = -Math.cos(player.yaw);
    var baseAng = Math.atan2(dirZ, dirX);

    ctx.fillStyle = "rgba(212, 178, 62, 0.22)";
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.arc(px, pz, s * 2.8, baseAng - 0.55, baseAng + 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#EFEBD9";
    ctx.beginPath();
    ctx.arc(px, pz, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ================= 動畫迴圈 ================= */
  function animate() {
    if (!active) return;
    rafId = requestAnimationFrame(animate);
    var dt = Math.min(0.05, clock.getDelta());
    var t = clock.elapsedTime;

    /* 鍵盤移動 */
    var speed = 8.4 * dt;
    var fwd = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0);
    var strafe = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    var moving = false;
    if (fwd !== 0 || strafe !== 0) {
      var fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      var rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
      var mx = (fx * fwd + rx * strafe);
      var mz = (fz * fwd + rz * strafe);
      var ml = Math.hypot(mx, mz) || 1;
      mx = mx / ml * speed;
      mz = mz / ml * speed;
      if (canWalk(player.x + mx, player.z)) { player.x += mx; moving = true; }
      if (canWalk(player.x, player.z + mz)) { player.z += mz; moving = true; }
    }

    /* 平滑滑行到目標格或展品 */
    if (glide) {
      glide.t += dt;
      var k = Math.min(1, glide.t / glide.dur);
      var e = 1 - Math.pow(1 - k, 3);
      player.x += (glide.x - player.x) * (RM ? 1 : Math.min(1, dt * 6.5));
      player.z += (glide.z - player.z) * (RM ? 1 : Math.min(1, dt * 6.5));
      targetYaw = angleLerp(targetYaw, glide.yaw, RM ? 1 : Math.min(1, dt * 6.5));
      targetPitch += (glide.pitch - targetPitch) * (RM ? 1 : Math.min(1, dt * 6.5));
      moving = !RM;
      if (k >= 1 || Math.hypot(glide.x - player.x, glide.z - player.z) < 0.08) {
        glide = null;
      }
    }

    player.yaw = angleLerp(player.yaw, targetYaw, 0.16);
    player.pitch += (targetPitch - player.pitch) * 0.16;

    if (moving && !RM) bobTime += dt * 7.5;
    var bobY = RM ? 0 : Math.sin(bobTime) * (moving ? 0.055 : 0);

    camera.position.set(player.x, player.y + bobY, player.z);
    camera.rotation.order = "YXZ";
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;

    /* 螢光燈管不規則閃爍（reduced motion 保持穩定） */
    if (!RM) {
      flickeringLights.forEach(function (fl) {
        var wave = Math.sin(t * 23 + fl.seed) * Math.sin(t * 7.3 + fl.seed * 2.1);
        var dip = wave > 0.78 ? 0.28 : (wave > 0.62 ? 0.65 : 1.0);
        fl.light.intensity = fl.base * dip;
        fl.panelMat.color.setHex(dip < 0.5 ? 0x6A675B : 0xF1EEDC);
      });
    }

    /* 展台全息投影朝向相機與緩慢懸浮 */
    exhibits.forEach(function (ex, idx) {
      ex.holo.rotation.y = Math.atan2(player.x - ex.wx, player.z - ex.wz);
      ex.holo.position.y = ex.baseY + (RM ? 0 : Math.sin(t * 1.5 + idx) * 0.08);
      if (!RM) ex.ring.rotation.z += dt * 0.28;
    });

    drawMinimap();
    renderer.render(scene, camera);
  }

  /* ================= 對外介面 ================= */
  window.SUBLEVEL_CTRL = {
    enter: function (openId) {
      init();
      active = true;
      var w = container.clientWidth || window.innerWidth;
      var h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      player.x = spawnW.x;
      player.z = spawnW.z;
      player.yaw = 0; targetYaw = 0;
      player.pitch = 0.02; targetPitch = 0.02;
      glide = null;
      clock.getDelta();
      if (!rafId) animate();
      if (openId) {
        setTimeout(function () { focusExhibit(openId, false); }, 120);
      }
    },
    leave: function () {
      active = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      Object.keys(keys).forEach(function (k) { keys[k] = false; });
      dragging = false;
      glide = null;
    },
    focus: function (id) {
      if (!active) return;
      focusExhibit(id, false);
    },
    isActive: function () { return active; }
  };
})();
