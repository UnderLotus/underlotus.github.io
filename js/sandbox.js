/* ============================================================
 * sandbox.js —— 數位沙盤
 * 一盤白沙：地面是細小白方塊（InstancedMesh）鋪成、帶沙面起伏
 * 節點 = 統一 voxel 測繪基座 ＋ 垂直光學投射 ＋ 2D 全息符號投影
 * 無邊界：沙床延伸到霧中，隱入紙面；拉動範圍由 controls 限制
 * ============================================================ */
(function () {
  "use strict";

  var PROJECTS = window.PROJECTS || [];
  var UNMAPPED = window.UNMAPPED || { hidden: true };
  var SUBLEVEL = window.SUBLEVEL || null;
  var I18N = window.SITE_I18N || null;
  var surfacePaused = false;
  var hatchTagNameEl = null;

  function tr(key, fallback) {
    return (I18N && I18N.t) ? I18N.t(key) : fallback;
  }

  var container = document.getElementById("scene");
  if (!container) return;

  function reportBoot(value, label) {
    document.dispatchEvent(new CustomEvent("sandbox:progress", { detail: { value: value, label: label } }));
  }

  reportBoot(24, "CHECKING WEBGL");
  if (!window.THREE || !webglAvailable()) {
    showFallback();
    document.dispatchEvent(new CustomEvent("sandbox:error"));
    return;
  }

  var THREE = window.THREE;
  var DEBUG = new URLSearchParams(location.search).has("debug");
  var RM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var clock = new THREE.Clock();
  var lastInteraction = 0;
  var lastRenderTime = 0;
  var renderCount = 0;

  /* 方塊世界：一粒沙 = BLOCK 立方，地標 = 同一單位的堆積 */
  var BLOCK = 0.6, GAP = 0.02;
  var SAND_R = 95;   /* 沙床半徑（world）：大於最大拉遠可視範圍，無邊界 */

  /* ================= 渲染器 ================= */
  var mobileRender = window.innerWidth <= 640;
  var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: DEBUG });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobileRender ? 1.25 : 1.5));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;   /* filmic：高光 rolloff，照片感 */
  renderer.toneMappingExposure = 1.15;
  renderer.outputEncoding = THREE.sRGBEncoding;
  container.appendChild(renderer.domElement);
  reportBoot(38, "RENDERER ONLINE");



  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xF2F4F1, 150, 480);

  var camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 0.1, 800);

  /* 直式（手機）：更高的俯瞰平面視角，地標與山脈都在畫面內 */
  var isNarrow = function () { return window.innerWidth <= 640; };
  var narrowState = isNarrow();
  var baseTargetY = isNarrow() ? 3 : 2;
  function applyCameraViewOffset(w, h) {
    if (!w || !h) return;
    if (isNarrow()) {
      /* 手機上方為 masthead + 四排雙欄目錄：以投影偏移將環繞中心整體下移至目錄下方可用視區，
         讓 360° 旋轉都不會移進按鈕命中範圍。 */
      camera.setViewOffset(w, h, 0, -126, w, h);
    } else {
      camera.clearViewOffset();
    }
  }

  function applyCameraFraming() {
    if (isNarrow()) {
      /* 手機以節點群中心 (4, 2, 38) 作為旋轉軸，畫面下移交由 viewOffset 處理。 */
      camera.fov = 56;
      camera.position.set(4, 188, 150);
      controls.target.set(4, 2, 38);
      controls.maxDistance = 240;
      baseTargetY = 2;
    } else {
      camera.fov = 42;
      camera.position.set(0, 66, 128);
      controls.target.set(2, 2, 34);
      controls.maxDistance = 150;
      baseTargetY = 2;
    }
    applyCameraViewOffset(container.clientWidth, container.clientHeight);
    camera.updateProjectionMatrix();
  }

  var controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;            /* 只能旋轉，拉不出範圍 */
  controls.enableZoom = false;           /* 滾輪縮放關閉 → 滾輪改捲動頁面 */
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 30;
  controls.minPolarAngle = 0.30;
  controls.maxPolarAngle = 1.05;   /* 避免水平掠射 → 全白 */
  applyCameraFraming();
  /* 自行用 elapsed time 驅動待機環繞，避免 OrbitControls 的逐幀步進在
     Firefox／降幀時慢到近乎靜止。debug 與減少動態模式維持固定鏡頭。 */
  controls.autoRotate = false;

  var labelRenderer = new THREE.CSS2DRenderer();
  labelRenderer.setSize(container.clientWidth, container.clientHeight);
  labelRenderer.domElement.style.position = "absolute";
  labelRenderer.domElement.style.top = "0";
  labelRenderer.domElement.style.left = "0";
  labelRenderer.domElement.style.pointerEvents = "none";
  container.appendChild(labelRenderer.domElement);

  /* ================= 燈光（太陽在 -x-z，影子落向鏡頭） ================= */
  scene.add(new THREE.HemisphereLight(0xFFFFFF, 0x9AA3A0, 0.16));

  var sun = new THREE.DirectionalLight(0xFFFFFF, 1.1);
  sun.position.set(-30, 22, -18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobileRender ? 1024 : 2048, mobileRender ? 1024 : 2048);
  sun.shadow.radius = 4;
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 170;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(sun.target);

  var fill = new THREE.DirectionalLight(0xDCE4E8, 0.10);
  fill.position.set(24, 18, 30);
  scene.add(fill);

  /* ================= 工具 ================= */
  function cellHash(x, y, z) {
    var h = Math.round(x * 13) * 374761393 + Math.round(y * 7) * 668265263 + Math.round(z * 11) * 1274126177;
    h = (h ^ (h >> 13)) * 1274126177;
    h = h ^ (h >> 16);
    return (h & 0x7fffffff) / 0x7fffffff;
  }
  function mkMat(hex, extra) {
    var m = new THREE.MeshStandardMaterial(Object.assign(
      { color: hex, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.35 }, extra || {}
    ));
    m.userData.baseColor = m.color.clone();
    m.userData.baseEmissive = m.emissive.clone();
    return m;
  }
  /* voxel 材質：vertexColors 帶每面微色差；baseColor = 白（色調在頂點色） */
  function vxMat(hex) {
    var m = new THREE.MeshStandardMaterial({
      color: 0xFFFFFF, vertexColors: true,
      roughness: 0.92, metalness: 0.02, envMapIntensity: 0.35
    });
    m.userData.baseHex = hex;
    m.userData.baseColor = new THREE.Color(0xFFFFFF);
    m.userData.baseEmissive = new THREE.Color(0x000000);
    return m;
  }

  /* ================= Voxel 建構器 =================
   * boxes: [x, y, z, w, h, d, matIdx]（BLOCK 單位）
   * 只發射外露面；座標 × BLOCK 對到世界
   */
  function voxelModel(boxes, matList) {
    var grid = {};
    boxes.forEach(function (b) {
      var x0 = Math.floor(b[0]), x1 = Math.floor(b[0] + b[3]);
      var y0 = Math.floor(b[1]), y1 = Math.floor(b[1] + b[4]);
      var z0 = Math.floor(b[2]), z1 = Math.floor(b[2] + b[5]);
      for (var x = x0; x < x1; x++)
        for (var y = y0; y < y1; y++)
          for (var z = z0; z < z1; z++)
            grid[x + "," + y + "," + z] = b[6];
    });

    var dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    /* 每組 A × B 都指向該面的外側法線，確保六個方向的 winding 一致。 */
    var tangents = [
      [[0,1,0],[0,0,1]], [[0,0,1],[0,1,0]],
      [[0,0,1],[1,0,0]], [[1,0,0],[0,0,1]],
      [[1,0,0],[0,1,0]], [[0,1,0],[1,0,0]]
    ];
    var face = [];

    function pushFace(mi, cx, cy, cz, n, ax, ay, az, bx, by, bz, tint, shades) {
      var f = face[mi] || (face[mi] = { pos: [], nrm: [], col: [], idx: [] });
      var s = (BLOCK - GAP) / 2;
      var base = f.pos.length / 3;
      var v = [
        cx - ax*s - bx*s, cy - ay*s - by*s, cz - az*s - bz*s,
        cx + ax*s - bx*s, cy + ay*s - by*s, cz + az*s - bz*s,
        cx + ax*s + bx*s, cy + ay*s + by*s, cz + az*s + bz*s,
        cx - ax*s + bx*s, cy - ay*s + by*s, cz - az*s + bz*s
      ];
      for (var i = 0; i < 4; i++) {
        var cc = tint * (shades ? shades[i] : 1);
        f.pos.push(v[i*3], v[i*3+1], v[i*3+2]);
        f.nrm.push(n[0], n[1], n[2]);
        f.col.push(cc, cc, cc);
      }
      f.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }

    /* 遮蔽測試：地面（y<0）永遠算遮蔽 → 接觸陰影 */
    function occ(px, py, pz) {
      if (py < 0) return true;
      return grid[px + "," + py + "," + pz] !== undefined;
    }
    for (var key in grid) {
      var mi = grid[key];
      var c = key.split(",").map(Number);
      var tint = 0.955 + cellHash(c[0] + 3, c[1] + 1, c[2] + 7) * 0.09;
      for (var d = 0; d < 6; d++) {
        var n = dirs[d];
        var nx = c[0] + n[0], ny = c[1] + n[1], nz = c[2] + n[2];
        if (grid[nx + "," + ny + "," + nz] !== undefined) continue;
        if (d === 3 && c[1] === 0) continue;
        var cx = (c[0] + 0.5 + n[0] * 0.5) * BLOCK;
        var cy = (c[1] + 0.5 + n[1] * 0.5) * BLOCK;
        var cz = (c[2] + 0.5 + n[2] * 0.5) * BLOCK;
        var A = tangents[d][0], B = tangents[d][1];
        /* 四角 AO：side1 / side2 / corner 遮蔽 → 縫隙與接觸處自然變暗 */
        var shades = [[-1,-1],[1,-1],[1,1],[-1,1]].map(function (sg) {
          var sa = sg[0], sb = sg[1];
          var s1 = occ(c[0] + A[0]*sa, c[1] + A[1]*sa, c[2] + A[2]*sa);
          var s2 = occ(c[0] + B[0]*sb, c[1] + B[1]*sb, c[2] + B[2]*sb);
          var co = occ(c[0] + A[0]*sa + B[0]*sb, c[1] + A[1]*sa + B[1]*sb, c[2] + A[2]*sa + B[2]*sb);
          var ao = (s1 && s2) ? 0 : 3 - (s1 + s2 + co);
          return 0.66 + 0.34 * (ao / 3);
        });
        pushFace(mi, cx, cy, cz, n, A[0], A[1], A[2], B[0], B[1], B[2], tint, shades);
      }
    }

    var group = new THREE.Group();
    face.forEach(function (f, mi) {
      if (!f) return;
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(f.pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(f.nrm, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(f.col, 3));
      geo.setIndex(f.idx);
      var mesh = new THREE.Mesh(geo, matList[mi]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    return group;
  }

  function toB(v) { return v / BLOCK; }

  /* ================= 沙面高度場 =================
   * 真實地形（Terrain.height）+ 顆粒 jitter
   * 載入失敗時退回合成波（保險）
   */
  function syntheticHeight(wx, wz) {
    var h = Math.sin(wx * 0.16) * Math.cos(wz * 0.21) * 0.65 +
            Math.sin(wx * 0.43 + 1.7) * Math.sin(wz * 0.37 + 0.4) * 0.3;
    h += (cellHash(wx * 3 + 1, 5, wz * 3 + 2) - 0.5) * 0.12;
    return 0.32 + h;
  }
  function sandHeight(wx, wz) {
    var h = Terrain.ready() ? Terrain.height(wx, wz) : syntheticHeight(wx, wz);
    h += (cellHash(wx * 3 + 1, 5, wz * 3 + 2) - 0.5) * 0.12;
    return h;
  }

  /* ================= 白沙床：細小白方塊鋪滿、無邊界
   * 注意：必須在 Terrain.load 之後才建（沙面高度依賴真實地形） ================= */
  /* 沙粒互動狀態（IIFE 層級：buildSand 與動畫迴圈共用） */
  var sandMesh = null;
  var sandN = Math.ceil((SAND_R * 2) / BLOCK);
  var sandCount = 0;
  var sandBase = null, sandQuat = null, sandScale = null, sandDisp = null;
  var sandAnimating = false;
  var cursorOn = false;
  var cursorGround = new THREE.Vector3(9999, 0, 9999);
  var cursorSmooth = new THREE.Vector3(9999, 0, 9999);
  var cursorVel = new THREE.Vector3();
  var lastCursor = new THREE.Vector3();
  var ripples = [];
  var turbineRotors = [];
  var SAND_BUCKET_SIZE = 4.8;
  var sandBuckets = Object.create(null);
  var sandActive = new Set();
  var sandNextActive = new Set();
  var sandCandidates = new Set();

  function sandBucketKey(x, z) {
    return Math.floor(x / SAND_BUCKET_SIZE) + "," + Math.floor(z / SAND_BUCKET_SIZE);
  }

  function buildSand() {
  var sandGeo = new THREE.BoxGeometry(BLOCK - GAP, BLOCK - GAP, BLOCK - GAP);
  var sandMat = new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 0.95, metalness: 0.0, envMap: null });

  /* 圓形沙盤：先數半徑內的顆數 */
  sandCount = 0;
  for (var cgx = -SAND_R + BLOCK / 2; cgx <= SAND_R - BLOCK / 2; cgx += BLOCK)
    for (var cgz = -SAND_R + BLOCK / 2; cgz <= SAND_R - BLOCK / 2; cgz += BLOCK)
      if (Math.hypot(cgx, cgz) <= SAND_R) sandCount++;
  sandBase = new Float32Array(sandCount * 3);
  sandQuat = new Float32Array(sandCount * 4);
  sandScale = new Float32Array(sandCount);
  sandDisp = new Float32Array(sandCount * 3);

  sandMesh = new THREE.InstancedMesh(sandGeo, sandMat, sandCount);
  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _c = new THREE.Color();
  var _s = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
  var _i = 0;
  var terrainHeight = Terrain.ready() ? Terrain.height : syntheticHeight;
  for (var gx = -SAND_R + BLOCK / 2; gx <= SAND_R - BLOCK / 2; gx += BLOCK) {
    for (var gz = -SAND_R + BLOCK / 2; gz <= SAND_R - BLOCK / 2; gz += BLOCK) {
      var gr = Math.hypot(gx, gz);
      if (gr > SAND_R) continue;               /* 圓形沙盤 */
      var thx = terrainHeight(gx, gz);
      var hy = thx + (cellHash(gx * 3 + 1, 5, gz * 3 + 2) - 0.5) * 0.12;
      var r1 = cellHash(gx, 1, gz), r2 = cellHash(gz, 3, gx);
      var r3 = cellHash(gz, 7, gx);
      _e.set((r1 - 0.5) * 0.10, 0, (r2 - 0.5) * 0.10);
      _q.setFromEuler(_e);
      _v.set(gx + (r3 - 0.5) * 0.5, hy, gz + (r1 - 0.5) * 0.5);
      var sc = 0.85 + r2 * 0.3;                 /* 每顆沙大小略有不同 */
      /* 邊緣溶解：62→92 漸隱帶，顆粒縮小+下沉，如被風吹散 */
      var dissolve = Math.min(1, Math.max(0, (gr - 62) / 30));
      if (dissolve > 0) {
        sc *= (1 - dissolve * 0.97);
        _v.y -= dissolve * dissolve * 0.45;
      }
      _s.set(sc, sc, sc);
      _m.compose(_v, _q, _s);
      sandMesh.setMatrixAt(_i, _m);
      sandBase[_i * 3] = _v.x; sandBase[_i * 3 + 1] = _v.y; sandBase[_i * 3 + 2] = _v.z;
      sandQuat[_i * 4] = _q.x; sandQuat[_i * 4 + 1] = _q.y; sandQuat[_i * 4 + 2] = _q.z; sandQuat[_i * 4 + 3] = _q.w;
      sandScale[_i] = sc;
      var bucketKey = sandBucketKey(_v.x, _v.z);
      if (!sandBuckets[bucketKey]) sandBuckets[bucketKey] = [];
      sandBuckets[bucketKey].push(_i);
      /* 地形法線著色：太陽（-30,22,-18 → 單位方向 -0.726,0.533,-0.436） */
      var hxp = terrainHeight(gx + BLOCK, gz), hxm = terrainHeight(gx - BLOCK, gz);
      var hzp = terrainHeight(gx, gz + BLOCK), hzm = terrainHeight(gx, gz - BLOCK);
      var dpx = (hxp - thx) / BLOCK;
      var dpz = (hzp - thx) / BLOCK;
      var ln = Math.hypot(-dpx, 1, -dpz);
      var ndl = ((-dpx / ln) * -0.726 + (1 / ln) * 0.533 + (-dpz / ln) * -0.436);
      var shade = 0.88 + 0.22 * Math.max(0, Math.min(1, ndl));
      /* 遮蔽 AO：被更高的鄰居包圍（谷底/縫隙）→ 變暗 */
      var nmax = Math.max(hxp, hxm, hzp, hzm);
      var shelter = Math.max(0, nmax - thx);
      var aoF = 1 - Math.min(0.28, shelter * 0.32);
      /* Hypsometric：低地暖灰 → 高地冷白，山脊才跳得出來 */
      var k = Math.max(0, Math.min(1, (thx - 0.2) / 5));
      var cr = (0.80 + 0.16 * k) * (0.98 + r2 * 0.03) * aoF * shade;
      var cg = (0.79 + 0.16 * k) * (0.98 + r2 * 0.03) * aoF * shade;
      var cb = (0.74 + 0.225 * k) * (0.98 + r2 * 0.03) * aoF * shade;
      /* 顏色漸隱入紙色（與溶解疊加） */
      var rim = dissolve;
      if (rim > 0) {
        cr += (1 - cr) * rim;
        cg += (1 - cg) * rim;
        cb += (1 - cb) * rim;
        _s.set(sc, sc, sc);
      }
      _c.setRGB(cr, cg, cb);
      sandMesh.setColorAt(_i, _c);
      _i++;
    }
  }
  sandMesh.instanceMatrix.needsUpdate = true;
  if (sandMesh.instanceColor) sandMesh.instanceColor.needsUpdate = true;
  sandMesh.castShadow = false;
  sandMesh.receiveShadow = true;
  scene.add(sandMesh);
  }   /* buildSand 結束 */

  /* ================= 地標：統一測繪基座 + 2D 全息符號投影 ================= */
  var landmarks = [];
  var unmappedBillboard = null;
  var unmappedTagNameEl = null;
  var fallbackTextEl = null;
  var interactiveMeshes = [];
  var beaconMat = null;
  var glowMat = null;
  var sharedGlowTex = null;
  var sharedRingTex = null;
  var sharedUnmappedRingTex = null;
  var sharedBeamTex = null;
  var maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);

  function makeGlowTexture() {
    if (sharedGlowTex) return sharedGlowTex;
    var c = document.createElement("canvas");
    c.width = c.height = 128;
    var g = c.getContext("2d");
    var grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, "rgba(212,178,62,0.85)");
    grad.addColorStop(0.4, "rgba(212,178,62,0.28)");
    grad.addColorStop(1, "rgba(212,178,62,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    sharedGlowTex = new THREE.CanvasTexture(c);
    return sharedGlowTex;
  }

  function makeSurveyRingTexture(dashed) {
    if (!dashed && sharedRingTex) return sharedRingTex;
    if (dashed && sharedUnmappedRingTex) return sharedUnmappedRingTex;
    var S = 256, C = S / 2;
    var c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");
    g.strokeStyle = "#FFFFFF";
    g.fillStyle = "#FFFFFF";

    /* 外圈測繪環 */
    g.lineWidth = 2.2;
    if (dashed) g.setLineDash([10, 10]);
    g.beginPath();
    g.arc(C, C, 108, 0, Math.PI * 2);
    g.stroke();

    if (!dashed) {
      /* 內圈虛線刻度環 */
      g.lineWidth = 1.4;
      g.globalAlpha = 0.55;
      g.setLineDash([4, 8]);
      g.beginPath();
      g.arc(C, C, 86, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;

      /* 四向基準刻線 + 45° 微刻度 */
      for (var i = 0; i < 8; i++) {
        var ang = i * Math.PI / 4;
        var major = (i % 2 === 0);
        var r0 = major ? 96 : 103;
        var r1 = major ? 120 : 113;
        g.lineWidth = major ? 2.6 : 1.4;
        g.beginPath();
        g.moveTo(C + Math.cos(ang) * r0, C + Math.sin(ang) * r0);
        g.lineTo(C + Math.cos(ang) * r1, C + Math.sin(ang) * r1);
        g.stroke();
      }
    } else {
      g.setLineDash([]);
      for (var j = 0; j < 4; j++) {
        var a2 = j * Math.PI / 2;
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(C + Math.cos(a2) * 98, C + Math.sin(a2) * 98);
        g.lineTo(C + Math.cos(a2) * 116, C + Math.sin(a2) * 116);
        g.stroke();
      }
    }

    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = maxAniso;
    if (dashed) sharedUnmappedRingTex = tex;
    else sharedRingTex = tex;
    return tex;
  }

  function makeBeamTexture() {
    if (sharedBeamTex) return sharedBeamTex;
    var c = document.createElement("canvas");
    c.width = 128;
    c.height = 256;
    var g = c.getContext("2d");

    /* 由發射口向上漸隱的光學投影錐 */
    var grad = g.createLinearGradient(0, 256, 0, 0);
    grad.addColorStop(0.0, "rgba(255,255,255,0.68)");
    grad.addColorStop(0.28, "rgba(255,255,255,0.34)");
    grad.addColorStop(0.75, "rgba(255,255,255,0.12)");
    grad.addColorStop(1.0, "rgba(255,255,255,0.02)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 256);

    /* 極細垂直折射線 + 橫向微掃描刻紋 */
    g.fillStyle = "rgba(255,255,255,0.32)";
    [8, 32, 64, 96, 120].forEach(function (x) {
      g.fillRect(x, 0, 1.5, 256);
    });
    g.fillStyle = "rgba(255,255,255,0.14)";
    for (var y = 16; y < 256; y += 16) {
      g.fillRect(0, y, 128, 1);
    }

    sharedBeamTex = new THREE.CanvasTexture(c);
    sharedBeamTex.anisotropy = maxAniso;
    return sharedBeamTex;
  }

  /* 統一線寬的現代主義 2D 幾何符號（512×512 座標系，中心 256,256） */
  function drawGlyph(g, icon, mainColor, accentColor, isEcho) {
    g.save();
    g.strokeStyle = mainColor;
    g.fillStyle = mainColor;
    g.lineWidth = isEcho ? 9 : 15;
    g.lineCap = "square";
    g.lineJoin = "miter";

    if (icon === "roster") {
      /* 收藏名冊：2×2 索引格陣 + 已登錄菱形高亮格 + 下方名錄刻線 */
      var cells = [
        [152, 146, false], [268, 146, true],
        [152, 248, false], [268, 248, false]
      ];
      cells.forEach(function (c2) {
        if (c2[2]) {
          g.strokeStyle = accentColor;
          g.strokeRect(c2[0], c2[1], 92, 78);
          if (!isEcho) {
            g.fillStyle = accentColor;
            g.beginPath();
            g.moveTo(c2[0] + 46, c2[1] + 18);
            g.lineTo(c2[0] + 66, c2[1] + 39);
            g.lineTo(c2[0] + 46, c2[1] + 60);
            g.lineTo(c2[0] + 26, c2[1] + 39);
            g.closePath();
            g.fill();
          }
          g.strokeStyle = mainColor;
        } else {
          g.strokeRect(c2[0], c2[1], 92, 78);
          g.beginPath();
          g.moveTo(c2[0] + 22, c2[1] + 39);
          g.lineTo(c2[0] + 70, c2[1] + 39);
          g.stroke();
        }
      });
      /* 底部索引條 */
      g.lineWidth = isEcho ? 7 : 12;
      g.beginPath();
      g.moveTo(152, 360); g.lineTo(292, 360);
      g.stroke();
      g.strokeStyle = accentColor;
      g.beginPath();
      g.moveTo(314, 360); g.lineTo(360, 360);
      g.stroke();

    } else if (icon === "signal") {
      /* 訊號廣播：垂直發射桅杆 + 幾何折線波紋 + 頂端節點 */
      g.beginPath();
      g.moveTo(256, 226); g.lineTo(256, 372);
      g.moveTo(208, 372); g.lineTo(304, 372);
      g.moveTo(226, 318); g.lineTo(256, 276); g.lineTo(286, 318);
      g.stroke();
      /* 兩層對稱折角波紋 */
      [-1, 1].forEach(function (dir) {
        g.beginPath();
        g.moveTo(256 + dir * 50, 172);
        g.lineTo(256 + dir * 78, 200);
        g.lineTo(256 + dir * 78, 240);
        g.lineTo(256 + dir * 50, 268);
        g.stroke();

        g.beginPath();
        g.moveTo(256 + dir * 86, 142);
        g.lineTo(256 + dir * 122, 178);
        g.lineTo(256 + dir * 122, 262);
        g.lineTo(256 + dir * 86, 298);
        g.stroke();
      });
      /* 核心發射菱形 */
      g.fillStyle = accentColor;
      g.strokeStyle = accentColor;
      g.beginPath();
      g.moveTo(256, 186); g.lineTo(284, 214); g.lineTo(256, 242); g.lineTo(228, 214);
      g.closePath();
      if (isEcho) g.stroke(); else g.fill();

    } else if (icon === "fleet") {
      /* 艦隊編隊：四機戰術梯隊菱形編組 + 中軸線 */
      g.lineWidth = isEcho ? 6 : 8;
      g.globalAlpha = isEcho ? 0.7 : 0.42;
      g.beginPath();
      g.moveTo(256, 130); g.lineTo(256, 382);
      g.moveTo(144, 266); g.lineTo(368, 266);
      g.stroke();
      g.globalAlpha = 1;
      g.lineWidth = isEcho ? 9 : 14;

      function chevron(cx, cy, sz, col, filled) {
        g.strokeStyle = col;
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(cx, cy - sz);
        g.lineTo(cx + sz * 0.94, cy + sz * 0.78);
        g.lineTo(cx, cy + sz * 0.24);
        g.lineTo(cx - sz * 0.94, cy + sz * 0.78);
        g.closePath();
        if (filled && !isEcho) g.fill(); else g.stroke();
      }
      /* 主旗艦 + 三組編隊翼機 */
      chevron(256, 172, 42, accentColor, true);
      chevron(180, 262, 33, mainColor, false);
      chevron(332, 262, 33, mainColor, false);
      chevron(256, 336, 33, mainColor, false);

    } else if (icon === "placeprint") {
      /* 地點相片卡：留白相卡外框 + 幾何定位針 + 座標題字線 */
      g.strokeRect(158, 132, 196, 248);
      g.beginPath();
      g.moveTo(158, 312); g.lineTo(354, 312);
      g.stroke();
      /* 幾何定位標記（切角八角針） */
      g.strokeStyle = accentColor;
      g.beginPath();
      g.moveTo(256, 166);
      g.lineTo(302, 212);
      g.lineTo(256, 280);
      g.lineTo(210, 212);
      g.closePath();
      g.stroke();
      if (!isEcho) {
        g.fillStyle = accentColor;
        g.fillRect(244, 200, 24, 24);
      }
      /* 題字帶橫線 */
      g.strokeStyle = mainColor;
      g.lineWidth = isEcho ? 7 : 12;
      g.beginPath();
      g.moveTo(188, 346); g.lineTo(280, 346);
      g.stroke();
      g.fillStyle = accentColor;
      if (!isEcho) g.fillRect(306, 336, 20, 20);

    } else if (icon === "rubbing") {
      /* 截圖拓印辨識：四角掃描取景框 + 橫向掃描光線 + 拓印中心核 */
      var bLen = 46;
      var x0 = 148, y0 = 148, x1 = 364, y1 = 364;
      g.beginPath();
      g.moveTo(x0, y0 + bLen); g.lineTo(x0, y0); g.lineTo(x0 + bLen, y0);
      g.moveTo(x1 - bLen, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + bLen);
      g.moveTo(x0, y1 - bLen); g.lineTo(x0, y1); g.lineTo(x0 + bLen, y1);
      g.moveTo(x1 - bLen, y1); g.lineTo(x1, y1); g.lineTo(x1, y1 - bLen);
      g.stroke();
      /* 內部剪影方格（角色框意象） */
      g.lineWidth = isEcho ? 8 : 13;
      g.strokeRect(202, 192, 108, 128);
      /* 橫向掃描線 */
      g.strokeStyle = accentColor;
      g.lineWidth = isEcho ? 9 : 14;
      g.beginPath();
      g.moveTo(132, 256); g.lineTo(380, 256);
      g.stroke();
      if (!isEcho) {
        g.fillStyle = accentColor;
        g.fillRect(243, 243, 26, 26);
      }

    } else if (icon === "automation") {
      /* 自動化循環：雙段八角工業循環迴路 + 箭頭 + 中央終端核心 */
      var r = 96;
      g.beginPath();
      /* 上半循環弧（幾何切角折線） */
      g.moveTo(256 - r, 232);
      g.lineTo(256 - r, 198);
      g.lineTo(210, 152);
      g.lineTo(302, 152);
      g.lineTo(256 + r, 198);
      /* 上方箭頭 */
      g.moveTo(256 + r - 30, 202);
      g.lineTo(256 + r, 202);
      g.lineTo(256 + r, 172);
      g.stroke();

      g.beginPath();
      /* 下半循環弧 */
      g.moveTo(256 + r, 280);
      g.lineTo(256 + r, 314);
      g.lineTo(302, 360);
      g.lineTo(210, 360);
      g.lineTo(256 - r, 314);
      /* 下方箭頭 */
      g.moveTo(256 - r + 30, 310);
      g.lineTo(256 - r, 310);
      g.lineTo(256 - r, 340);
      g.stroke();

      /* 中央自動化核心（菱形） */
      g.strokeStyle = accentColor;
      g.fillStyle = accentColor;
      g.beginPath();
      g.moveTo(256, 210); g.lineTo(302, 256); g.lineTo(256, 302); g.lineTo(210, 256);
      g.closePath();
      g.stroke();
      if (!isEcho) {
        g.beginPath();
        g.moveTo(256, 234); g.lineTo(278, 256); g.lineTo(256, 278); g.lineTo(234, 256);
        g.closePath();
        g.fill();
      }

    } else if (icon === "honeypot") {
      /* 兔罐蜜罐：切角罐體 + 兩枚幾何兔耳切線 + 中央誘餌告警核心 */
      g.beginPath();
      g.moveTo(204, 210); g.lineTo(190, 146); g.lineTo(222, 146); g.lineTo(236, 210);
      g.moveTo(308, 210); g.lineTo(322, 146); g.lineTo(290, 146); g.lineTo(276, 210);
      g.stroke();
      g.beginPath();
      g.moveTo(176, 210); g.lineTo(336, 210);
      g.stroke();
      g.beginPath();
      g.moveTo(190, 210);
      g.lineTo(164, 242);
      g.lineTo(164, 324);
      g.lineTo(198, 360);
      g.lineTo(314, 360);
      g.lineTo(348, 324);
      g.lineTo(348, 242);
      g.lineTo(322, 210);
      g.stroke();
      g.strokeStyle = accentColor;
      g.fillStyle = accentColor;
      g.beginPath();
      g.moveTo(256, 246); g.lineTo(296, 286); g.lineTo(256, 326); g.lineTo(216, 286);
      g.closePath();
      g.stroke();
      if (!isEcho) {
        g.beginPath();
        g.moveTo(256, 268); g.lineTo(274, 286); g.lineTo(256, 304); g.lineTo(238, 286);
        g.closePath();
        g.fill();
      }

    } else if (icon === "bridge") {
      /* 郵件橋接器：雙塔懸索橋架構 + 中央 V 形信封懸索 + 中子核心菱形 */
      g.lineWidth = isEcho ? 8 : 14;
      g.beginPath();
      g.moveTo(186, 184); g.lineTo(148, 290);
      g.moveTo(326, 184); g.lineTo(364, 290);
      g.stroke();

      /* 中央懸索 V（收進雙塔內緣） */
      g.save();
      g.strokeStyle = accentColor;
      g.lineWidth = isEcho ? 9 : 15;
      g.lineCap = "butt";
      g.beginPath();
      g.moveTo(186, 180); g.lineTo(256, 250); g.lineTo(326, 180);
      g.stroke();
      g.restore();

      /* 雙塔、橋面與下通道基準線 */
      g.strokeStyle = mainColor;
      g.lineWidth = isEcho ? 9 : 15;
      g.beginPath();
      g.moveTo(186, 154); g.lineTo(186, 354);
      g.moveTo(326, 154); g.lineTo(326, 354);
      g.moveTo(138, 294); g.lineTo(374, 294);
      g.stroke();
      g.lineWidth = isEcho ? 7 : 12;
      g.beginPath();
      g.moveTo(224, 344); g.lineTo(288, 344);
      g.stroke();

      /* 中央中子／中繼核心 */
      g.fillStyle = accentColor;
      g.strokeStyle = accentColor;
      g.lineWidth = isEcho ? 8 : 14;
      g.beginPath();
      g.moveTo(256, 222); g.lineTo(284, 250); g.lineTo(256, 278); g.lineTo(228, 250);
      g.closePath();
      if (isEcho) g.stroke(); else g.fill();

    } else if (icon === "securitykey") {
      /* FIDO2 硬體安全金鑰：頂部 USB 接頭 + 切角鑰匙本體 + 電容觸控菱形核心 + 吊飾孔 */
      /* USB 接頭外框與接點刻線 */
      g.strokeRect(210, 136, 92, 58);
      g.beginPath();
      g.moveTo(238, 158); g.lineTo(238, 176);
      g.moveTo(274, 158); g.lineTo(274, 176);
      g.stroke();
      /* 切角本體 */
      g.beginPath();
      g.moveTo(188, 194);
      g.lineTo(324, 194);
      g.lineTo(340, 210);
      g.lineTo(340, 344);
      g.lineTo(324, 360);
      g.lineTo(188, 360);
      g.lineTo(172, 344);
      g.lineTo(172, 210);
      g.closePath();
      g.stroke();
      /* 觸控感應核心（菱形） */
      g.strokeStyle = accentColor;
      g.fillStyle = accentColor;
      g.beginPath();
      g.moveTo(256, 224); g.lineTo(298, 266); g.lineTo(256, 308); g.lineTo(214, 266);
      g.closePath();
      g.stroke();
      if (!isEcho) {
        g.beginPath();
        g.moveTo(256, 248); g.lineTo(274, 266); g.lineTo(256, 284); g.lineTo(238, 266);
        g.closePath();
        g.fill();
      }
      /* 底部吊飾孔刻線 */
      g.strokeStyle = mainColor;
      g.lineWidth = isEcho ? 6 : 10;
      g.beginPath();
      g.moveTo(232, 332); g.lineTo(280, 332);
      g.stroke();

    } else {
      /* 未登錄／預設：虛線空心菱形與十字準星 */
      g.setLineDash([14, 12]);
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(256, 152); g.lineTo(360, 256); g.lineTo(256, 360); g.lineTo(152, 256);
      g.closePath();
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(230, 256); g.lineTo(282, 256);
      g.moveTo(256, 230); g.lineTo(256, 282);
      g.stroke();
    }
    g.restore();
  }

  /* 繪製 2D 全息投影板貼圖：邊緣羽化虛化 + 中心清晰幾何符號，避免貼紙感 */
  function makeHoloTexture(icon, code, mode) {
    var S = 512, C = S / 2;
    var c = document.createElement("canvas");
    c.width = c.height = S;
    var g = c.getContext("2d");

    /* 共用柔邊羽化遮罩：四邊自然淡出到透明 */
    function featherEdges(innerR, outerR) {
      g.save();
      g.globalCompositeOperation = "destination-in";
      var mask = g.createRadialGradient(C, C, innerR, C, C, outerR);
      mask.addColorStop(0.0, "rgba(0,0,0,1)");
      mask.addColorStop(0.58, "rgba(0,0,0,0.92)");
      mask.addColorStop(0.82, "rgba(0,0,0,0.34)");
      mask.addColorStop(1.0, "rgba(0,0,0,0)");
      g.fillStyle = mask;
      g.fillRect(0, 0, S, S);
      g.restore();
    }

    if (mode === "echo") {
      /* 視差殘影層：不畫硬外框，只留柔焦符號殘影 */
      g.save();
      g.shadowColor = "rgba(255, 255, 255, 0.9)";
      g.shadowBlur = 14;
      drawGlyph(g, icon, "rgba(255,255,255,0.82)", "rgba(255,255,255,0.9)", true);
      g.restore();
      featherEdges(70, 240);
    } else if (mode === "unmapped") {
      var uGrad = g.createRadialGradient(C, C, 20, C, C, 215);
      uGrad.addColorStop(0.0, "rgba(225, 231, 228, 0.48)");
      uGrad.addColorStop(0.6, "rgba(225, 231, 228, 0.16)");
      uGrad.addColorStop(1.0, "rgba(225, 231, 228, 0)");
      g.fillStyle = uGrad;
      g.fillRect(0, 0, S, S);

      g.save();
      g.shadowColor = "rgba(23, 32, 36, 0.25)";
      g.shadowBlur = 8;
      drawGlyph(g, "unmapped", "rgba(23, 32, 36, 0.56)", "rgba(23, 32, 36, 0.56)", false);
      g.restore();
      featherEdges(60, 228);
    } else {
      var isActive = (mode === "active");

      /* 1. 柔邊光學投影場（無硬邊矩形，從中心向四邊自然虛化淡出） */
      var bg = g.createRadialGradient(C, C, 28, C, C, 236);
      if (isActive) {
        bg.addColorStop(0.0, "rgba(17, 23, 26, 0.84)");
        bg.addColorStop(0.52, "rgba(17, 23, 26, 0.62)");
        bg.addColorStop(0.80, "rgba(17, 23, 26, 0.18)");
        bg.addColorStop(1.0, "rgba(17, 23, 26, 0)");
      } else {
        bg.addColorStop(0.0, "rgba(224, 232, 230, 0.64)");
        bg.addColorStop(0.50, "rgba(224, 232, 230, 0.38)");
        bg.addColorStop(0.78, "rgba(224, 232, 230, 0.10)");
        bg.addColorStop(1.0, "rgba(224, 232, 230, 0)");
      }
      g.fillStyle = bg;
      g.fillRect(0, 0, S, S);

      /* 2. 柔化光學掃描紋 + 淡淡的切角定位角標（帶 blur，非銳利貼紙邊框） */
      var scan = document.createElement("canvas");
      scan.width = scan.height = S;
      var sg = scan.getContext("2d");

      sg.fillStyle = isActive ? "rgba(212, 178, 62, 0.11)" : "rgba(23, 32, 36, 0.065)";
      for (var y = 44; y < S - 44; y += 8) {
        sg.fillRect(44, y, S - 88, 1.5);
      }

      /* 虛化四角定位括號與底部光束銜接微光 */
      var pad = 64, brk = 28;
      sg.save();
      sg.strokeStyle = isActive ? "rgba(212, 178, 62, 0.85)" : "rgba(23, 32, 36, 0.44)";
      sg.shadowColor = isActive ? "rgba(212, 178, 62, 0.65)" : "rgba(45, 133, 142, 0.45)";
      sg.shadowBlur = 10;
      sg.lineWidth = 4;
      sg.beginPath();
      sg.moveTo(pad, pad + brk); sg.lineTo(pad, pad); sg.lineTo(pad + brk, pad);
      sg.moveTo(S - pad - brk, pad); sg.lineTo(S - pad, pad); sg.lineTo(S - pad, pad + brk);
      sg.moveTo(pad, S - pad - brk); sg.lineTo(pad, S - pad); sg.lineTo(pad + brk, S - pad);
      sg.moveTo(S - pad - brk, S - pad); sg.lineTo(S - pad, S - pad); sg.lineTo(S - pad, S - pad - brk);
      sg.stroke();
      sg.restore();

      /* 頂部淡出微標尺與微編號 */
      sg.fillStyle = isActive ? "rgba(212, 178, 62, 0.9)" : "rgba(212, 178, 62, 0.85)";
      sg.fillRect(pad + 14, pad + 14, 10, 10);
      if (code) {
        sg.font = '700 21px "JetBrains Mono", ui-monospace, monospace';
        sg.fillStyle = isActive ? "rgba(247, 248, 245, 0.78)" : "rgba(17, 23, 26, 0.64)";
        sg.textBaseline = "middle";
        sg.fillText(code, pad + 34, pad + 20);
      }

      /* 對掃描紋與外圍角標套用柔邊羽化，四邊自然溶入空氣 */
      sg.globalCompositeOperation = "destination-in";
      var fMask = sg.createRadialGradient(C, C, 90, C, C, 244);
      fMask.addColorStop(0.0, "rgba(0,0,0,1)");
      fMask.addColorStop(0.68, "rgba(0,0,0,0.85)");
      fMask.addColorStop(0.90, "rgba(0,0,0,0.22)");
      fMask.addColorStop(1.0, "rgba(0,0,0,0)");
      sg.fillStyle = fMask;
      sg.fillRect(0, 0, S, S);
      g.drawImage(scan, 0, 0);

      /* 3. 中央 2D 幾何符號：保持高對比清晰，外圍加一層細緻光學光暈 */
      var mainCol = isActive ? "#F7F8F5" : "#11171A";
      var accCol = isActive ? "#D4B23E" : "#1F7A84";
      g.save();
      g.shadowColor = isActive ? "rgba(212, 178, 62, 0.55)" : "rgba(45, 133, 142, 0.36)";
      g.shadowBlur = isActive ? 14 : 9;
      drawGlyph(g, icon, mainCol, accCol, false);
      g.restore();

      /* 4. 整體疊上極輕微的全息掃描切隙，讓符號本身也帶投影光柵感 */
      g.save();
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = "rgba(0, 0, 0, 0.11)";
      for (var sy = 0; sy < S; sy += 6) {
        g.fillRect(0, sy, S, 1.5);
      }
      g.restore();
    }

    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    return tex;
  }

  /* 供地下室 sublevel.js 共用同一套幾何圖示 */
  window.SITE_GLYPHS = { drawGlyph: drawGlyph };

  /* 統一 voxel 測繪基座（6×3×6 切角階梯台 + 內凹發射井） */
  function buildPlinthModel(dormant) {
    var mats = dormant
      ? [vxMat(0xD3D9D5), vxMat(0xB8C0BC), vxMat(0xE2E6E2), vxMat(0xA6B0AC)]
      : [vxMat(0xD5DBD7), vxMat(0xB3BCB7), vxMat(0xEFF2EF), vxMat(0x8E9994)];
    var b = [
      /* 切角八角底盤（45° 裁角呼應 UI 切角幾何） */
      [-3, 0, -2, 6, 1, 4, 0],
      [-2, 0, -3, 4, 1, 6, 0],
      /* 中層基座 */
      [-2, 1, -2, 4, 1, 4, 1],
      /* 頂部四角校準墩 + 中央內凹發射井 */
      [-2, 2, -2, 1, 1, 1, 2],
      [1, 2, -2, 1, 1, 1, 2],
      [-2, 2, 1, 1, 1, 1, 2],
      [1, 2, 1, 1, 1, 1, 2],
      [-1, 2, -1, 2, 1, 2, 3]
    ];
    return { mesh: voxelModel(b, mats), mats: mats };
  }

  /* 貼合地形高度的地面測繪環（避免被沙粒頂面吃掉；旋轉由貼圖 UV 驅動） */
  function buildDrapedSurveyRing(wx, wz, baseH, size, mat) {
    var seg = 16;
    var geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i), lz = pos.getZ(i);
      var h = Terrain.ready() ? Terrain.height(wx + lx, wz + lz) : baseH;
      /* 沙粒最大靜態頂面高於中心約 0.43，抬高 0.50 確保 360° 不被沙床深度測試遮擋 */
      pos.setY(i, (h - baseH) + 0.50);
    }
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, mat);
  }

  function registerLandmark(p, group, opts) {
    opts = opts || {};
    var mats = opts.plinthMats ? opts.plinthMats.slice() : [];
    group.traverse(function (o) {
      if (o.isMesh) {
        o.userData.landmarkId = p.id;
        if (o.userData.hitTarget) interactiveMeshes.push(o);
      }
    });
    var L = {
      id: p.id,
      group: group,
      baseY: opts.baseY || 0,
      mats: mats,
      label: opts.label || null,
      labelBaseY: opts.labelBaseY || 15.6,
      holoGroup: opts.holoGroup || null,
      holoBaseY: opts.holoBaseY || 8.95,
      idleMat: opts.idleMat || null,
      activeMat: opts.activeMat || null,
      echoMat: opts.echoMat || null,
      ringMesh: opts.ringMesh || null,
      ringTex: opts.ringTex || null,
      ringMat: opts.ringMat || null,
      beamMat: opts.beamMat || null,
      stemMat: opts.stemMat || null,
      coreMat: opts.coreMat || null,
      glowMat: opts.glowMat || null,
      phase: opts.phase || 0,
      blend: 0,
      state: { hover: false, sel: false }
    };
    scene.add(group);
    landmarks.push(L);
    return L;
  }

  function makeLabel(p, y, extraClass) {
    var el = document.createElement("div");
    el.className = "tag" + (extraClass ? " " + extraClass : "");
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    var openAria = tr("openProjectAria", null);
    el.setAttribute("aria-label", typeof openAria === "function" ? openAria(p.title) : ("開啟 " + p.title + " 專案詳情"));
    el.dataset.title = p.title;
    el.innerHTML = '<span class="tag-id">' + p.id + "</span>" +
      '<span class="tag-name">' + p.slug.toUpperCase() + "</span>";
    function activate() {
      select(p.id);
      document.dispatchEvent(new CustomEvent("sandbox:select", { detail: { id: p.id } }));
    }
    el.addEventListener("click", function (event) {
      event.stopPropagation();
      activate();
    });
    el.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      activate();
    });
    var lab = new THREE.CSS2DObject(el);
    lab.position.set(0, y, 0);
    return lab;
  }

  /* ---- 統一節點建構器：Voxel 測繪基座 + 光學投射 + 2D 全息符號 ---- */
  function buildHoloMarker(p, idx) {
    var g = new THREE.Group();
    var bh = Terrain.ready() ? Terrain.height(p.landmark.pos[0], p.landmark.pos[1]) : 0;
    g.position.set(p.landmark.pos[0], bh, p.landmark.pos[1]);
    g.scale.setScalar(p.landmark.scale || 1);

    /* 1. 統一 Voxel 測繪基座 */
    var plinth = buildPlinthModel(false);
    plinth.mesh.traverse(function (o) {
      if (o.isMesh) o.userData.hitTarget = true;
    });
    g.add(plinth.mesh);

    /* 2. 貼合沙面地形的旋轉測繪環（網格靜止貼地，由 UV 旋轉刻度） */
    var ringTex = makeSurveyRingTexture(false).clone();
    ringTex.center.set(0.5, 0.5);
    ringTex.anisotropy = maxAniso;
    ringTex.needsUpdate = true;
    var ringMat = new THREE.MeshBasicMaterial({
      map: ringTex,
      color: 0x172024,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      toneMapped: false
    });
    var ringMesh = buildDrapedSurveyRing(p.landmark.pos[0], p.landmark.pos[1], bh, 6.8, ringMat);
    g.add(ringMesh);

    /* 3. 中央發射核心 + 柔光 */
    var coreMat = new THREE.MeshStandardMaterial({
      color: 0x6E6A63,
      emissive: 0xD4B23E,
      emissiveIntensity: 1.35,
      roughness: 0.4,
      metalness: 0.1
    });
    var core = new THREE.Mesh(new THREE.BoxGeometry(BLOCK * 0.56, BLOCK * 0.56, BLOCK * 0.56), coreMat);
    core.position.set(0, 3.15 * BLOCK, 0);
    core.rotation.set(Math.PI / 4, Math.PI / 4, 0);
    g.add(core);
    if (!beaconMat) {
      coreMat.__mesh = core;
      beaconMat = coreMat;
    }

    var localGlowMat = new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    var glow = new THREE.Sprite(localGlowMat);
    glow.position.copy(core.position);
    glow.scale.set(2.3, 2.3, 1);
    g.add(glow);
    if (!glowMat) glowMat = localGlowMat;

    /* 4. 垂直光學投影錐（方錐棱鏡）+ 中央校準細軸（高度隨節點 holoY 對齊） */
    var holoBaseY = (typeof p.landmark.holoY === "number") ? p.landmark.holoY : 9.0;
    var beamH = Math.max(2.6, holoBaseY - 5.0);
    var beamCenterY = 1.95 + beamH / 2;

    var beamMat = new THREE.MeshBasicMaterial({
      map: makeBeamTexture(),
      color: 0x2D858E,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 0.42, beamH, 4, 1, true), beamMat);
    beam.position.y = beamCenterY;
    beam.rotation.y = Math.PI / 4;
    g.add(beam);

    var stemMat = new THREE.MeshBasicMaterial({
      color: 0x172024,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      toneMapped: false
    });
    var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, beamH, 6), stemMat);
    stem.position.y = beamCenterY;
    g.add(stem);

    /* 5. 柱狀 Billboard 2D 全息符號投影板（淺底冷墨 + 選取深底金 + 視差殘影層） */
    var code = String(idx + 1).padStart(2, "0");
    var icon = p.landmark.icon || "roster";
    var plateSize = 6.3;
    var plateGeo = new THREE.PlaneGeometry(plateSize, plateSize);

    var holoGroup = new THREE.Group();
    holoGroup.position.set(0, holoBaseY, 0);

    var echoMat = new THREE.MeshBasicMaterial({
      map: makeHoloTexture(icon, code, "echo"),
      color: 0x2D858E,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    var echoPlane = new THREE.Mesh(plateGeo, echoMat);
    echoPlane.position.z = -0.44;
    holoGroup.add(echoPlane);

    var idleMat = new THREE.MeshBasicMaterial({
      map: makeHoloTexture(icon, code, "idle"),
      transparent: true,
      opacity: 0.98,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    var idlePlane = new THREE.Mesh(plateGeo, idleMat);
    idlePlane.renderOrder = 2;
    holoGroup.add(idlePlane);

    var activeMat = new THREE.MeshBasicMaterial({
      map: makeHoloTexture(icon, code, "active"),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    var activePlane = new THREE.Mesh(plateGeo, activeMat);
    activePlane.position.z = 0.04;
    activePlane.renderOrder = 3;
    holoGroup.add(activePlane);

    g.add(holoGroup);

    /* 6. 透明互動命中區（同時覆蓋基座與懸浮全息符號） */
    var hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false
    });
    var hitBoxH = holoBaseY + 4.0;
    var hitBox = new THREE.Mesh(new THREE.BoxGeometry(6.6, hitBoxH, 6.6), hitMat);
    hitBox.position.y = hitBoxH / 2;
    hitBox.userData.hitTarget = true;
    g.add(hitBox);

    var labelBaseY = holoBaseY + 7.2;
    var L = registerLandmark(p, g, {
      baseY: bh,
      plinthMats: plinth.mats,
      holoGroup: holoGroup,
      holoBaseY: holoBaseY,
      labelBaseY: labelBaseY,
      idleMat: idleMat,
      activeMat: activeMat,
      echoMat: echoMat,
      ringMesh: ringMesh,
      ringTex: ringTex,
      ringMat: ringMat,
      beamMat: beamMat,
      stemMat: stemMat,
      coreMat: coreMat,
      glowMat: localGlowMat,
      phase: idx * 1.15
    });
    L.label = makeLabel(p, labelBaseY);
    g.add(L.label);
    return L;
  }

  /* ---- 未登錄區：同款測繪基座（未通電／留白投影槽） ---- */
  function buildUnmapped() {
    if (UNMAPPED.hidden) return;
    var g = new THREE.Group();
    var ux = UNMAPPED.pos ? UNMAPPED.pos[0] : -42;
    var uz = UNMAPPED.pos ? UNMAPPED.pos[1] : 26;
    var uh = Terrain.ready() ? Terrain.height(ux, uz) : 0;
    g.position.set(ux, uh, uz);

    var plinth = buildPlinthModel(true);
    g.add(plinth.mesh);

    var ringMat = new THREE.MeshBasicMaterial({
      map: makeSurveyRingTexture(true),
      color: 0x172024,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      toneMapped: false
    });
    var ring = buildDrapedSurveyRing(ux, uz, uh, 5.6, ringMat);
    g.add(ring);

    var holo = new THREE.Group();
    holo.position.set(0, 4.7, 0);
    var plateMat = new THREE.MeshBasicMaterial({
      map: makeHoloTexture("unmapped", "", "unmapped"),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    var plate = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), plateMat);
    holo.add(plate);
    g.add(holo);
    unmappedBillboard = holo;

    var el = document.createElement("div");
    el.className = "tag unmapped";
    el.innerHTML = '<span class="tag-id">UNMAPPED</span><span class="tag-name">' + tr("unmappedTag", "未登錄") + "</span>";
    unmappedTagNameEl = el.querySelector(".tag-name");
    var lab = new THREE.CSS2DObject(el);
    lab.position.set(0, 9.0, 0);
    g.add(lab);
    scene.add(g);
  }

  /* ---- 地下室入口 B1：下沉式暗石板豎井階梯 + 微光琥珀刻線 ---- */
  function buildSublevelHatch() {
    if (!SUBLEVEL || !SUBLEVEL.hatchPos) return;
    var hx = SUBLEVEL.hatchPos[0], hz = SUBLEVEL.hatchPos[1];
    var hh = Terrain.ready() ? Terrain.height(hx, hz) : 0;
    var g = new THREE.Group();
    g.position.set(hx, hh, hz);

    var mats = [
      vxMat(0xAEB6B2), /* 0 外框水泥圍堰 */
      vxMat(0x6D7572), /* 1 深石板台階 */
      vxMat(0x2B2D2C)  /* 2 井內陰影 */
    ];
    var b = [
      /* 外框圍堰（開口朝向 +Z 方便閱讀） */
      [-3, 0, -3, 6, 1, 1, 0],
      [-3, 0, -2, 1, 1, 5, 0],
      [2, 0, -2, 1, 1, 5, 0],
      [-3, 1, -3, 6, 1, 1, 0],
      /* 階梯往下沉入深處 */
      [-2, 0, -2, 4, 1, 1, 2],
      [-2, 0, -1, 4, 1, 1, 2],
      [-2, 0, 0, 4, 1, 1, 1],
      [-2, 0, 1, 4, 1, 1, 1],
      [-2, 0, 2, 4, 1, 1, 0]
    ];
    var model = voxelModel(b, mats);
    model.traverse(function (o) {
      if (o.isMesh) {
        o.userData.landmarkId = "SUBLEVEL";
        interactiveMeshes.push(o);
      }
    });
    g.add(model);

    /* 微弱琥珀警示條（提示這是可互動入口） */
    var barMat = new THREE.MeshBasicMaterial({ color: 0xD4B23E, toneMapped: false });
    var bar = new THREE.Mesh(new THREE.BoxGeometry(BLOCK * 2.2, BLOCK * 0.25, BLOCK * 0.25), barMat);
    bar.position.set(0, BLOCK * 2.1, -BLOCK * 2.4);
    g.add(bar);

    /* 井內暗底覆片 */
    var voidMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(BLOCK * 4, BLOCK * 2.6),
      new THREE.MeshBasicMaterial({ color: 0x11120E })
    );
    voidMesh.rotation.x = -Math.PI / 2;
    voidMesh.position.set(0, BLOCK * 0.96, -BLOCK * 0.8);
    voidMesh.userData.landmarkId = "SUBLEVEL";
    interactiveMeshes.push(voidMesh);
    g.add(voidMesh);

    /* 透明擴大命中區 */
    var hitBox = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 5.2, 5.2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
    );
    hitBox.position.y = 2.6;
    hitBox.userData.landmarkId = "SUBLEVEL";
    interactiveMeshes.push(hitBox);
    g.add(hitBox);

    var el = document.createElement("div");
    el.className = "tag hatch";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", tr("sublevelAria", "進入 B1 地下"));
    el.innerHTML = '<span class="tag-id">B1 ↓</span><span class="tag-name">' + tr("sublevelTag", "地下") + "</span>";
    hatchTagNameEl = el.querySelector(".tag-name");
    function enterSublevel() {
      document.dispatchEvent(new CustomEvent("sandbox:descend"));
    }
    el.addEventListener("click", function (ev) {
      ev.stopPropagation();
      enterSublevel();
    });
    el.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      enterSublevel();
    });
    var lab = new THREE.CSS2DObject(el);
    lab.position.set(0, 6.2, 0);
    g.add(lab);
    scene.add(g);
  }

  /* ================= 填充：沙丘樹、岩堆、小屋 ================= */
  /* seeded RNG：每次載入畫面一致 */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function buildFiller() {
    var leafM1 = mkMat(0xE6EAE6, { side: THREE.DoubleSide });
    var leafM2 = mkMat(0xDDE2DE, { side: THREE.DoubleSide });
    var trunkM = mkMat(0xC2C9C4);
    var rockM = vxMat(0xBEC5C1);
    var turbineM = mkMat(0xD4DAD6);
    var turbineBladeM = mkMat(0xE8ECE8, { side: THREE.DoubleSide });
    var turbineTowerGeo = new THREE.CylinderGeometry(0.18, 0.34, 5.2, 6);
    var turbineHubGeo = new THREE.SphereGeometry(0.34, 8, 6);
    var turbineNacelleGeo = new THREE.BoxGeometry(0.55, 0.42, 0.9);
    var turbineBladeGeo = new THREE.BufferGeometry();
    turbineBladeGeo.setAttribute("position", new THREE.Float32BufferAttribute([
      -0.10, 0.28, 0,
       0.12, 0.28, 0,
       0.28, 2.05, 0,
      -0.14, 1.68, 0
    ], 3));
    turbineBladeGeo.setIndex([0, 1, 2, 0, 2, 3]);
    turbineBladeGeo.computeVertexNormals();

    /* 有意留縫的三角碎片樹冠；兩份 geometry 交錯材質，但共用於所有樹。 */
    function treeShardGeometry(parity) {
      var pos = [];
      function band(count, baseY, tipY, radius, tipRadius, phase) {
        for (var i = 0; i < count; i++) {
          if (i % 2 !== parity) continue;
          var center = phase + i / count * Math.PI * 2;
          var half = Math.PI / count * 0.58;
          var tipAngle = center + (i % 2 ? -0.16 : 0.16);
          var leftY = baseY + (i % 3) * 0.08;
          var rightY = baseY + ((i + 1) % 3) * 0.08;
          pos.push(
            Math.cos(center - half) * radius, leftY, Math.sin(center - half) * radius,
            Math.cos(center + half) * radius, rightY, Math.sin(center + half) * radius,
            Math.cos(tipAngle) * tipRadius, tipY, Math.sin(tipAngle) * tipRadius
          );
        }
      }
      band(6, 1.05, 3.20, 1.48, 0.16, 0.00);
      band(5, 2.00, 4.05, 1.12, 0.12, 0.34);
      band(4, 2.95, 4.62, 0.76, 0.08, 0.10);
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      return geo;
    }
    var treeShardGeo1 = treeShardGeometry(0);
    var treeShardGeo2 = treeShardGeometry(1);

    function tree(tx, tz, s, ry) {
      var g = new THREE.Group();
      g.position.set(tx, Terrain.ready() ? Terrain.height(tx, tz) : 0, tz);
      g.scale.setScalar(s);
      g.rotation.y = ry;

      /* 明確建立的破碎三角面樹冠，不再依賴錯誤的 voxel 面。 */
      var trunk = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.35, 0.48), trunkM);
      trunk.position.y = 0.675;
      var shards1 = new THREE.Mesh(treeShardGeo1, leafM1);
      var shards2 = new THREE.Mesh(treeShardGeo2, leafM2);
      [trunk, shards1, shards2].forEach(function (mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      });
      scene.add(g);
    }

    /* 各節點可自訂淨空半徑（統一測繪底座僅需 5.5 單位，讓地景呼吸）。 */
    function clearOfLandmarks(x, z, padding) {
      for (var i = 0; i < PROJECTS.length; i++) {
        if (PROJECTS[i].layer === "sublevel") continue;
        var lp = PROJECTS[i].landmark;
        if (!lp || !lp.pos) continue;
        var clearance = (lp.clearance || 5.5) + (padding || 0);
        if (Math.hypot(x - lp.pos[0], z - lp.pos[1]) < clearance) return false;
      }
      if (SUBLEVEL && SUBLEVEL.hatchPos) {
        if (Math.hypot(x - SUBLEVEL.hatchPos[0], z - SUBLEVEL.hatchPos[1]) < (SUBLEVEL.clearance || 6.0) + (padding || 0)) return false;
      }
      return true;
    }

    /* 樹木：分簇散佈（樹叢）+ 地形篩選（海拔帶 / 坡度 / 避開地標） */
    var rng = mulberry32(20260810);
    var umPos = (UNMAPPED && !UNMAPPED.hidden && UNMAPPED.pos) ? UNMAPPED.pos : null;
    var planted = 0;
    var guard = 0;
    window.__treeCount = 0;
    while (planted < 52 && guard < 4000) {
      guard++;
      var cx = (rng() * 2 - 1) * 82;
      var cz = (rng() * 2 - 1) * 82;
      var px = cx + (rng() * 2 - 1) * 13;          /* 簇內偏移：樹聚成叢 */
      var pz = cz + (rng() * 2 - 1) * 13;
      if (Math.hypot(px, pz) > 56) continue;       /* 遠離溶解帶 */
      var th = Terrain.ready() ? Terrain.height(px, pz) : 0;
      if (th < 0.4 || th > 4.6) continue;          /* 海拔帶：避開市區與山頂裸岩 */
      if (Math.abs(Terrain.ready() ? Terrain.height(px + 1.4, pz) - th : 0) > 0.4) continue;  /* 太陡不長 */
      if (!clearOfLandmarks(px, pz, 0)) continue;
      if (umPos && Math.hypot(px - umPos[0], pz - umPos[1]) < 7) continue;
      tree(px, pz, 0.7 + rng() * 0.8, rng() * Math.PI);
      planted++; window.__treeCount++;
    }

    /* 散落的測量標記：小山丘上的小方塊堆 */
    var markRng = mulberry32(777);
    var marks = 0;
    guard = 0;
    while (marks < 9 && guard < 2000) {
      guard++;
      var mx = (markRng() * 2 - 1) * 70;
      var mz = (markRng() * 2 - 1) * 70;
      if (Math.hypot(mx, mz) > 54) continue;
      var mh = Terrain.ready() ? Terrain.height(mx, mz) : 0;
      if (mh < 0.5 || mh > 5) continue;
      if (!clearOfLandmarks(mx, mz, 1.5)) continue;
      var mg = new THREE.Group();
      mg.position.set(mx, mh, mz);
      mg.rotation.y = markRng() * Math.PI;
      var mm = [vxMat(0xCFD5D1), vxMat(0xEDF0ED)];
      mg.add(voxelModel([
        [-0.5, 0, -0.5, 1, 1, 1, 0],
        [-0.5, 1, -0.5, 1, 1, 1, 1]
      ], mm));
      scene.add(mg);
      marks++;
    }

    var rockRng = mulberry32(99);
    var rcount = 0;
    guard = 0;
    while (rcount < 20 && guard < 3000) {
      guard++;
      var rx = (rockRng() * 2 - 1) * 75;
      var rz = (rockRng() * 2 - 1) * 75;
      if (Math.hypot(rx, rz) > 56) continue;
      var rh = Terrain.ready() ? Terrain.height(rx, rz) : 0;
      if (rh < 0.6 || rh > 7) continue;
      if (Math.abs(Terrain.ready() ? Terrain.height(rx + 1.4, rz) - rh : 0) > 0.5) continue;
      if (!clearOfLandmarks(rx, rz, 1)) continue;
      var rg = new THREE.Group();
      rg.position.set(rx, rh, rz);
      rg.rotation.y = rockRng() * Math.PI;
      var b = [
        [toB(0) - 0.5, 0, toB(0) - 0.5, 1, 1, 1, 0],
        [toB(0) - 0.5, 1, toB(0) - 0.5, 1, 1, 1, 0]
      ];
      if (rockRng() < 0.5) b.push([toB(0.9), 0, toB(0.9), 1, 1, 1, 0]);
      rg.add(voxelModel(b, [rockM]));
      scene.add(rg);
      rcount++;
    }

    /* 山脊上的小型風力發電機：以清楚的三葉輪廓取代封閉小屋。 */
    function windTurbine(hx, hz, scale, facing, bladeAngle, speed) {
      var tg = new THREE.Group();
      tg.position.set(hx, Terrain.ready() ? Terrain.height(hx, hz) : 0, hz);
      tg.scale.setScalar(scale);
      tg.rotation.y = facing;

      var tower = new THREE.Mesh(turbineTowerGeo, turbineM);
      tower.position.y = 2.6;
      var nacelle = new THREE.Mesh(turbineNacelleGeo, turbineM);
      nacelle.position.set(0, 5.12, 0.12);
      var rotor = new THREE.Group();
      rotor.position.set(0, 5.18, 0.62);
      rotor.rotation.z = bladeAngle;
      for (var i = 0; i < 3; i++) {
        var blade = new THREE.Mesh(turbineBladeGeo, turbineBladeM);
        blade.rotation.z = i * Math.PI * 2 / 3;
        rotor.add(blade);
      }
      var hub = new THREE.Mesh(turbineHubGeo, turbineM);
      rotor.add(hub);
      turbineRotors.push({ rotor: rotor, speed: speed });
      [tower, nacelle, hub].forEach(function (mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      rotor.children.forEach(function (mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });
      tg.add(tower, nacelle, rotor);
      scene.add(tg);
    }
    /* 航母佔用東側前景後，風機整組退到後方山脊，保留景深但不穿過船身。 */
    windTurbine(18, 10, 0.76, 0.10, 0.18, 0.34);
    windTurbine(30, 7, 0.82, 0.04, 0.88, 0.31);
    windTurbine(42, 10, 0.86, -0.08, 1.42, 0.36);
    windTurbine(53, 17, 0.78, 0.06, 0.54, 0.32);
  }

  /* ================= 互動：hover / 選取 ================= */
  var ray = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var hoveredId = null;
  var current = null;
  var camTween = null;

  function hitTest(e) {
    var rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    var hits = ray.intersectObjects(interactiveMeshes, false);
    return hits.length ? hits[0].object.userData.landmarkId : null;
  }

  /* 滑鼠 → 地形投影（兩段式精修） */
  var _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  var _hitV = new THREE.Vector3();
  function updateCursorGround(e) {
    var rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    _plane.constant = 0;
    if (!ray.ray.intersectPlane(_plane, _hitV)) return;
    var h1 = Terrain.ready() ? Terrain.height(_hitV.x, _hitV.z) : 0;
    _plane.constant = -h1;
    if (ray.ray.intersectPlane(_plane, _hitV)) {
      cursorGround.set(_hitV.x, h1, _hitV.z);
    }
  }

  /* 標記脈衝：金圈漣漪，向外擴散推沙 */
  function spawnRipple(x, z) {
    var h = Terrain.ready() ? Terrain.height(x, z) : 0;
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.08, 64),
      new THREE.MeshBasicMaterial({
        color: 0xFFFFFF, transparent: true, opacity: 0.55,
        side: THREE.DoubleSide, depthWrite: false
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, h + 0.07, z);
    scene.add(ring);
    ripples.push({
      x: x, z: z, r: 1.4, maxR: 34, speed: 18,
      age: 0, dur: 2.5, fade: 1, baseY: h + 0.07, ring: ring
    });
  }

  /* 沙粒位移：游標推沙 + 漣漪環帶（每幀更新被影響的沙粒矩陣） */
  var _tmpM = new THREE.Matrix4();
  var _tmpQ = new THREE.Quaternion();
  var _tmpTiltQ = new THREE.Quaternion();
  var _tmpAxis = new THREE.Vector3();
  var _tmpV = new THREE.Vector3();
  var _tmpS = new THREE.Vector3();

  function collectSandCandidates(x, z, outer, inner) {
    var minX = Math.floor((x - outer) / SAND_BUCKET_SIZE);
    var maxX = Math.floor((x + outer) / SAND_BUCKET_SIZE);
    var minZ = Math.floor((z - outer) / SAND_BUCKET_SIZE);
    var maxZ = Math.floor((z + outer) / SAND_BUCKET_SIZE);
    var halfDiagonal = SAND_BUCKET_SIZE * Math.SQRT2 / 2;
    for (var cellX = minX; cellX <= maxX; cellX++) {
      for (var cellZ = minZ; cellZ <= maxZ; cellZ++) {
        var centerX = (cellX + 0.5) * SAND_BUCKET_SIZE;
        var centerZ = (cellZ + 0.5) * SAND_BUCKET_SIZE;
        var centerDistance = Math.hypot(centerX - x, centerZ - z);
        if (centerDistance - halfDiagonal > outer) continue;
        if (inner > 0 && centerDistance + halfDiagonal < inner) continue;
        var bucket = sandBuckets[cellX + "," + cellZ];
        if (!bucket) continue;
        for (var bi = 0; bi < bucket.length; bi++) sandCandidates.add(bucket[bi]);
      }
    }
  }

  function updateSand(dt) {
    if (!sandAnimating && ripples.length === 0) return;
    sandAnimating = true;
    var follow = 1 - Math.exp(-18 * dt);
    cursorSmooth.lerp(cursorGround, follow);
    cursorVel.multiplyScalar(Math.exp(-7.5 * dt));   /* 時間制衰減：不同 FPS 手感一致 */
    var R = 9.0, CORE = 1.65, R2 = R * R;
    var dirty = false;
    var cx = cursorSmooth.x, cz = cursorSmooth.z;
    var vx = cursorVel.x, vz = cursorVel.z;
    var cursorSpeed = Math.hypot(vx, vz);

    sandCandidates.clear();
    sandActive.forEach(function (i) { sandCandidates.add(i); });
    if (cursorOn) collectSandCandidates(cx, cz, R, 0);
    for (var qr = 0; qr < ripples.length; qr++) {
      var queryRipple = ripples[qr];
      collectSandCandidates(
        queryRipple.x, queryRipple.z,
        queryRipple.r + 1.8,
        Math.max(0, queryRipple.r - 1.8)
      );
    }
    sandNextActive.clear();

    sandCandidates.forEach(function (i) {
      var bx = sandBase[i * 3], by = sandBase[i * 3 + 1], bz = sandBase[i * 3 + 2];
      var tx = 0, ty = 0, tz = 0;
      var driven = false;
      var effectStrength = 0;
      if (cursorOn) {
        var dx = bx - cx, dz = bz - cz;
        var d2 = dx * dx + dz * dz;
        if (d2 < R2) {
          driven = true;
          var d = Math.sqrt(d2) + 0.001;
          var density = Math.exp(-Math.pow(d / 4.55, 1.7));
          var chance = cellHash(bx * 1.7, 19, bz * 1.7);
          var coreWeight = Math.max(0, 1 - d / CORE);
          var participation = Math.max(coreWeight, Math.max(0, Math.min(1, (density - chance * 0.78) * 2.4)));
          if (participation > 0.002) {
            var field = density * participation;
            effectStrength = field;
            var clear = Math.max(0, CORE - d) * (0.68 + cellHash(bx, 23, bz) * 0.18);
            var repel = clear + field * 0.42;
            var nx2 = dx / d, nz2 = dz / d;
            var tangent = (cellHash(bx, 29, bz) - 0.5) * field * 0.62;
            tx += nx2 * repel - nz2 * tangent;
            tz += nz2 * repel + nx2 * tangent;
            ty += (cellHash(bx, 31, bz) - 0.48) * field * 0.86;
            var lead = Math.min(1, cursorSpeed / 10) * field * 0.006;
            tx += vx * lead;
            tz += vz * lead;
          } else {
            driven = false;
          }
        }
      }
      for (var r = 0; r < ripples.length; r++) {
        var rp = ripples[r];
        var rx = bx - rp.x, rz = bz - rp.z;
        var rd = Math.sqrt(rx * rx + rz * rz) + 0.001;
        var bw = 1.8;
        var dd = Math.abs(rd - rp.r);
        if (dd < bw) {
          driven = true;
          var k = (1 - dd / bw) * rp.fade;
          effectStrength = Math.max(effectStrength, k);
          tx += (rx / rd) * k * 0.58;
          tz += (rz / rd) * k * 0.58;
          ty += k * 1.15;
        }
      }
      /* 排斥場快速讓位；游標離開後平滑回到原始沙床。 */
      var px = sandDisp[i * 3], py = sandDisp[i * 3 + 1], pz = sandDisp[i * 3 + 2];
      var rate = driven ? 15 : 4.2;
      var s = 1 - Math.exp(-rate * dt);
      var nx = px + (tx - px) * s;
      var ny = py + (ty - py) * s;
      var nz = pz + (tz - pz) * s;
      var md = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
      if (!driven && md < 0.018) {
        nx = 0; ny = 0; nz = 0; md = 0;           /* 微小殘差歸零，避免永久掃描 */
      }
      if (driven || md > 0) sandNextActive.add(i);
      if (Math.abs(nx - px) > 0.0005 || Math.abs(ny - py) > 0.0005 || Math.abs(nz - pz) > 0.0005) {
        sandDisp[i * 3] = nx; sandDisp[i * 3 + 1] = ny; sandDisp[i * 3 + 2] = nz;
        _tmpQ.set(sandQuat[i * 4], sandQuat[i * 4 + 1], sandQuat[i * 4 + 2], sandQuat[i * 4 + 3]);
        var visual = Math.max(Math.min(1, md / 0.52), Math.min(1, effectStrength) * 0.82);
        var tiltAngle = cellHash(bx, 37, bz) * Math.PI * 2;
        _tmpAxis.set(Math.cos(tiltAngle), 0, Math.sin(tiltAngle));
        _tmpTiltQ.setFromAxisAngle(_tmpAxis, visual * (0.10 + cellHash(bx, 41, bz) * 0.14));
        _tmpQ.multiply(_tmpTiltQ);
        _tmpV.set(bx + nx, by + ny, bz + nz);
        var scaleBoost = 1 + visual * (0.10 + cellHash(bx, 43, bz) * 0.08);
        _tmpS.setScalar(sandScale[i] * scaleBoost);
        _tmpM.compose(_tmpV, _tmpQ, _tmpS);
        sandMesh.setMatrixAt(i, _tmpM);
        dirty = true;
      }
    });

    var activeSwap = sandActive;
    sandActive = sandNextActive;
    sandNextActive = activeSwap;
    if (dirty) sandMesh.instanceMatrix.needsUpdate = true;
    if (ripples.length === 0 && !dirty) sandAnimating = false;
  }

  function setHover(id) {
    if (id === hoveredId) return;
    hoveredId = id;
    landmarks.forEach(function (L) {
      L.state.hover = (L.id === id);
      if (L.label) L.label.element.classList.toggle("hot", L.id === id);
    });
    renderer.domElement.style.cursor = id ? "pointer" : "";
  }

  function tweenAzimuthTo(theta) {
    var dx = camera.position.x - controls.target.x;
    var dz = camera.position.z - controls.target.z;
    var r = Math.hypot(dx, dz);
    var cur = Math.atan2(dx, dz);
    var d = theta - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    camTween = { r: r, cur: cur, d: d, t: 0, dur: RM ? 0.001 : 1.15 };
  }

  function select(id) {
    current = id;
    landmarks.forEach(function (L) {
      L.state.sel = (L.id === id);
      L.state.hover = false;
      if (L.label) {
        L.label.element.classList.toggle("hot", L.id === id);
        L.label.element.classList.toggle("dim", L.id !== id);
      }
    });
    var p = PROJECTS.find(function (x) { return x.id === id; });
    if (p && p.landmark) {
      tweenAzimuthTo(Math.atan2(p.landmark.pos[0], p.landmark.pos[1]));
      spawnRipple(p.landmark.pos[0], p.landmark.pos[1]);   /* 標記脈衝：白沙漣漪 */
    }
  }

  function deselect() {
    current = null;
    landmarks.forEach(function (L) {
      L.state.sel = false;
      if (L.label) L.label.element.classList.remove("hot", "dim");
    });
  }

  /* ---- 事件 ---- */
  var downPos = null;
  renderer.domElement.addEventListener("pointerdown", function (e) {
    downPos = { x: e.clientX, y: e.clientY };
    lastInteraction = performance.now();
  });
  renderer.domElement.addEventListener("pointermove", function (e) {
    /* 手機拖曳交給鏡頭／頁面手勢；避免每幀掃描整座沙床。點擊漣漪仍由 pointerup 處理。 */
    if (e.pointerType === "touch") {
      lastInteraction = performance.now();
      return;
    }
    setHover(hitTest(e));
    updateCursorGround(e);
    cursorOn = true;
    sandAnimating = true;
    lastInteraction = performance.now();
    var jump = Math.hypot(cursorGround.x - lastCursor.x, cursorGround.z - lastCursor.z);
    if (jump > 25) {
      /* 首次移動 / 大跳躍：不產生速度 */
      lastCursor.copy(cursorGround);
      cursorSmooth.copy(cursorGround);
      cursorVel.set(0, 0, 0);
    } else {
      cursorVel.set((cursorGround.x - lastCursor.x) * 60, 0, (cursorGround.z - lastCursor.z) * 60);
      var vl = Math.hypot(cursorVel.x, cursorVel.z);
      if (vl > 14) cursorVel.multiplyScalar(14 / vl);   /* 速度限幅 */
      lastCursor.copy(cursorGround);
    }
  });
  renderer.domElement.addEventListener("pointerleave", function () {
    cursorOn = false;
    sandAnimating = true;
  });
  renderer.domElement.addEventListener("pointerup", function (e) {
    if (!downPos) return;
    var moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (moved > 6) return;
    updateCursorGround(e);   /* tap 不一定觸發 pointermove：以實際放開位置重新投影 */
    var id = hitTest(e);
    if (id === "SUBLEVEL") {
      document.dispatchEvent(new CustomEvent("sandbox:descend"));
    } else if (id) {
      select(id);
      document.dispatchEvent(new CustomEvent("sandbox:select", { detail: { id: id } }));
    } else {
      spawnRipple(cursorGround.x, cursorGround.z);
      if (current) document.dispatchEvent(new CustomEvent("sandbox:close"));
    }
  });
  renderer.domElement.addEventListener("pointerleave", function () { setHover(null); });

  document.addEventListener("site:open", function (e) { select(e.detail.id); });
  document.addEventListener("site:close", deselect);
  document.addEventListener("site:lang", function () {
    if (unmappedTagNameEl) unmappedTagNameEl.textContent = tr("unmappedTag", "未登錄");
    if (hatchTagNameEl) {
      hatchTagNameEl.textContent = tr("sublevelTag", "地下");
      hatchTagNameEl.parentNode.setAttribute("aria-label", tr("sublevelAria", "進入 B1 地下"));
    }
    if (fallbackTextEl) fallbackTextEl.textContent = tr("fallback", "沙盤需要 WebGL — 請換個瀏覽器，或往下捲動檢視 PROJECT 專案清單。");
    var openAria = tr("openProjectAria", null);
    landmarks.forEach(function (L) {
      if (L.label && L.label.element && L.label.element.dataset.title && typeof openAria === "function") {
        L.label.element.setAttribute("aria-label", openAria(L.label.element.dataset.title));
      }
    });
  });

  /* ================= 動畫迴圈 ================= */
  var sigSel = new THREE.Color(0xD4B23E).multiplyScalar(0.42);
  var sigHov = new THREE.Color(0xD4B23E).multiplyScalar(0.22);
  var black = new THREE.Color(0x000000);
  var colInk = new THREE.Color(0x172024);
  var colData = new THREE.Color(0x4DA9B2);
  var colSignal = new THREE.Color(0xD4B23E);
  var _wp = new THREE.Vector3();
  var lastSandUpdate = 0;
  var sceneVisible = true;
  var pageScrolling = false;
  var scrollTimer = 0;
  var hero = container.closest(".sandbox") || container;

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      sceneVisible = !!entries[0].isIntersecting;
      if (sceneVisible) lastInteraction = performance.now();
    }, { rootMargin: "0px" }).observe(hero);
  }
  window.addEventListener("scroll", function () {
    pageScrolling = true;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () { pageScrolling = false; }, 140);
  }, { passive: true });

  function animate() {
    requestAnimationFrame(animate);
    var nowMs = performance.now();
    if (surfacePaused || !sceneVisible || document.hidden) {
      clock.getDelta();
      return;
    }
    if (mobileRender && pageScrolling && nowMs - lastRenderTime < 1000 / 20) return;
    if (nowMs - lastInteraction > 2000 && !sandAnimating && !camTween) {
      var idleFps = mobileRender ? 24 : 30;
      if (nowMs - lastRenderTime < 1000 / idleFps) return;
    }
    lastRenderTime = nowMs;
    renderCount++;
    var dt = clock.getDelta();
    var t = clock.elapsedTime;

    if (camTween) {
      camTween.t += dt;
      var k = Math.min(1, camTween.t / camTween.dur);
      var ease = 1 - Math.pow(1 - k, 3);
      var a = camTween.cur + camTween.d * ease;
      camera.position.x = controls.target.x + Math.sin(a) * camTween.r;
      camera.position.z = controls.target.z + Math.cos(a) * camTween.r;
      if (k >= 1) camTween = null;
    } else if (!RM && !DEBUG && nowMs - lastInteraction > 1200) {
      /* 真正按秒計算的低速環繞；不受 24/30/60fps 或 Firefox rAF 節流影響。 */
      var idleAngle = dt * 0.022;
      var idleX = camera.position.x - controls.target.x;
      var idleZ = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + idleX * Math.cos(idleAngle) + idleZ * Math.sin(idleAngle);
      camera.position.z = controls.target.z - idleX * Math.sin(idleAngle) + idleZ * Math.cos(idleAngle);
    }

    landmarks.forEach(function (L) {
      var sel = L.state.sel, hov = L.state.hover;
      var dim = sel ? false : (current !== null && !hov && L.id !== current);
      var targetBlend = sel ? 1.0 : hov ? 0.55 : 0.0;
      L.blend += (targetBlend - L.blend) * 0.14;

      /* 基座細微回饋：亮色強調與未選取降噪 */
      L.mats.forEach(function (m) {
        var base = m.userData.baseColor;
        if (!base) return;
        var targetColor = base.clone().multiplyScalar(dim ? 0.78 : 1);
        var targetE = sel ? sigSel : hov ? sigHov : black;
        m.color.lerp(targetColor, 0.13);
        m.emissive.lerp(targetE, 0.13);
      });

      /* 2D 全息投影板：柱狀 Billboard（垂直站立、水平面向鏡頭）+ 緩慢懸浮 */
      if (L.holoGroup) {
        L.group.getWorldPosition(_wp);
        L.holoGroup.rotation.y = Math.atan2(camera.position.x - _wp.x, camera.position.z - _wp.z);
        var bob = RM ? 0 : Math.sin(t * 1.45 + L.phase) * 0.22;
        var lift = sel ? 0.95 : hov ? 0.50 : 0;
        var targetHoloY = L.holoBaseY + bob + lift;
        L.holoGroup.position.y += (targetHoloY - L.holoGroup.position.y) * 0.14;
        var targetScale = sel ? 1.09 : hov ? 1.04 : 1.0;
        var curScale = L.holoGroup.scale.x;
        L.holoGroup.scale.setScalar(curScale + (targetScale - curScale) * 0.14);
        if (L.label) {
          var targetLabelY = L.labelBaseY + lift;
          L.label.position.y += (targetLabelY - L.label.position.y) * 0.14;
        }
      }

      /* 投影貼圖與光束狀態過渡 */
      var vis = dim ? 0.36 : 1.0;
      if (L.activeMat) L.activeMat.opacity = L.blend * vis;
      if (L.idleMat) L.idleMat.opacity = (1 - L.blend * 0.88) * 0.98 * vis;
      if (L.echoMat) {
        L.echoMat.color.lerp(L.blend > 0.25 ? colSignal : colData, 0.14);
        L.echoMat.opacity = (0.28 + L.blend * 0.18) * vis;
      }
      if (L.beamMat) {
        L.beamMat.color.lerp(L.blend > 0.25 ? colSignal : colData, 0.14);
        L.beamMat.opacity = (0.22 + L.blend * 0.16) * vis;
      }
      if (L.stemMat) {
        L.stemMat.color.lerp(L.blend > 0.25 ? colSignal : colInk, 0.14);
        L.stemMat.opacity = (0.36 + L.blend * 0.48) * vis;
      }
      if (L.ringTex && L.ringMat) {
        if (!RM) L.ringTex.rotation += dt * (0.12 + L.blend * 0.48);
        L.ringMat.color.lerp(L.blend > 0.25 ? colSignal : colInk, 0.14);
        L.ringMat.opacity = (0.38 + L.blend * 0.52) * vis;
      }
      if (L.coreMat) {
        var pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + L.phase);
        L.coreMat.emissiveIntensity = (1.15 + 0.45 * pulse + L.blend * 0.9) * (dim ? 0.5 : 1);
        if (L.glowMat) L.glowMat.opacity = (0.38 + 0.28 * pulse + L.blend * 0.32) * vis;
      }
    });

    if (unmappedBillboard) {
      unmappedBillboard.parent.getWorldPosition(_wp);
      unmappedBillboard.rotation.y = Math.atan2(camera.position.x - _wp.x, camera.position.z - _wp.z);
    }

    if (!RM) {
      turbineRotors.forEach(function (turbine) {
        turbine.rotor.rotation.z += dt * turbine.speed;
      });
    }

    /* 漣漪：金圈外擴 + 消失 */
    for (var ri = ripples.length - 1; ri >= 0; ri--) {
      var rp = ripples[ri];
      rp.r += dt * rp.speed;
      rp.age += dt;
      var radiusProgress = Math.min(1, rp.r / rp.maxR);
      var life = Math.max(0, 1 - rp.age / rp.dur);
      var edge = 1 - Math.max(0, Math.min(1, (radiusProgress - 0.76) / 0.24));
      rp.fade = Math.pow(life, 1.35) * edge;
      rp.ring.scale.set(rp.r, rp.r, 1);
      rp.ring.material.opacity = 0.44 * rp.fade;
      rp.ring.position.y = rp.baseY - (1 - rp.fade) * 0.13;
      if (rp.fade < 0.005 || rp.age >= rp.dur) {
        scene.remove(rp.ring);
        rp.ring.geometry.dispose();
        rp.ring.material.dispose();
        ripples.splice(ri, 1);
      }
    }
    if (!mobileRender || nowMs - lastSandUpdate >= 1000 / 30) {
      updateSand(dt);
      lastSandUpdate = nowMs;
    }

    controls.target.y = baseTargetY + Math.sin(t * 0.25) * 0.35;   /* 鏡頭呼吸 */
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }

  function onResize() {
    var w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    if (narrowState !== isNarrow()) {
      narrowState = isNarrow();
      applyCameraFraming();
    } else {
      applyCameraViewOffset(w, h);
      camera.updateProjectionMatrix();
    }
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
  }
  window.addEventListener("resize", onResize);

  /* ================= 啟動（等地形載入） ================= */
  reportBoot(50, "LOADING TERRAIN");
  Terrain.load(function (ok) {
    reportBoot(64, ok ? "ASSEMBLING TERRAIN" : "GENERATING TERRAIN");
    requestAnimationFrame(function () {
      setTimeout(function () {
        try {
          buildSand();
          reportBoot(82, "ASSEMBLING LANDMARKS");
          buildUnmapped();
          buildSublevelHatch();
          PROJECTS.forEach(function (p, idx) {
            if (!p.landmark || p.layer === "sublevel" || !p.landmark.pos) return;
            buildHoloMarker(p, idx);
          });
          buildFiller();
          window.SURFACE_CTRL = {
            pause: function () { surfacePaused = true; },
            resume: function () { surfacePaused = false; lastInteraction = performance.now(); },
            isActive: function () { return !surfacePaused; }
          };
          reportBoot(96, "CALIBRATING VIEW");
          animate();
          document.dispatchEvent(new CustomEvent("sandbox:ready"));
        } catch (error) {
          showFallback();
          document.dispatchEvent(new CustomEvent("sandbox:error"));
          if (DEBUG) console.error(error);
        }
      }, 0);
    });
  });

  /* ================= 工具 ================= */
  function webglAvailable() {
    try {
      var c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) { return false; }
  }
  function showFallback() {
    var d = document.createElement("div");
    d.className = "fallback";
    var inner = document.createElement("div");
    inner.className = "fb-inner mono";
    inner.textContent = tr("fallback", "沙盤需要 WebGL — 請換個瀏覽器，或往下捲動檢視 PROJECT 專案清單。");
    fallbackTextEl = inner;
    d.appendChild(inner);
    container.appendChild(d);
  }

  /* ================= Debug：WebGL readback（?debug=1） ================= */
  if (DEBUG) {
    window.__sceneStats = function () {
      var gl = renderer.getContext();
      var w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      var buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      var n = 0, sum = 0, min = 255, max = 0, dark = 0, mid = 0, hist = {};
      for (var i = 0; i < buf.length; i += 4) {
        if (buf[i + 3] < 128) continue;
        var v = Math.round((buf[i] + buf[i + 1] + buf[i + 2]) / 3);
        sum += v; n++;
        if (v < min) min = v;
        if (v > max) max = v;
        if (v < 140) dark++;
        if (v > 215) mid++;
        var k = Math.floor(v / 32) * 32;
        hist[k] = (hist[k] || 0) + 1;
      }
      var hh = [];
      for (var k in hist) hh.push([+k, hist[k]]);
      hh.sort(function (a, b) { return a[0] - b[0]; });
      return { n: n, mean: +(sum / n).toFixed(1), min: min, max: max, darkPct: +(dark / n * 100).toFixed(1), brightPct: +(mid / n * 100).toFixed(1), hist: hh };
    };
    window.__landmarkScreen = function (id) {
      var L = landmarks.find(function (l) { return l.id === id; });
      if (!L) return null;
      var v = new THREE.Vector3();
      L.group.getWorldPosition(v);
      v.project(camera);
      return {
        x: Math.round((v.x + 1) / 2 * window.innerWidth),
        y: Math.round((-v.y + 1) / 2 * window.innerHeight),
        z: +v.z.toFixed(2)
      };
    };
    window.__projPoint = function (wx, wy, wz) {
      var v = new THREE.Vector3(wx, wy, wz).project(camera);
      return {
        x: Math.round((v.x + 1) / 2 * window.innerWidth),
        y: Math.round((-v.y + 1) / 2 * window.innerHeight),
        z: +v.z.toFixed(2)
      };
    };
    window.__beaconInfo = function () {
      if (!beaconMat || !beaconMat.__mesh) return "no beacon mesh ref";
      var m = beaconMat.__mesh;
      var v = new THREE.Vector3();
      m.getWorldPosition(v);
      return {
        world: v.toArray().map(function (n) { return +n.toFixed(2); }),
        emissiveHex: "#" + beaconMat.emissive.getHexString(),
        emissiveIntensity: +beaconMat.emissiveIntensity.toFixed(2),
        visible: m.visible
      };
    };
    window.__renderRate = function () { return renderCount; };
    window.__performanceProfile = function () {
      return {
        mobile: mobileRender,
        pixelRatio: renderer.getPixelRatio(),
        shadowMap: sun.shadow.mapSize.x,
        sceneVisible: sceneVisible,
        pageScrolling: pageScrolling
      };
    };
    window.__sandDebug = function () {
      var maxD = 0, cnt = 0;
      for (var i = 0; i < sandCount; i++) {
        var d = Math.abs(sandDisp[i * 3]) + Math.abs(sandDisp[i * 3 + 1]) + Math.abs(sandDisp[i * 3 + 2]);
        if (d > 0.004) cnt++;
        if (d > maxD) maxD = d;
      }
      return {
        animating: sandAnimating,
        cursorOn: cursorOn,
        ripples: ripples.length,
        activeGrains: sandActive.size,
        candidateGrains: sandCandidates.size,
        movedGrains: cnt,
        maxDisp: +maxD.toFixed(3)
      };
    };
    window.__interactionDebug = function () {
      return {
        cursorGround: [cursorGround.x, cursorGround.y, cursorGround.z].map(function (n) { return +n.toFixed(3); }),
        ripples: ripples.map(function (r) { return { x: +r.x.toFixed(3), z: +r.z.toFixed(3) }; })
      };
    };
    window.__readPixel = function (sx, sy) {
      var gl = renderer.getContext();
      var w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      var buf = new Uint8Array(4);
      gl.readPixels(Math.floor(sx), h - 1 - Math.floor(sy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return Array.prototype.slice.call(buf);
    };
    window.__sceneMap = function (cols) {
      var gl = renderer.getContext();
      var w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      var buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      var rows = Math.round(cols * h / w);
      var ramp = " .:-=+*#%@";
      var out = [];
      for (var r = rows - 1; r >= 0; r--) {
        var line = "";
        for (var c = 0; c < cols; c++) {
          var x = Math.floor((c + 0.5) / cols * w);
          var y = Math.floor((r + 0.5) / rows * h);
          var i = (y * w + x) * 4;
          if (buf[i + 3] < 128) { line += " "; continue; }
          var v = Math.round((buf[i] + buf[i + 1] + buf[i + 2]) / 3);
          line += ramp[Math.min(9, Math.floor(v / 26))];
        }
        out.push(line);
      }
      return out.join("\n");
    };
  }
})();
