import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { newBoard, columnHeight, isBoardFull, SIZE } from './game/board.js';
import { checkWin } from './game/check-win.js';
import { screenDirToBoardDir } from './game/screen-dir.js';
import { reduceSelection } from './game/selection.js';
import { createSession } from './game/session.js';
import { pickMove } from './game/ai/pick-move.js';

/* ============================================================
   遊戲邏輯
   ============================================================ */
const SPACING = 1.2; // 柱距（橫向呼吸感）
const BEAD_R = 0.45;
// 球心垂直堆疊間距：球直徑 + 微小防 z-fight；不沿用 SPACING，避免 0.3 真空隙
const BEAD_STACK_GAP = BEAD_R * 2 * 1.02;
const POLE_R = 0.06;
// 柱高：恰好包住 4 顆球（底層球底 → 頂層球頂 + 微小 margin）
const POLE_H = (SIZE - 1) * BEAD_STACK_GAP + BEAD_R * 2 + 0.05;

// 棋盤垂直範圍：底座底面 y=-BASE_THICKNESS（局部）→ 柱頂 y=POLE_H（局部）
// 為了讓整個棋盤的「幾何中點」落在世界原點 (0,0,0)，需把 boardGroup 下移此中點值
const BASE_THICKNESS = 0.25;
const BOARD_MIN_Y = -BASE_THICKNESS; // 底座底面（局部座標）
const BOARD_MAX_Y = POLE_H; // 柱頂（局部座標）
const BOARD_VISUAL_CENTER = (BOARD_MIN_Y + BOARD_MAX_Y) / 2; // 真正幾何中點

let board, currentPlayer, moveHistory, gameOver, scores;
let selected = null; // 鍵盤選取的格子 {x, z}，null 表示未啟用

const session = createSession({ storage: window.localStorage });

/* === NPC 回合排程 === */
const AI_THINK_MS = 500; // 思考節奏:即使算得更快也停這麼久
let aiMoveTimer = null;

function cancelPendingAiMove() {
  if (aiMoveTimer) {
    clearTimeout(aiMoveTimer);
    aiMoveTimer = null;
    session.setPhase('humanTurn');
  }
}

function maybeScheduleAiMove() {
  if (gameOver || !session.isAiTurn(currentPlayer)) return;
  session.setPhase('aiThinking');
  updateTurnUI();
  aiMoveTimer = setTimeout(() => {
    aiMoveTimer = null;
    const move = pickMove(board, currentPlayer, session.getState().difficulty);
    session.setPhase('humanTurn');
    if (move) tryDrop(move.x, move.z);
  }, AI_THINK_MS);
}

/* ============================================================
   Three.js
   ============================================================ */
const wrap = document.getElementById('canvas-wrap');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf5efe4);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// ACESFilmic tone mapping：cinematic 對比與飽和、linear→sRGB 館內色彩
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace; // 顯式設置防版本漂移
wrap.appendChild(renderer.domElement);

// 燈光重平衡：ACES 對中亮度區段保留最完整、需降 ambient 保 direct
scene.add(new THREE.AmbientLight(0xfff5e8, 0.55));
const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.05);
keyLight.position.set(6, 12, 4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -10;
keyLight.shadow.camera.right = 10;
keyLight.shadow.camera.top = 10;
keyLight.shadow.camera.bottom = -10;
keyLight.shadow.bias = -0.0005;
keyLight.shadow.radius = 4;
scene.add(keyLight);

// 補光：稍微帶一點冷色，模擬天光（ACES 黑場壓縮會吃掉它，反而需要保住）
const fillLight = new THREE.DirectionalLight(0xc8d6e0, 0.35);
fillLight.position.set(-5, 6, -3);
scene.add(fillLight);

// Rim light：相機背後上方，補棋珠輪廓邊光（強化垂直堆疊辨識度）
const rimLight = new THREE.DirectionalLight(0xfff5e8, 0.5);
rimLight.position.set(-3, 8, -6);
scene.add(rimLight);

// 半球光：地面反射的暖色補光
const hemi = new THREE.HemisphereLight(0xfff5e8, 0xb8a07a, 0.3);
scene.add(hemi);

/**
 * 程序生成木紋紋理：底色 + noise + 沿 x 軸的細直線（年輪暗示）。
 * 不透明 — 直接作為 floor 的 map，由 floor 自己接收陰影，不需額外 plane。
 * 純 canvas、無外部資源、無 shader。
 * @returns {THREE.CanvasTexture}
 */
function createWoodTexture() {
  const SIZE_PX = 512;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE_PX;
  canvas.height = SIZE_PX;
  const ctx = canvas.getContext('2d');
  // 底色：淺木桌面 #e8d9bf
  ctx.fillStyle = '#e8d9bf';
  ctx.fillRect(0, 0, SIZE_PX, SIZE_PX);
  // Step 1：低頻 noise 疊上深咖啡（紙纖維/木屑質感）
  const img = ctx.getImageData(0, 0, SIZE_PX, SIZE_PX);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random();
    if (v >= 0.6) {
      const noise = (v - 0.6) * 0.18; // 0..0.072 混合比例
      img.data[i] = Math.round(img.data[i] * (1 - noise) + 90 * noise);
      img.data[i + 1] = Math.round(img.data[i + 1] * (1 - noise) + 70 * noise);
      img.data[i + 2] = Math.round(img.data[i + 2] * (1 - noise) + 50 * noise);
    }
  }
  ctx.putImageData(img, 0, 0);
  // Step 2：年輪細線（沿 x 軸隨機間距、極淡）
  ctx.strokeStyle = 'rgba(120, 90, 60, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 24; i++) {
    const y = Math.random() * SIZE_PX;
    const wobble = Math.random() * 6 - 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(SIZE_PX * 0.33, y + wobble, SIZE_PX * 0.66, y - wobble, SIZE_PX, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace; // canvas 是 sRGB、配合 ACES 顯式設定
  tex.needsUpdate = true;
  return tex;
}

// 地板：淺木桌面（map = 木紋紋理、單一 plane 直接接收陰影）
const FLOOR_Y = -BOARD_VISUAL_CENTER - 0.4;
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({
    map: createWoodTexture(),
    roughness: 0.85,
    metalness: 0,
  })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = FLOOR_Y;
floor.receiveShadow = true;
scene.add(floor);

// 細格線：很淡的木紋暗示（紋理層之上、淡化避免打架）
const grid = new THREE.GridHelper(20, 20, 0xc8b394, 0xd4c4a8);
grid.position.y = FLOOR_Y + 0.01;
grid.material.transparent = true;
grid.material.opacity = 0.2; // 木紋紋理已提供質感、grid 線淡化避免打架
scene.add(grid);

/* ============================================================
   棋盤：所有東西放進 boardGroup
   局部座標：底座頂面 = y=0，柱頂 = y=POLE_H
   外層平移：boardGroup.y = -BOARD_VISUAL_CENTER
   結果：整個棋盤的垂直中點落在世界原點 (0,0,0)
   ============================================================ */
const boardGroup = new THREE.Group();
boardGroup.position.y = -BOARD_VISUAL_CENTER;
scene.add(boardGroup);

// 底座：深木色
const baseGeo = new THREE.BoxGeometry(SIZE * SPACING + 0.6, BASE_THICKNESS, SIZE * SPACING + 0.6);
const baseMesh = new THREE.Mesh(
  baseGeo,
  new THREE.MeshStandardMaterial({
    color: 0x8b6f4e, // 中深木色
    roughness: 0.65,
    metalness: 0,
  })
);
baseMesh.position.y = -BASE_THICKNESS / 2;
baseMesh.castShadow = true;
baseMesh.receiveShadow = true;
boardGroup.add(baseMesh);

const edgeLines = new THREE.LineSegments(
  new THREE.EdgesGeometry(baseGeo),
  new THREE.LineBasicMaterial({ color: 0x5a4632, transparent: true, opacity: 0.5 })
);
edgeLines.position.y = -BASE_THICKNESS / 2;
boardGroup.add(edgeLines);

// 柱子
const poles = [];
const poleMat = new THREE.MeshStandardMaterial({
  color: 0xc9a878, // 淺木色
  roughness: 0.7,
  metalness: 0,
});

for (let x = 0; x < SIZE; x++) {
  for (let z = 0; z < SIZE; z++) {
    const px = (x - (SIZE - 1) / 2) * SPACING;
    const pz = (z - (SIZE - 1) / 2) * SPACING;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(POLE_R, POLE_R, POLE_H, 16), poleMat);
    pole.position.set(px, POLE_H / 2, pz);
    pole.castShadow = true;
    boardGroup.add(pole);

    // 半徑 = 半格距:整格柱狀範圍可點(手機 fat-finger 治本),相鄰格不重疊
    const hitbox = new THREE.Mesh(
      new THREE.CylinderGeometry(SPACING * 0.49, SPACING * 0.49, POLE_H, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitbox.position.set(px, POLE_H / 2, pz);
    hitbox.userData = { x, z };
    boardGroup.add(hitbox);

    poles.push({ mesh: pole, hitbox, x, z });
  }
}

/* === 鍵盤選取游標 === */
// 外環：較大、實色
const cursorOuter = new THREE.Mesh(
  new THREE.RingGeometry(BEAD_R * 1.05, BEAD_R * 1.25, 48),
  new THREE.MeshBasicMaterial({
    color: 0x3d342a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
  })
);
cursorOuter.rotation.x = -Math.PI / 2;
cursorOuter.position.y = 0.02;
boardGroup.add(cursorOuter);

// 內環：較小、棋色
const cursorInner = new THREE.Mesh(
  new THREE.RingGeometry(BEAD_R * 0.78, BEAD_R * 0.92, 48),
  new THREE.MeshBasicMaterial({
    color: 0xc84238,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
  })
);
cursorInner.rotation.x = -Math.PI / 2;
cursorInner.position.y = 0.02;
boardGroup.add(cursorInner);

// 預覽棋珠：半透明，浮在當前柱頂上方
// 用 MeshStandardMaterial + 微 emissive 讓預覽球反射環境光、陰影面也不死黑
const previewBead = new THREE.Mesh(
  new THREE.SphereGeometry(BEAD_R, 24, 18),
  new THREE.MeshStandardMaterial({
    color: 0xc84238,
    emissive: 0xc84238,
    emissiveIntensity: 0.15,
    roughness: 0.6,
    metalness: 0.1,
    transparent: true,
    opacity: 0,
  })
);
boardGroup.add(previewBead);

/* === 桿位範圍可視化:地磚 + 常駐格線 + 選中光柱 === */
const TILE_SIZE = SPACING * 0.94;
const tiles = [];
const tileGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
for (let x = 0; x < SIZE; x++) {
  for (let z = 0; z < SIZE; z++) {
    const tile = new THREE.Mesh(
      tileGeo,
      new THREE.MeshBasicMaterial({
        color: 0xc84238,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    tile.rotation.x = -Math.PI / 2;
    tile.position.set((x - (SIZE - 1) / 2) * SPACING, 0.015, (z - (SIZE - 1) / 2) * SPACING);
    boardGroup.add(tile);
    tiles.push({ mesh: tile, x, z, flashStart: 0 });
  }
}

const cellGridPts = [];
const cellGridHalf = (SIZE / 2) * SPACING;
for (let i = 0; i <= SIZE; i++) {
  const v = -cellGridHalf + i * SPACING;
  cellGridPts.push(
    -cellGridHalf,
    0,
    v,
    cellGridHalf,
    0,
    v,
    v,
    0,
    -cellGridHalf,
    v,
    0,
    cellGridHalf
  );
}
const cellGridGeo = new THREE.BufferGeometry();
cellGridGeo.setAttribute('position', new THREE.Float32BufferAttribute(cellGridPts, 3));
const cellGrid = new THREE.LineSegments(
  cellGridGeo,
  new THREE.LineBasicMaterial({ color: 0x5a4632, transparent: true, opacity: 0.3 })
);
cellGrid.position.y = 0.012;
boardGroup.add(cellGrid);

const lightColumn = new THREE.Mesh(
  new THREE.CylinderGeometry(BEAD_R * 1.15, BEAD_R * 1.15, POLE_H, 24, 1, true),
  new THREE.MeshBasicMaterial({
    color: 0xc84238,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
);
lightColumn.position.y = POLE_H / 2;
boardGroup.add(lightColumn);

/* === 底座座標刻記:x 軸 甲乙丙丁、z 軸 一二三四,對邊各一組隨棋盤旋轉 === */
const X_LABELS = ['甲', '乙', '丙', '丁'];
const Z_LABELS = ['一', '二', '三', '四'];

function createGlyphTexture(glyph) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  // 淺米色:深木底座上才有足夠對比(墨色會沉進木色)
  ctx.fillStyle = '#f0e6d4';
  ctx.font = '86px "Songti TC", "Noto Serif TC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 底座半寬 2.7、格線半寬 2.4:刻在留白帶中線
const LABEL_DIST = (SIZE * SPACING + 0.6) / 2 - 0.16;
const labelGeo = new THREE.PlaneGeometry(0.3, 0.3);

function addCoordLabel(glyph, x, z, rotZ) {
  const mesh = new THREE.Mesh(
    labelGeo,
    new THREE.MeshBasicMaterial({
      map: createGlyphTexture(glyph),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  // Euler XYZ:z(面內轉正文字方向)先於 x(壓平到底座頂面)生效
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rotZ;
  mesh.position.set(x, 0.013, z);
  boardGroup.add(mesh);
}

for (let i = 0; i < SIZE; i++) {
  const p = (i - (SIZE - 1) / 2) * SPACING;
  addCoordLabel(X_LABELS[i], p, LABEL_DIST, 0);
  addCoordLabel(X_LABELS[i], p, -LABEL_DIST, Math.PI);
  addCoordLabel(Z_LABELS[i], LABEL_DIST, p, Math.PI / 2);
  addCoordLabel(Z_LABELS[i], -LABEL_DIST, p, -Math.PI / 2);
}

// 棋珠：MeshPhysicalMaterial + clearcoat 取得瓷釉/玉石邊緣高光
// 朱紅升一格亮度（#c84238 → #d04a3f）補 ACES tone curve 對紅色飽和的壓縮
// 藍青在 ACES 下幾乎不變，保持原色
const beadMat1 = new THREE.MeshPhysicalMaterial({
  color: 0xd04a3f, // 朱紅（已補 ACES）
  roughness: 0.5,
  metalness: 0.15,
  clearcoat: 0.4,
  clearcoatRoughness: 0.15,
});
const beadMat2 = new THREE.MeshPhysicalMaterial({
  color: 0x3a7ca5, // 藍青
  roughness: 0.5,
  metalness: 0.15,
  clearcoat: 0.4,
  clearcoatRoughness: 0.15,
});

const beads = [];

// 勝負視覺：連線本體 + 高亮中的棋珠 ref
let winLineMesh = null;
let winningBeads = [];

/* ============================================================
   視角：OrbitControls（拖拽旋轉、滾輪/雙指縮放、鍵盤微調）
   ============================================================ */

// 預設視角：方位角 45°、仰角 25°、距離 14（與原型一致）
const DEFAULT_AZIMUTH_DEG = 45;
const DEFAULT_POLAR_DEG = 90 - 25; // OrbitControls polar 從 +Y 軸算起
const DEFAULT_RADIUS = 14;

function setInitialCameraPosition() {
  const azimuth = THREE.MathUtils.degToRad(DEFAULT_AZIMUTH_DEG);
  const polar = THREE.MathUtils.degToRad(DEFAULT_POLAR_DEG);
  camera.position.setFromSphericalCoords(DEFAULT_RADIUS, polar, azimuth);
  camera.lookAt(0, 0, 0);
}
setInitialCameraPosition();

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false; // 不允許平移，避免拖出視野
controls.minDistance = 8;
controls.maxDistance = 24;
controls.minPolarAngle = THREE.MathUtils.degToRad(5); // 避免穿透天頂
controls.maxPolarAngle = THREE.MathUtils.degToRad(85); // 避免低於地板水平面
controls.zoomSpeed = 0.6;
controls.rotateSpeed = 0.7;
controls.saveState(); // 記錄初始狀態為 reset 目標

// 拖拽視角期間：滑鼠用於旋轉，不該寫入 cursor 狀態
let isDraggingView = false;
controls.addEventListener('start', () => {
  isDraggingView = true;
});
controls.addEventListener('end', () => {
  isDraggingView = false;
});

function resetView() {
  // reset() 不清殘餘阻尼慣性(sphericalDelta),會在回正後把相機再推偏;
  // 關閉 damping 跑一次 update 讓它「吃掉並歸零」殘餘量,再 reset 回正
  controls.enableDamping = false;
  controls.update();
  controls.reset();
  controls.enableDamping = true;
}

/* === 羅盤:偏離預設視角才浮現、點擊回正 === */
const compassEl = document.getElementById('compass');
const compassNeedle = document.getElementById('compass-needle');
compassEl.addEventListener('click', resetView);

const DEFAULT_AZIMUTH_RAD = THREE.MathUtils.degToRad(DEFAULT_AZIMUTH_DEG);
const DEFAULT_POLAR_RAD = THREE.MathUtils.degToRad(DEFAULT_POLAR_DEG);
let compassShown = false;
let lastNeedleDeg = 0;

function updateCompass() {
  const az = controls.getAzimuthalAngle();
  const pol = controls.getPolarAngle();
  const dist = camera.position.distanceTo(controls.target);
  const deviated =
    Math.abs(az - DEFAULT_AZIMUTH_RAD) > 0.02 ||
    Math.abs(pol - DEFAULT_POLAR_RAD) > 0.02 ||
    Math.abs(dist - DEFAULT_RADIUS) > 0.2;
  if (deviated !== compassShown) {
    compassShown = deviated;
    compassEl.classList.toggle('show', deviated);
  }
  const needleDeg = THREE.MathUtils.radToDeg(DEFAULT_AZIMUTH_RAD - az);
  if (Math.abs(needleDeg - lastNeedleDeg) > 0.5) {
    lastNeedleDeg = needleDeg;
    compassNeedle.style.transform = `rotate(${needleDeg}deg)`;
  }
}

// 鍵盤旋轉：[ 逆時針、] 順時針，每按一次 azimuth ±15°
const KEY_ROTATE_STEP_DEG = 15;
function rotateAzimuthByKey(deg) {
  const offset = camera.position.clone().sub(controls.target);
  const spherical = new THREE.Spherical().setFromVector3(offset);
  spherical.theta += THREE.MathUtils.degToRad(deg);
  offset.setFromSpherical(spherical);
  camera.position.copy(controls.target).add(offset);
  camera.lookAt(controls.target);
  controls.update();
}

/* ============================================================
   點擊與滑鼠 hover：寫入共用的 selected 狀態
   ============================================================ */
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// 拖視角 vs 點擊落子辨識：pointerdown 後若移動超過閾值，視為 drag，後續 click 抑制
const DRAG_PIXEL_THRESHOLD = 5;
let pointerDownXY = null;
let wasDragGesture = false;

function updatePointer(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

function getPickedPole() {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(
    poles.map((p) => p.hitbox),
    false
  );
  if (hits.length === 0) return null;
  const { x, z } = hits[0].object.userData;
  return poles.find((p) => p.x === x && p.z === z);
}

function onPointerDown(event) {
  pointerDownXY = { x: event.clientX, y: event.clientY };
  wasDragGesture = false;
}

function onPointerMove(event) {
  // 拖視角辨識：超過閾值即視為 drag，避免結束時 click 誤觸落子
  if (pointerDownXY) {
    const dx = event.clientX - pointerDownXY.x;
    const dy = event.clientY - pointerDownXY.y;
    if (Math.hypot(dx, dy) > DRAG_PIXEL_THRESHOLD) wasDragGesture = true;
  }
  if (gameOver) return;
  if (isDraggingView) {
    renderer.domElement.style.cursor = 'grabbing';
    setHoverTile(null);
    return;
  }
  updatePointer(event);
  const pole = getPickedPole();
  renderer.domElement.style.cursor =
    pole && columnHeight(board, pole.x, pole.z) < SIZE ? 'pointer' : 'grab';
  setHoverTile(pole && columnHeight(board, pole.x, pole.z) < SIZE ? pole : null);
}

function onPointerUp() {
  pointerDownXY = null;
}

function onPointerLeave() {
  renderer.domElement.style.cursor = '';
  setHoverTile(null);
}

function onClick(event) {
  if (gameOver) return;
  // 剛結束一次拖視角 → 抑制這次 click 避免誤觸落子
  if (wasDragGesture) {
    wasDragGesture = false;
    return;
  }
  updatePointer(event);
  const pole = getPickedPole();
  if (!pole) {
    dispatchSelection({ type: 'cancel' });
    return;
  }
  dispatchSelection({ type: 'point', x: pole.x, z: pole.z });
}

renderer.domElement.addEventListener('pointerdown', onPointerDown);
renderer.domElement.addEventListener('pointermove', onPointerMove);
renderer.domElement.addEventListener('pointerup', onPointerUp);
renderer.domElement.addEventListener('pointerleave', onPointerLeave);
renderer.domElement.addEventListener('click', onClick);

/* ============================================================
   落子
   ============================================================ */
function tryDrop(x, z) {
  if (gameOver) return;
  const y = columnHeight(board, x, z);
  if (y >= SIZE) return;

  board[x][z][y] = currentPlayer;
  moveHistory.push({ x, z, y, player: currentPlayer });

  const mat = currentPlayer === 1 ? beadMat1 : beadMat2;
  const bead = new THREE.Mesh(new THREE.SphereGeometry(BEAD_R, 32, 24), mat.clone());
  bead.castShadow = true;
  bead.receiveShadow = true;

  const px = (x - (SIZE - 1) / 2) * SPACING;
  const pz = (z - (SIZE - 1) / 2) * SPACING;

  // 棋珠也加進 boardGroup，保持與整體一致的座標系
  const localTargetY = y * BEAD_STACK_GAP + BEAD_R + 0.05;
  bead.position.set(px, POLE_H + 0.5, pz);
  boardGroup.add(bead);

  beads.push({
    mesh: bead,
    x,
    y,
    z,
    player: currentPlayer,
    targetY: localTargetY,
    velocity: 0,
    landed: false,
    settling: false, // bounce 衰減後進入 0.3s 阻尼微震
    settleStart: 0,
  });

  const winLine = checkWin(board, currentPlayer);
  if (winLine) {
    gameOver = true;
    session.setPhase('over');
    const winningPlayer = currentPlayer;
    setTimeout(() => highlightWinLine(winLine, winningPlayer), 600);
    // 連線完整出現 + 棋珠飄浮先單獨展示 0.5 秒，再讓題詞置中入場
    setTimeout(() => showWinner(winningPlayer), 1600);
    scores[currentPlayer]++;
    updateScoreboard();
  } else if (isBoardFull(board)) {
    gameOver = true;
    session.setPhase('over');
    setTimeout(() => showWinner(0), 600);
  } else {
    currentPlayer = currentPlayer === 1 ? 2 : 1;
    updateTurnUI();
  }
  dispatchSelection({ type: 'turnEnd' });
  maybeScheduleAiMove();
}

/** 把棋盤座標 [x, y, z] 轉為棋珠中心的 boardGroup 局部座標。 */
function beadLocalCenter([x, y, z]) {
  return new THREE.Vector3(
    (x - (SIZE - 1) / 2) * SPACING,
    y * BEAD_STACK_GAP + BEAD_R + 0.05,
    (z - (SIZE - 1) / 2) * SPACING
  );
}

/**
 * 「金線穿珠」— 沿勝方四顆棋珠中心建立有粗細的光柱（TubeGeometry）。
 * 用 CatmullRomCurve3 做平滑路徑（即使是直線也讓 cap 處圓滑），
 * MeshStandardMaterial + emissive 讓光柱有真實的光照與陰影互動。
 */
function buildWinLineMesh(line, color) {
  const points = line.map(beadLocalCenter);
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0);
  const TUBE_RADIUS = 0.07; // 比 POLE_R (0.06) 略粗，視覺上明顯
  const geometry = new THREE.TubeGeometry(curve, 64, TUBE_RADIUS, 12, false);
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.1, // ACES 啟動後 emissive 視覺強度被壓，補上修
    roughness: 0.25,
    metalness: 0.4,
    transparent: true,
    opacity: 0, // 從 0 漸入，由 animate loop 推進
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  // 自製 progress 屬性給逐段顯現用（0–1，用 clipping plane 模擬「延伸」）
  mesh.userData = {
    appearStartedAt: 0,
    appearDuration: 280, // 從 0 → 1 的時間（ms）
    fullyVisible: false,
  };
  return mesh;
}

function highlightWinLine(line, player) {
  const baseColor = player === 1 ? 0xc84238 : 0x3a7ca5;
  // 1. 找出勝方四顆棋珠並逐一發光放大（依序動畫，引導視線）
  winningBeads = beads.filter((b) => line.some(([x, y, z]) => b.x === x && b.y === y && b.z === z));
  winningBeads.forEach((b, i) => {
    setTimeout(() => {
      b.mesh.material.emissive = new THREE.Color(baseColor);
      b.mesh.material.emissiveIntensity = 0.6;
      b.mesh.scale.setScalar(1.18);
      // 記錄飄浮基準 y，給 animate loop 做 sine 微飄
      b.floatBase = b.targetY;
      b.isWinning = true;
    }, i * 120);
  });
  // 2. 四顆都亮起後，加上「金線穿珠」光柱
  setTimeout(() => {
    winLineMesh = buildWinLineMesh(line, baseColor);
    winLineMesh.userData.appearStartedAt = performance.now();
    boardGroup.add(winLineMesh);
    // 同步觸發 vignette
    document.getElementById('vignette').classList.add('show');
  }, winningBeads.length * 120);
}

/** 清除勝負視覺（連線 + 棋珠發光 + vignette）。新局或悔棋時呼叫。 */
function clearWinHighlight() {
  if (winLineMesh) {
    boardGroup.remove(winLineMesh);
    winLineMesh.geometry.dispose();
    winLineMesh.material.dispose();
    winLineMesh = null;
  }
  winningBeads.forEach((b) => {
    if (!b.mesh.material) return;
    b.mesh.material.emissive = new THREE.Color(0x000000);
    b.mesh.material.emissiveIntensity = 0;
    b.mesh.scale.setScalar(1);
    b.isWinning = false;
    if (b.floatBase !== undefined) {
      b.mesh.position.y = b.floatBase;
    }
  });
  winningBeads = [];
  document.getElementById('vignette').classList.remove('show');
}

/** 把 Date 格式化成「2026.05.04」風格題詞日期。 */
function formatColophonDate(d = new Date()) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

function showWinner(player) {
  const card = document.getElementById('winner-card');
  const eyebrow = document.getElementById('winner-eyebrow');
  const title = document.getElementById('winner-title');
  const sub = document.getElementById('winner-sub');
  const meta = document.getElementById('winner-meta');
  const viewBtn = document.getElementById('winner-view');
  card.classList.remove('p1', 'p2', 'draw');
  const date = formatColophonDate();
  if (player === 1) {
    card.classList.add('p1');
    eyebrow.textContent = '勝 · VICTORY';
    title.textContent = '朱方勝';
    sub.textContent = `第 ${moveHistory.length} 手 連成一線`;
    meta.textContent = `${date} · 對局 ${scores[1] + scores[2]}`;
    viewBtn.hidden = false;
  } else if (player === 2) {
    card.classList.add('p2');
    eyebrow.textContent = '勝 · VICTORY';
    title.textContent = '青方勝';
    sub.textContent = `第 ${moveHistory.length} 手 連成一線`;
    meta.textContent = `${date} · 對局 ${scores[1] + scores[2]}`;
    viewBtn.hidden = false;
  } else {
    card.classList.add('draw');
    eyebrow.textContent = '和 · DRAW';
    title.textContent = '和局';
    sub.textContent = '六十四子俱滿 無人連成';
    meta.textContent = `${date} · 對局 ${scores[1] + scores[2] + 1}`;
    viewBtn.hidden = true; // 和局沒連線，無棋盤可檢視
  }
  card.hidden = false;
}

function hideWinnerCard() {
  document.getElementById('winner-card').hidden = true;
}

/* ============================================================
   悔棋 / 新局
   ============================================================ */
function undoMove() {
  if (session.getState().mode === 'ai') {
    // NPC 模式:一次退兩手(NPC + 玩家),悔完永遠輪到玩家;思考中不可悔
    if (session.getState().phase === 'aiThinking') return;
    if (moveHistory.length < 2) return;
    popOneMove();
    popOneMove();
  } else {
    popOneMove();
  }
}

function popOneMove() {
  if (moveHistory.length === 0) return;
  if (gameOver) {
    // 從勝負狀態悔棋：扣回剛加的分、清掉勝負視覺與卡片
    const lastWin = checkWin(board, moveHistory[moveHistory.length - 1].player);
    if (lastWin) {
      scores[moveHistory[moveHistory.length - 1].player]--;
      updateScoreboard();
    }
    hideWinnerCard();
    clearWinHighlight();
    session.setPhase('humanTurn');
  }
  gameOver = false;

  const last = moveHistory.pop();
  board[last.x][last.z][last.y] = 0;

  const idx = beads.findIndex((b) => b.x === last.x && b.y === last.y && b.z === last.z);
  if (idx >= 0) {
    const b = beads[idx];
    boardGroup.remove(b.mesh);
    b.mesh.geometry.dispose();
    b.mesh.material.dispose();
    beads.splice(idx, 1);
  }

  currentPlayer = last.player;
  updateTurnUI();
  updateSelectionVisuals();
}

function newGame(keepScore = true) {
  cancelPendingAiMove();
  clearWinHighlight();
  beads.forEach((b) => {
    boardGroup.remove(b.mesh);
    b.mesh.geometry.dispose();
    b.mesh.material.dispose();
  });
  beads.length = 0;

  board = newBoard();
  currentPlayer = 1;
  moveHistory = [];
  gameOver = false;
  if (!keepScore) scores = { 1: 0, 2: 0 };

  hideWinnerCard();
  hideRules();
  session.setPhase('humanTurn');
  dispatchSelection({ type: 'turnEnd' });
  updateTurnUI();
  updateScoreboard();
  maybeScheduleAiMove(); // 玩家執青後手時,新局由 NPC 開局
}

/* ============================================================
   UI
   ============================================================ */
function updateTurnUI() {
  const { mode, phase } = session.getState();
  const thinking = phase === 'aiThinking';
  const dot = document.getElementById('turn-dot');
  dot.classList.toggle('p1', currentPlayer === 1);
  dot.classList.toggle('p2', currentPlayer === 2);
  document.getElementById('turn-label').textContent = thinking
    ? 'NPC 思考中…'
    : currentPlayer === 1
      ? '朱方落子'
      : '青方落子';
  document.getElementById('turn-num').textContent = `第 ${moveHistory.length + 1} 手`;
  document.querySelector('.score-cell.p1').classList.toggle('active', currentPlayer === 1);
  document.querySelector('.score-cell.p2').classList.toggle('active', currentPlayer === 2);
  document.getElementById('btn-undo').disabled =
    thinking || (mode === 'ai' && moveHistory.length < 2);
}
function updateScoreboard() {
  document.getElementById('score-p1').textContent = scores[1];
  document.getElementById('score-p2').textContent = scores[2];
}

/* === 通用確認卡：對局中的破壞性操作先確認 === */
const confirmOverlay = document.getElementById('confirm-overlay');
let confirmOnOk = null;

function showConfirm({ title, body, okLabel, onOk }) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-body').textContent = body;
  document.getElementById('confirm-ok').textContent = okLabel;
  confirmOnOk = onOk;
  confirmOverlay.hidden = false;
}
function hideConfirm() {
  confirmOverlay.hidden = true;
  confirmOnOk = null;
}
function isConfirmOpen() {
  return !confirmOverlay.hidden;
}
document.getElementById('confirm-ok').addEventListener('click', () => {
  const fn = confirmOnOk;
  hideConfirm();
  fn?.();
});
document.getElementById('confirm-cancel').addEventListener('click', hideConfirm);
document.getElementById('confirm-backdrop').addEventListener('click', hideConfirm);

function requestNewGame() {
  if (!gameOver && moveHistory.length >= 2) {
    showConfirm({
      title: '重新開局？',
      body: '目前對局尚未結束，重新開局將清空棋盤。',
      okLabel: '重新開局',
      onOk: () => newGame(true),
    });
  } else {
    newGame(true);
  }
}

/* === 對戰設定選單 === */
const modeOverlay = document.getElementById('mode-overlay');
let modePending = null; // UI 局部狀態:選單開啟期間的暫定選擇

function renderModeSegs() {
  modeOverlay
    .querySelectorAll('[data-mode]')
    .forEach((b) => b.classList.toggle('active', b.dataset.mode === modePending.mode));
  modeOverlay
    .querySelectorAll('[data-difficulty]')
    .forEach((b) => b.classList.toggle('active', b.dataset.difficulty === modePending.difficulty));
  modeOverlay
    .querySelectorAll('[data-side]')
    .forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.side) === modePending.humanPlayer)
    );
  const showAiOptions = modePending.mode === 'ai';
  document.getElementById('mode-difficulty').hidden = !showAiOptions;
  document.getElementById('mode-side').hidden = !showAiOptions;
}

function showModeOverlay() {
  const { mode, difficulty, humanPlayer } = session.getState();
  modePending = { mode, difficulty, humanPlayer };
  renderModeSegs();
  modeOverlay.hidden = false;
}
function hideModeOverlay() {
  modeOverlay.hidden = true;
  modePending = null;
}
function isModeOpen() {
  return !modeOverlay.hidden;
}

modeOverlay.addEventListener('click', (e) => {
  const seg = e.target.closest('.btn.seg');
  if (!seg || !modePending) return;
  if (seg.dataset.mode) modePending.mode = seg.dataset.mode;
  if (seg.dataset.difficulty) modePending.difficulty = seg.dataset.difficulty;
  if (seg.dataset.side) modePending.humanPlayer = Number(seg.dataset.side);
  renderModeSegs();
});

function commitModeChange() {
  const pending = modePending;
  hideModeOverlay();
  session.setMode(pending.mode);
  session.setDifficulty(pending.difficulty);
  session.setHumanPlayer(pending.humanPlayer);
  newGame(true);
}

document.getElementById('btn-mode').addEventListener('click', showModeOverlay);
document.getElementById('mode-close').addEventListener('click', hideModeOverlay);
document.getElementById('mode-backdrop').addEventListener('click', hideModeOverlay);
document.getElementById('mode-apply').addEventListener('click', () => {
  if (!gameOver && moveHistory.length >= 2) {
    showConfirm({
      title: '切換對戰設定？',
      body: '將結束目前對局並以新設定重新開始。',
      okLabel: '開新局',
      onOk: commitModeChange,
    });
  } else {
    commitModeChange();
  }
});

function renderHeaderMeta() {
  const { mode, difficulty } = session.getState();
  const label = { easy: '簡單', medium: '中等', hard: '困難' }[difficulty];
  document.getElementById('header-meta').textContent =
    mode === 'ai' ? `4 × 4 × 4 · VS NPC · ${label}` : '4 × 4 × 4 · LOCAL HOTSEAT';
}
session.subscribe(renderHeaderMeta);
renderHeaderMeta();

document.getElementById('btn-new').addEventListener('click', requestNewGame);
document.getElementById('btn-undo').addEventListener('click', undoMove);
document.getElementById('winner-replay').addEventListener('click', () => newGame(true));
document.getElementById('winner-close').addEventListener('click', hideWinnerCard);
document.getElementById('winner-view').addEventListener('click', hideWinnerCard);
/* === 規則說明 overlay === */
const RULES_SEEN_KEY = 'score-four:rules-seen';
const rulesOverlay = document.getElementById('rules-overlay');

function showRules() {
  rulesOverlay.hidden = false;
}
function hideRules() {
  // 只有真的從 visible → hidden 才標記已讀
  // 避免 init 時 newGame() 順手呼叫 hideRules 也被當成「使用者關閉」
  if (rulesOverlay.hidden) return;
  rulesOverlay.hidden = true;
  try {
    localStorage.setItem(RULES_SEEN_KEY, '1');
  } catch {
    // localStorage 失敗（例如 Safari 私密模式）：忽略，下次仍會自動跳
  }
}
function isRulesOpen() {
  return !rulesOverlay.hidden;
}

document.getElementById('btn-rules').addEventListener('click', showRules);
document.getElementById('rules-close').addEventListener('click', hideRules);
document.getElementById('rules-backdrop').addEventListener('click', hideRules);

function maybeAutoShowRules() {
  // 首次造訪：自動彈出一次（在 newGame init 之後呼叫，避免被 newGame 內的 hideRules 蓋掉）
  try {
    if (!localStorage.getItem(RULES_SEEN_KEY)) showRules();
  } catch {
    // localStorage 失敗（Safari 私密模式等）：每次造訪都自動跳，不阻擋
    showRules();
  }
}

/* ============================================================
   鍵盤選取
   ============================================================ */
function setCursorVisible(visible) {
  const op = visible ? 1 : 0;
  cursorOuter.material.opacity = op * 0.7;
  cursorInner.material.opacity = op;
  previewBead.material.opacity = op * 0.45;
}

let hoverPole = { x: -1, z: -1 }; // UI 局部狀態：滑鼠掠過的桿位（非選中）

function setHoverTile(pole) {
  const nx = pole ? pole.x : -1;
  const nz = pole ? pole.z : -1;
  if (hoverPole.x === nx && hoverPole.z === nz) return;
  hoverPole = { x: nx, z: nz };
  updateSelectionVisuals();
}

function updateSelectionVisuals() {
  const playerColor = currentPlayer === 1 ? 0xc84238 : 0x3a7ca5;
  for (const t of tiles) {
    if (t.flashStart) continue; // 紅閃衰減由 animate loop 接管
    const isSelected = selected && selected.x === t.x && selected.z === t.z;
    const isHover = hoverPole.x === t.x && hoverPole.z === t.z;
    if (isSelected) {
      t.mesh.material.color.setHex(playerColor);
      t.mesh.material.opacity = 0.28;
    } else if (isHover && !gameOver) {
      t.mesh.material.color.setHex(0x8a7c6a);
      t.mesh.material.opacity = 0.1;
    } else {
      t.mesh.material.opacity = 0;
    }
  }
  if (!selected) {
    setCursorVisible(false);
    lightColumn.material.opacity = 0;
    return;
  }
  const px = (selected.x - (SIZE - 1) / 2) * SPACING;
  const pz = (selected.z - (SIZE - 1) / 2) * SPACING;
  cursorOuter.position.x = px;
  cursorOuter.position.z = pz;
  cursorInner.position.x = px;
  cursorInner.position.z = pz;
  lightColumn.position.x = px;
  lightColumn.position.z = pz;
  lightColumn.material.color.setHex(playerColor);
  lightColumn.material.opacity = 0.1;

  // 預覽棋珠位置：當前柱子下一個會落到的位置
  const nextY = columnHeight(board, selected.x, selected.z);
  if (nextY >= SIZE) {
    // 滿了：藏起預覽棋珠，內環變灰
    previewBead.material.opacity = 0;
    cursorInner.material.color.setHex(0x8a7c6a);
  } else {
    previewBead.position.set(px, nextY * BEAD_STACK_GAP + BEAD_R + 0.05, pz);
    previewBead.material.color.setHex(playerColor);
    previewBead.material.emissive.setHex(playerColor);
    previewBead.material.opacity = 0.45;
    cursorInner.material.color.setHex(playerColor);
  }
  setCursorVisible(true);
  // 重新打開（避免被 setCursorVisible 全部設成 1）
  if (nextY >= SIZE) previewBead.material.opacity = 0;
}

function flashInvalid(x, z) {
  const t = tiles.find((tile) => tile.x === x && tile.z === z);
  if (!t) return;
  t.flashStart = performance.now();
  t.mesh.material.color.setHex(0xb05548);
  t.mesh.material.opacity = 0.5;
}

function inputLocked() {
  return session.getState().phase === 'aiThinking';
}

function dispatchSelection(event) {
  const r = reduceSelection(selected, event, { board, locked: gameOver || inputLocked() });
  selected = r.selected;
  switch (r.effect) {
    case 'select':
    case 'clear':
      updateSelectionVisuals();
      break;
    case 'drop':
      tryDrop(selected.x, selected.z);
      break;
    case 'reject-full':
      flashInvalid(event.x ?? selected?.x, event.z ?? selected?.z);
      break;
  }
}

function dispatchKeyMove(screenDx, screenDz) {
  const { dx, dz } = screenDirToBoardDir(camera, screenDx, screenDz);
  dispatchSelection({ type: 'move', dx, dz });
}

document.addEventListener('keydown', (e) => {
  // 方向鍵：螢幕座標的 (dx, dz)，dz=+1 為「往畫面深處」（上）
  switch (e.key) {
    case 'ArrowUp':
      e.preventDefault();
      dispatchKeyMove(0, 1);
      break;
    case 'ArrowDown':
      e.preventDefault();
      dispatchKeyMove(0, -1);
      break;
    case 'ArrowLeft':
      e.preventDefault();
      dispatchKeyMove(-1, 0);
      break;
    case 'ArrowRight':
      e.preventDefault();
      dispatchKeyMove(1, 0);
      break;
    case 'Enter':
    case ' ':
      e.preventDefault();
      dispatchSelection({ type: 'confirm' });
      break;
    case 'Escape':
      // 優先序：確認卡 > 對戰選單 > 規則 overlay > 勝負卡片 > 取消選取
      if (isConfirmOpen()) {
        hideConfirm();
      } else if (isModeOpen()) {
        hideModeOverlay();
      } else if (isRulesOpen()) {
        hideRules();
      } else if (gameOver && !document.getElementById('winner-card').hidden) {
        hideWinnerCard();
      } else {
        dispatchSelection({ type: 'cancel' });
      }
      break;
    case 'z':
    case 'Z':
      undoMove();
      break;
    case 'r':
    case 'R':
      resetView();
      break;
    case 'n':
    case 'N':
      requestNewGame();
      break;
    case '[':
      rotateAzimuthByKey(-KEY_ROTATE_STEP_DEG);
      break;
    case ']':
      rotateAzimuthByKey(KEY_ROTATE_STEP_DEG);
      break;
  }
});

/* ============================================================
   渲染
   ============================================================ */
function animate() {
  requestAnimationFrame(animate);

  for (const b of beads) {
    if (b.landed) continue;
    if (!b.settling) {
      // 物理階段：自由落體 + bounce 衰減
      b.velocity += 0.025;
      b.mesh.position.y -= b.velocity;
      if (b.mesh.position.y <= b.targetY) {
        b.mesh.position.y = b.targetY;
        if (b.velocity > 0.15) {
          b.velocity = -b.velocity * 0.35;
        } else {
          // 衰減完成 → 進入 settling 階段（0.3s 阻尼微震取代直接 landed）
          b.settling = true;
          b.settleStart = performance.now();
          b.velocity = 0;
        }
      }
    } else {
      // Settling 階段：sin 震動 + ease-out cubic 衰減（沉穩落地儀式）
      const t = (performance.now() - b.settleStart) / 300;
      if (t >= 1) {
        b.mesh.position.y = b.targetY;
        b.settling = false;
        b.landed = true;
      } else {
        const decay = Math.pow(1 - t, 3);
        b.mesh.position.y = b.targetY + Math.sin(t * Math.PI * 6) * 0.015 * decay;
      }
    }
  }

  // 勝負連線：280ms 漸入（從 0 → 0.95），完成後微脈動
  if (winLineMesh) {
    const now = performance.now();
    const progress = Math.min(
      1,
      (now - winLineMesh.userData.appearStartedAt) / winLineMesh.userData.appearDuration
    );
    if (progress < 1) {
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      winLineMesh.material.opacity = eased * 0.95;
      winLineMesh.material.emissiveIntensity = 0.5 + eased * 0.6; // 補 ACES 壓縮
    } else {
      winLineMesh.userData.fullyVisible = true;
      const t = now * 0.0015;
      winLineMesh.material.opacity = 0.85 + Math.sin(t) * 0.1;
      winLineMesh.material.emissiveIntensity = 1.1 + Math.sin(t * 1.3) * 0.2; // 補 ACES 壓縮
    }
  }

  // 勝方棋珠微飄浮（sine wave ±0.04y）
  for (const b of winningBeads) {
    if (!b.isWinning || b.floatBase === undefined) continue;
    if (b.settling) continue; // settling 中的珠不應被浮動覆蓋（雙保險）
    const t = performance.now() * 0.0018;
    b.mesh.position.y = b.floatBase + Math.sin(t + (b.x + b.z) * 0.5) * 0.04;
  }

  // 滿柱誤點紅閃：300ms 線性衰減後交還 idle 狀態
  for (const t of tiles) {
    if (!t.flashStart) continue;
    const ft = (performance.now() - t.flashStart) / 300;
    if (ft >= 1) {
      t.flashStart = 0;
      updateSelectionVisuals();
    } else {
      t.mesh.material.opacity = 0.5 * (1 - ft);
    }
  }

  controls.update(); // damping 需要每幀 update
  updateCompass();
  renderer.render(scene, camera);
}

function onResize() {
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, true);
}
window.addEventListener('resize', onResize);
// 用 ResizeObserver 監聽 canvas 容器本身的尺寸變化（grid 佈局下更可靠）
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => onResize());
  ro.observe(wrap);
}

scores = { 1: 0, 2: 0 };
newGame(false);
// 延後初始化以等 grid 佈局穩定
requestAnimationFrame(() => {
  onResize();
  animate();
});

/* ============================================================
   Splash 啟動畫面控制
   ============================================================ */
const SPLASH_KEY = 'score-four:visited';
const SPLASH_HOLD_MS = 2000; // 文字停留時長
const SPLASH_FADE_MS = 500; // fade-out 時長（與 CSS transition 對齊）

const splashEl = document.getElementById('splash');
const splashSkipBtn = document.getElementById('splash-skip');

function dismissSplash(immediate = false) {
  try {
    localStorage.setItem(SPLASH_KEY, '1');
  } catch {
    // 私密模式 / localStorage 禁用：忽略，下次仍會播放（不阻擋）
  }
  wrap.classList.add('is-ready');
  if (immediate) {
    splashEl.remove();
  } else {
    splashEl.classList.add('is-leaving');
    setTimeout(() => splashEl.remove(), SPLASH_FADE_MS);
  }
  controls.enabled = true;
  maybeAutoShowRules();
}

function initSplash() {
  let visited = false;
  try {
    visited = !!localStorage.getItem(SPLASH_KEY);
  } catch {
    // 容錯：視為首訪、不寫 localStorage
  }
  if (visited) {
    dismissSplash(true);
    return;
  }
  // 首訪：splash 期間鎖定 OrbitControls，避免拖拽干擾啟動序列
  controls.enabled = false;
  splashSkipBtn.addEventListener('click', () => dismissSplash(false));
  setTimeout(() => dismissSplash(false), SPLASH_HOLD_MS);
}

initSplash();
