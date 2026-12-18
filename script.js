let THREE;
try {
  THREE = await import("three");
} catch (error) {
  const loading = document.getElementById("loadingScreen");
  const errorScreen = document.getElementById("errorScreen");
  const errorText = document.getElementById("errorText");
  if (loading) loading.classList.add("hidden");
  if (errorText) errorText.textContent = "Three.js could not load. Check your internet connection and reopen the game. The 3D engine is loaded from a CDN.";
  if (errorScreen) errorScreen.classList.remove("hidden");
  throw error;
}

const $ = (id) => document.getElementById(id);
const gameContainer = $("gameContainer");
const isTouch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: !isTouch, alpha: false, powerPreference: "high-performance", stencil: false, depth: true, precision: "highp" });
} catch (error) {
  $("loadingScreen").classList.add("hidden");
  $("errorText").textContent = "Your browser could not create a WebGL graphics context. Try Chrome or another browser with hardware acceleration enabled.";
  $("errorScreen").classList.remove("hidden");
  throw error;
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.55 : 2.0));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = true;
renderer.domElement.id = "gameCanvas";
gameContainer.insertBefore(renderer.domElement, gameContainer.firstChild);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080f14);
scene.fog = new THREE.FogExp2(0x101b20, 0.0085);
const lightingPalette = {
  nightSky: new THREE.Color(0x070d16),
  daySky: new THREE.Color(0x9aafb1),
  nightFog: new THREE.Color(0x101a23),
  dayFog: new THREE.Color(0x9eafaa)
};
let dayCycleTime = 150;

const camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.08, 520);
camera.rotation.order = "YXZ";
scene.add(camera);

// Optional cinematic post-processing. If the browser cannot load the addon modules,
// the game continues with the standard high-quality renderer.
let composer = null;
let bloomPass = null;
try {
  const [composerModule, renderModule, bloomModule, outputModule] = await Promise.all([
    import("three/addons/postprocessing/EffectComposer.js"),
    import("three/addons/postprocessing/RenderPass.js"),
    import("three/addons/postprocessing/UnrealBloomPass.js"),
    import("three/addons/postprocessing/OutputPass.js")
  ]);
  composer = new composerModule.EffectComposer(renderer);
  composer.addPass(new renderModule.RenderPass(scene, camera));
  bloomPass = new bloomModule.UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.38,
    0.58,
    0.78
  );
  composer.addPass(bloomPass);
  composer.addPass(new outputModule.OutputPass());
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
} catch (postError) {
  console.warn("Post-processing unavailable; using standard renderer.", postError);
}

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const centerAim = new THREE.Vector2(0, 0);
const colliders = [];
const buildings = [];
const zombies = [];
const pickups = [];
const particles = [];
const keys = Object.create(null);
const joystick = { x: 0, y: 0 };

const player = {
  height: 1.72,
  feetY: 0,
  velocityY: 0,
  grounded: true,
  health: 100,
  stamina: 100,
  hunger: 100,
  thirst: 100,
  speed: 5.0,
  sprintSpeed: 8.1,
  radius: 0.38,
  velocityX: 0,
  velocityZ: 0,
  cameraBob: 0,
  bobPhase: 0,
  attackCooldown: 0
};

const survivalInventory = {
  food: 2, water: 2, wood: 2, scrap: 1, cloth: 1,
  medicine: 0, gunpowder: 0, electronics: 0, bandage: 0, medkit: 1
};
const backpackCapacities = [12, 22, 34];
const backpackNames = ["STARTER PACK", "FIELD BACKPACK", "EXPEDITION PACK"];
let backpackLevel = 0;
const weaponEquipment = { optic: false, grip: false, flashlight: false };
const weaponAttachmentOwned = { optic: false, grip: false, flashlight: false };
let inspectTimer = 0;
let needsHudTimer = 0;
let needWarningStage = 0;
let weatherMode = "clear";
let weatherTimer = 42;
let randomEventTimer = 68;
let lightningTimer = 0;

const weapons = {
  pistol:   { name: "PISTOL", mode: "SEMI", ammo: 12, reserve: 60, magazine: 12, damage: 38, delay: 0.27, reload: 1.35, sound: "pistolSound", recoil: 0.09, pellets: 1, spread: 0 },
  bat:      { name: "BASEBALL BAT", mode: "MELEE", ammo: Infinity, reserve: 0, magazine: Infinity, damage: 58, delay: 0.55, reload: 0 },
  shotgun:  { name: "SHOTGUN", mode: "SPREAD", ammo: 6, reserve: 30, magazine: 6, damage: 52, delay: 0.82, reload: 1.8, sound: "shotgunSound", recoil: 0.19, pellets: 5, spread: 0.18 },
  revolver: { name: "HEAVY REVOLVER", mode: "SEMI", ammo: 6, reserve: 24, magazine: 6, damage: 76, delay: 0.48, reload: 1.65, sound: "pistolSound", recoil: 0.16, pellets: 1, spread: 0 },
  rifle:    { name: "ASSAULT RIFLE", mode: "AUTO", ammo: 30, reserve: 90, magazine: 30, damage: 31, delay: 0.105, reload: 1.65, sound: "rifleSound", recoil: 0.105, pellets: 1, spread: 0.012 },
  smg:      { name: "COMPACT SMG", mode: "AUTO", ammo: 36, reserve: 108, magazine: 36, damage: 19, delay: 0.075, reload: 1.45, sound: "rifleSound", recoil: 0.075, pellets: 1, spread: 0.025 },
  sniper:   { name: "SCOUT SNIPER", mode: "PRECISION", ammo: 5, reserve: 20, magazine: 5, damage: 132, delay: 1.08, reload: 2.0, sound: "sniperSound", recoil: 0.28, pellets: 1, spread: 0 }
};

const startingWeapons = ["pistol", "bat", "shotgun"];
const ownedWeapons = new Set(startingWeapons);
let money = 180;
let waveClearAwarded = false;

const difficultySettings = {
  Easy: { zombieHealth: 75, zombieSpeed: 0.88, damageMin: 4, damageMax: 7, waveBase: 4, waveGrowth: 1, exploreMax: 5, exploreDelay: 22, ambient: 0.88, moon: 1.12, fog: 0.0075 },
  Hard: { zombieHealth: 100, zombieSpeed: 1.08, damageMin: 7, damageMax: 11, waveBase: 6, waveGrowth: 2, exploreMax: 7, exploreDelay: 17, ambient: 0.72, moon: 1.05, fog: 0.0085 },
  Nightmare: { zombieHealth: 125, zombieSpeed: 1.22, damageMin: 10, damageMax: 14, waveBase: 7, waveGrowth: 2, exploreMax: 9, exploreDelay: 14, ambient: 0.43, moon: 0.67, fog: 0.011 },
  Hell: { zombieHealth: 155, zombieSpeed: 1.38, damageMin: 14, damageMax: 19, waveBase: 9, waveGrowth: 3, exploreMax: 11, exploreDelay: 11, ambient: 0.30, moon: 0.48, fog: 0.013 }
};

function currentDifficulty() {
  return difficultySettings[selectedDifficulty] || difficultySettings.Easy;
}

function applyDifficulty() {
  const settings = currentDifficulty();
  if (scene.userData.hemiLight) scene.userData.hemiLight.intensity = settings.ambient;
  if (scene.userData.moonLight) scene.userData.moonLight.intensity = settings.moon;
  scene.fog.density = settings.fog;
}

let state = "menu";
let currentWeapon = "pistol";
let selectedMode = "survive";
let currentMode = "survive";
let selectedDifficulty = "Easy";
let explorationSpawnTimer = 18;
let batSwingDuration = 0.46;
let yaw = 0;
let pitch = 0;
let isSprinting = false;
let isFiring = false;
let isReloading = false;
let reloadRemaining = 0;
let reloadWeaponName = null;
let lastShot = -10;
let recoil = 0;
let cameraRecoil = 0;
let muzzleTimer = 0;
let batSwingTimer = 0;
let flashlightOn = true;
let wave = 0;
let kills = 0;
let waveCountdown = 0;
let zombieSoundTimer = 0;
let stepSoundTimer = 0;
let messageTimer = 0;
let hitMarkerTimer = 0;
let damageFlashTimer = 0;
let mobileLookPointer = null;
let mobileLookX = 0;
let mobileLookY = 0;
let joystickPointer = null;
let audioContext = null;
const audioPools = new Map();
const audioVolumes = { pistolSound: 0.78, hitSound: 0.68, reloadSound: 0.62, ammoSound: 0.62, zombieSound: 0.58, healSound: 0.78, swingSound: 0.82, batHitSound: 0.78, shotgunSound: 0.9, playerHurtSound: 0.8, rifleSound: 0.82, sniperSound: 0.9, hordeSound: 0.9, gameOverSound: 0.82 };
let worldBuilt = false;
let selectedGraphicsQuality = "ultra";
const graphicsProfiles = {
  ultra: { pixelRatio: isTouch ? 1.55 : 2.0, shadows: true, shadowSize: isTouch ? 1024 : 2048, bloom: isTouch ? 0.30 : 0.43, radius: 0.62, threshold: 0.78 },
  high: { pixelRatio: isTouch ? 1.28 : 1.65, shadows: true, shadowSize: 1024, bloom: 0.24, radius: 0.52, threshold: 0.82 },
  balanced: { pixelRatio: isTouch ? 1.0 : 1.25, shadows: !isTouch, shadowSize: 768, bloom: 0.12, radius: 0.42, threshold: 0.88 }
};

function applyGraphicsQuality(name, showNotice = false) {
  const profile = graphicsProfiles[name] || graphicsProfiles.ultra;
  selectedGraphicsQuality = name in graphicsProfiles ? name : "ultra";
  const ratio = Math.min(window.devicePixelRatio || 1, profile.pixelRatio);
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) {
    composer.setPixelRatio(ratio);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  renderer.shadowMap.enabled = profile.shadows;
  const sun = scene.userData.sunLight;
  if (sun) {
    sun.castShadow = profile.shadows;
    sun.shadow.mapSize.set(profile.shadowSize, profile.shadowSize);
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.needsUpdate = true;
  }
  const moon = scene.userData.moonLight;
  if (moon) moon.castShadow = false;
  if (bloomPass) {
    bloomPass.strength = profile.bloom;
    bloomPass.radius = profile.radius;
    bloomPass.threshold = profile.threshold;
  }
  document.querySelectorAll("[data-graphics]").forEach((button) => {
    const active = button.dataset.graphics === selectedGraphicsQuality;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (showNotice && state === "playing") showMessage("GRAPHICS // " + selectedGraphicsQuality.toUpperCase(), 1.2);
}

const material = (color, roughness = 0.9, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function createSurfaceMaterial(baseColor, detailColor, repeatX, repeatY, roughness = 0.94, bumpScale = 0.055) {
  const size = 384;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 10500; i++) {
    const alpha = 0.025 + Math.random() * 0.12;
    const w = 1 + Math.random() * 3;
    const h = 1 + Math.random() * 3;
    ctx.fillStyle = detailColor.replace("ALPHA", alpha.toFixed(3));
    ctx.fillRect(Math.random() * size, Math.random() * size, w, h);
  }
  // Fine, irregular wear marks give asphalt and dirt a non-flat surface.
  for (let i = 0; i < 38; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.strokeStyle = `rgba(8,12,12,${0.08 + Math.random() * 0.14})`;
    ctx.lineWidth = 0.5 + Math.random() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 28, y + (Math.random() - 0.5) * 28);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  const bump = map.clone();
  bump.colorSpace = THREE.NoColorSpace;
  bump.repeat.set(repeatX, repeatY);
  return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale, roughness, metalness: 0.015 });
}

const treeBarkMaterial = material(0x473629, 0.98);
const treeLeafMaterials = [
  material(0x263c31, 1), material(0x304735, 1),
  material(0x3b5037, 1), material(0x26362f, 1)
];
const treeLeafGeometry = new THREE.IcosahedronGeometry(1, 0);


function addCollider(x, z, width, depth, minY = 0, maxY = Infinity) {
  colliders.push({ x, z, width, depth, minY, maxY });
}

function addBox(parent, width, height, depth, color, x, y, z, options = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    options.material || material(color, options.roughness ?? 0.9, options.metalness ?? 0)
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = options.castShadow !== false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  if (options.collider) addCollider(x, z, width, depth);
  return mesh;
}

function addWindow(parent, x, y, z, width, height, rotationY = 0) {
  const frame = new THREE.Group();
  frame.position.set(x, y, z);
  frame.rotation.y = rotationY;
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.045),
    new THREE.MeshStandardMaterial({ color: 0x14252b, roughness: 0.28, metalness: 0.2, emissive: 0x14232a, emissiveIntensity: 0.2 })
  );
  frame.add(glass);
  const trimMat = material(0x393d3b, 0.85);
  const t = 0.09;
  for (const [wx, wy, ww, wh] of [[0, height / 2, width + t, t], [0, -height / 2, width + t, t], [-width / 2, 0, t, height], [width / 2, 0, t, height]]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, 0.07), trimMat);
    trim.position.set(wx, wy, 0.015);
    frame.add(trim);
  }
  const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.055, height, 0.075), trimMat);
  frame.add(mullion);
  parent.add(frame);
}

function createHouse(x, z, width, depth, tint, label) {
  const height = 4.8;
  const wall = material(tint, 0.96);
  const inner = material(0x454943, 1);
  const wood = material(0x523d2c, 0.93);
  const metal = material(0x333b3b, 0.82, 0.18);
  const house = new THREE.Group();
  house.position.set(x, 0, z);
  scene.add(house);

  addBox(house, width, 0.22, depth, 0x454b48, 0, -0.02, 0, { material: inner, castShadow: false });

  const thick = 0.42;
  const doorWidth = 2.65;
  const frontZ = depth / 2;
  const sideX = width / 2;
  const sideLeft = new THREE.Mesh(new THREE.BoxGeometry(thick, height, depth), wall);
  sideLeft.position.set(-sideX, height / 2, 0);
  house.add(sideLeft);
  const sideRight = sideLeft.clone();
  sideRight.position.x = sideX;
  house.add(sideRight);
  addCollider(x - sideX, z, thick, depth);
  addCollider(x + sideX, z, thick, depth);

  const back = new THREE.Mesh(new THREE.BoxGeometry(width, height, thick), wall);
  back.position.set(0, height / 2, -depth / 2);
  house.add(back);
  addCollider(x, z - depth / 2, width, thick);

  const segmentWidth = (width - doorWidth) / 2;
  const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(segmentWidth, height, thick), wall);
  frontLeft.position.set(-(doorWidth / 2 + segmentWidth / 2), height / 2, frontZ);
  house.add(frontLeft);
  const frontRight = frontLeft.clone();
  frontRight.position.x = doorWidth / 2 + segmentWidth / 2;
  house.add(frontRight);
  addCollider(x - (doorWidth / 2 + segmentWidth / 2), z + frontZ, segmentWidth, thick);
  addCollider(x + (doorWidth / 2 + segmentWidth / 2), z + frontZ, segmentWidth, thick);

  const header = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, height - 2.25, thick), wall);
  header.position.set(0, 2.25 + (height - 2.25) / 2, frontZ);
  house.add(header);

  // Each building gets a different roof silhouette, so the town no longer feels like rows of boxes.
  const houseStyle = [...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4;
  const roofColors = [0x343b3d, 0x3c4140, 0x303a3c, 0x3d4341];
  const trimColors = [0x30383a, 0x39403f, 0x323b3a, 0x3b4240];
  const roofMat = material(roofColors[houseStyle], 0.92, 0.04);
  const trimMat = material(trimColors[houseStyle], 0.9);
  const roofOverhang = 0.30;

  if (houseStyle === 3) {
    // Flat reinforced roof with a raised parapet for larger buildings and clinics.
    addBox(house, width + 0.9, 0.38, depth + 0.9, 0x343b3c, 0, height + 0.25, 0, { material: roofMat });
    addBox(house, width + 0.9, 0.62, 0.22, 0x343b3c, 0, height + 0.72, depth / 2 + 0.34, { material: trimMat });
    addBox(house, width + 0.9, 0.62, 0.22, 0x343b3c, 0, height + 0.72, -depth / 2 - 0.34, { material: trimMat });
    addBox(house, 0.22, 0.62, depth + 0.55, 0x343b3c, -width / 2 - 0.34, height + 0.72, 0, { material: trimMat });
    addBox(house, 0.22, 0.62, depth + 0.55, 0x343b3c, width / 2 + 0.34, height + 0.72, 0, { material: trimMat });
    const vent = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.72, 0.85), material(0x59615d, 0.86, 0.12));
    vent.position.set(width * 0.25, height + 0.78, -depth * 0.22);
    vent.castShadow = true;
    house.add(vent);
  } else {
    // Symmetrical pitched roof. All pitched homes now use matching left/right roof planes,
    // so no cabin gets a crooked single-slope cap.
    const run = width / 2 + roofOverhang;
    const rise = houseStyle === 2 ? 1.34 : 1.18;
    const slopeLength = Math.sqrt(run * run + rise * rise);
    const angle = Math.atan2(rise, run);
    const leftRoof = new THREE.Mesh(new THREE.BoxGeometry(slopeLength, 0.22, depth + 0.62), roofMat);
    leftRoof.position.set(-run / 2, height + rise / 2, 0);
    leftRoof.rotation.z = angle;
    leftRoof.castShadow = true;
    house.add(leftRoof);
    const rightRoof = new THREE.Mesh(new THREE.BoxGeometry(slopeLength, 0.22, depth + 0.62), roofMat);
    rightRoof.position.set(run / 2, height + rise / 2, 0);
    rightRoof.rotation.z = -angle;
    rightRoof.castShadow = true;
    house.add(rightRoof);

    const gableShape = new THREE.Shape();
    gableShape.moveTo(-run, 0);
    gableShape.lineTo(run, 0);
    gableShape.lineTo(0, rise);
    gableShape.closePath();
    const gableGeometry = new THREE.ShapeGeometry(gableShape);
    const gableMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.96, side: THREE.DoubleSide });
    const frontGable = new THREE.Mesh(gableGeometry, gableMat);
    frontGable.position.set(0, height, depth / 2 + thick / 2 + 0.012);
    frontGable.castShadow = true;
    house.add(frontGable);
    const rearGable = new THREE.Mesh(gableGeometry, gableMat);
    rearGable.position.set(0, height, -depth / 2 - thick / 2 - 0.012);
    house.add(rearGable);

    addBox(house, 0.14, 0.16, depth + 0.62, 0x30383a, -run, height + 0.02, 0, { material: roofMat });
    addBox(house, 0.14, 0.16, depth + 0.62, 0x30383a, run, height + 0.02, 0, { material: roofMat });
    const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, depth + 0.68, 10), roofMat);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(0, height + rise, 0);
    ridge.castShadow = true;
    house.add(ridge);

    if (houseStyle === 2) {
      const chimneyMat = material(0x454b49, 0.96);
      addBox(house, 0.78, 2.35, 0.78, 0x454b49, width * 0.27, height + 1.22, -depth * 0.22, { material: chimneyMat });
      addBox(house, 0.98, 0.16, 0.98, 0x343b39, width * 0.27, height + 2.47, -depth * 0.22);
    }
  }

  // Exterior corner trim and a visible, partially open front door. The door is decorative
  // and sits against the jamb, leaving a clear path for the player to enter.
  for (const side of [-1, 1]) {
    addBox(house, 0.14, height, 0.14, 0x343b3b, side * (width / 2 - 0.05), height / 2, depth / 2 + 0.19);
  }
  addBox(house, 0.14, 2.36, 0.18, 0x353b39, -doorWidth / 2 - 0.02, 1.18, frontZ + 0.12);
  addBox(house, 0.14, 2.36, 0.18, 0x353b39, doorWidth / 2 + 0.02, 1.18, frontZ + 0.12);

  const doorMat = material(0x303735, 0.93);
  const doorPanelMat = material(0x49443b, 0.94);
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-doorWidth / 2 + 0.08, 0, frontZ - 0.04);
  doorPivot.rotation.y = -Math.PI * 0.5;
  house.add(doorPivot);
  addBox(doorPivot, doorWidth - 0.16, 2.18, 0.14, 0x303735, (doorWidth - 0.16) / 2, 1.09, 0, { material: doorMat });
  addBox(doorPivot, doorWidth - 0.48, 0.68, 0.045, 0x49443b, (doorWidth - 0.16) / 2, 0.62, 0.09, { material: doorPanelMat });
  addBox(doorPivot, doorWidth - 0.48, 0.68, 0.045, 0x49443b, (doorWidth - 0.16) / 2, 1.56, 0.09, { material: doorPanelMat });
  const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), metal);
  doorKnob.position.set(doorWidth - 0.36, 1.08, 0.13);
  doorPivot.add(doorKnob);
  const openDoorLength = doorWidth - 0.16;
  const openDoorX = -doorWidth / 2 + 0.08;
  const openDoorZ = frontZ - 0.04 + openDoorLength / 2;
  addCollider(x + openDoorX, z + openDoorZ, 0.18, openDoorLength, 0, 2.18);

  // No bright threshold strip: keep the entrance floor continuous and neutral.

  // A porch roof and support posts make several homes look like lived-in houses.
  if (houseStyle === 1 || houseStyle === 2) {
    addBox(house, doorWidth + 1.35, 0.14, 1.55, 0x343b3c, 0, 2.82, frontZ + 0.86, { material: roofMat });
    for (const side of [-1, 1]) {
      addBox(house, 0.15, 2.72, 0.15, 0x39413f, side * (doorWidth / 2 + 0.56), 1.36, frontZ + 1.52);
    }
    addBox(house, doorWidth + 1.5, 0.10, 0.14, 0x39413f, 0, 2.70, frontZ + 1.58);
  }

  // Interior layouts are selected from each building name, so every house has its own purpose and furniture arrangement.
  const interiorStyle = [...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6;
  const hasUpperFloor = label === "QUARRY WORKSHOP" && width >= 16.5 && depth >= 13.5;
  if (!hasUpperFloor) {
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(width - 0.72, 0.10, depth - 0.72), material(0x343b39, 1));
    ceiling.position.set(0, height - 0.12, 0);
    ceiling.receiveShadow = true;
    house.add(ceiling);
  }
  function furnitureBox(w, h, d, c, fx, fy, fz, blocks = true) {
    const item = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), c);
    item.position.set(fx, fy, fz);
    item.castShadow = true;
    item.receiveShadow = true;
    house.add(item);
    if (blocks) addCollider(x + fx, z + fz, w, d, Math.max(0, fy - h / 2), fy + h / 2);
    return item;
  }
  const clothMats = [material(0x3c4945, 1), material(0x59645c, 1), material(0x51453c, 1)];
  const paleMat = material(0xaaa58f, 0.98);
  const cabinetMat = material(0x493a2d, 0.95);
  const darkMetal = material(0x303839, 0.72, 0.18);
  const rug = new THREE.Mesh(new THREE.BoxGeometry(width * 0.48, 0.035, depth * 0.35), material(interiorStyle % 2 ? 0x4d4b3e : 0x39443f, 1));
  rug.position.set(0, 0.105, 0.05);
  house.add(rug);

  if (interiorStyle === 0) {
    // Living room: sofa, coffee table, television cabinet and bookcase.
    furnitureBox(2.35, 0.58, 0.82, clothMats[0], -width * 0.12, 0.34, depth * 0.18);
    furnitureBox(2.35, 0.48, 0.22, clothMats[1], -width * 0.12, 0.82, depth * 0.48 - 0.2, false);
    furnitureBox(1.25, 0.42, 0.72, wood, width * 0.18, 0.28, -depth * 0.02, false);
    furnitureBox(1.65, 0.72, 0.38, cabinetMat, width * 0.30, 0.36, -depth * 0.36);
    furnitureBox(0.72, 1.75, 0.48, wood, -width * 0.34, 0.88, -depth * 0.30);
    furnitureBox(0.62, 0.08, 0.42, paleMat, -width * 0.34, 1.8, -depth * 0.30, false);
  } else if (interiorStyle === 1) {
    // Field clinic: two patient cots, bedside stands and a medical supply cabinet.
    for (const side of [-1, 1]) {
      furnitureBox(2.0, 0.28, 0.88, darkMetal, side * width * 0.25, 0.48, -depth * 0.22);
      furnitureBox(1.9, 0.16, 0.82, paleMat, side * width * 0.25, 0.70, -depth * 0.22, false);
      furnitureBox(0.55, 0.68, 0.5, cabinetMat, side * width * 0.25, 0.34, depth * 0.16);
    }
    furnitureBox(1.1, 1.7, 0.58, material(0x52615b, 0.96), 0, 0.86, -depth * 0.40);
    furnitureBox(1.9, 0.12, 0.65, paleMat, 0, 1.76, -depth * 0.40, false);
    furnitureBox(1.25, 0.82, 0.56, wood, 0, 0.41, depth * 0.10);
  } else if (interiorStyle === 2) {
    // Abandoned kitchen: counter, sink, stove, fridge and a compact dining table.
    furnitureBox(width * 0.56, 0.92, 0.62, cabinetMat, -width * 0.12, 0.46, -depth * 0.39);
    furnitureBox(width * 0.56, 0.12, 0.68, paleMat, -width * 0.12, 0.98, -depth * 0.39, false);
    furnitureBox(0.78, 1.85, 0.68, material(0x59615d, 0.65, 0.18), width * 0.34, 0.92, -depth * 0.36);
    furnitureBox(1.25, 0.18, 0.76, darkMetal, -width * 0.20, 0.98, depth * 0.14);
    furnitureBox(0.12, 0.9, 0.12, wood, -width * 0.20 - 0.48, 0.45, depth * 0.14, false);
    furnitureBox(0.12, 0.9, 0.12, wood, -width * 0.20 + 0.48, 0.45, depth * 0.14, false);
    for (const side of [-1, 1]) furnitureBox(0.42, 0.46, 0.42, clothMats[2], side * width * 0.28, 0.23, depth * 0.14, false);
  } else if (interiorStyle === 3) {
    // Workshop: long workbench, tool shelves and stacked parts crates.
    furnitureBox(width * 0.58, 0.18, 0.88, wood, 0, 0.94, -depth * 0.38);
    for (const side of [-1, 1]) furnitureBox(0.14, 0.9, 0.14, darkMetal, side * width * 0.26, 0.45, -depth * 0.38, false);
    for (let row = 0; row < 3; row++) {
      furnitureBox(0.72, 0.26, 0.42, row % 2 ? wood : cabinetMat, -width * 0.34, 0.38 + row * 0.48, depth * 0.25);
    }
    furnitureBox(0.95, 1.5, 0.52, darkMetal, width * 0.34, 0.75, -depth * 0.26);
    furnitureBox(0.72, 0.68, 0.62, cabinetMat, width * 0.30, 0.34, depth * 0.28);
    furnitureBox(0.62, 0.62, 0.58, wood, -width * 0.32, 0.31, -depth * 0.05);
  } else if (interiorStyle === 4) {
    // Guard post: desk, radio station, lockers and a bench.
    furnitureBox(1.8, 0.16, 0.88, wood, 0, 0.96, -depth * 0.30);
    furnitureBox(1.55, 0.56, 0.7, darkMetal, 0, 0.31, -depth * 0.30);
    furnitureBox(0.9, 1.75, 0.64, material(0x4b5552, 0.8, 0.18), -width * 0.34, 0.88, -depth * 0.34);
    furnitureBox(0.9, 1.75, 0.64, material(0x4b5552, 0.8, 0.18), width * 0.34, 0.88, -depth * 0.34);
    furnitureBox(2.1, 0.45, 0.58, clothMats[1], 0, 0.25, depth * 0.30);
    furnitureBox(0.48, 0.45, 0.38, darkMetal, 0.48, 1.28, -depth * 0.30, false);
  } else {
    // Small cabin bedroom: bed, dresser, bedside table and bookshelf.
    furnitureBox(2.1, 0.4, 1.28, wood, -width * 0.17, 0.26, -depth * 0.23);
    furnitureBox(2.02, 0.18, 1.2, clothMats[1], -width * 0.17, 0.55, -depth * 0.23, false);
    furnitureBox(0.72, 0.15, 0.48, paleMat, -width * 0.17, 0.70, -depth * 0.55, false);
    furnitureBox(0.68, 0.82, 0.58, cabinetMat, width * 0.34, 0.41, -depth * 0.28);
    furnitureBox(0.92, 1.75, 0.48, wood, -width * 0.34, 0.88, depth * 0.18);
    furnitureBox(0.72, 0.42, 0.58, clothMats[2], width * 0.30, 0.21, depth * 0.28);
  }

  // Small wall details are also varied, making the rooms feel like different places.
  const wallPanelColors = [0x6b766d, 0x697b7a, 0x8c7557, 0x6d7167, 0x65706b, 0x776b5d];
  const wallPanel = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.82, 0.055), material(wallPanelColors[interiorStyle], 0.95));
  wallPanel.position.set(0, 2.55, -depth / 2 + 0.25);
  const wallFrame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.97, 0.045), wood);
  wallFrame.position.copy(wallPanel.position);
  wallFrame.position.z -= 0.025;
  house.add(wallFrame);
  house.add(wallPanel);
  if (interiorStyle === 1) {
    furnitureBox(0.72, 1.52, 0.52, paleMat, -width * 0.34, 0.76, -depth * 0.03);
  } else if (interiorStyle === 3 || interiorStyle === 4) {
    furnitureBox(1.55, 0.16, 0.52, wood, width * 0.28, 1.55, 0.0, false);
    for (let i = 0; i < 3; i++) furnitureBox(0.42, 0.28, 0.38, darkMetal, width * 0.28 - 0.48 + i * 0.48, 1.78, 0.0, false);
  }

  if (hasUpperFloor) {
    // Different second-floor uses: bedrooms, medical storage, workshop supplies and guard-post bunks.
    const upperY = 2.62;
    const upperDepth = depth * 0.48;
    const upperZ = -depth * 0.25;
    const upperFloor = new THREE.Mesh(new THREE.BoxGeometry(width - 0.9, 0.2, upperDepth), material(0x5a5145, 1));
    upperFloor.position.set(0, upperY, upperZ);
    upperFloor.receiveShadow = true;
    house.add(upperFloor);

    if ([0, 4, 5].includes(interiorStyle)) {
      const bedX = interiorStyle === 4 ? 0 : width * 0.20;
      const bedZ = -depth * 0.30;
      const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.34, 1.25), wood);
      bedBase.position.set(bedX, upperY + 0.30, bedZ);
      house.add(bedBase);
      addCollider(x + bedX, z + bedZ, 2.05, 1.25, upperY + 0.13, upperY + 0.47);
      const mattressColors = [0x777c73, 0x777c73, 0x777c73, 0x777c73, 0x59645c, 0x8a8372];
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.18, 1.18), material(mattressColors[interiorStyle], 1));
      mattress.position.set(bedX, upperY + 0.55, bedZ);
      house.add(mattress);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.42), paleMat);
      pillow.position.set(bedX, upperY + 0.69, bedZ - 0.32);
      house.add(pillow);
    } else if (interiorStyle === 1) {
      const cot = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 0.78), darkMetal);
      cot.position.set(width * 0.18, upperY + 0.25, upperZ);
      house.add(cot);
      addCollider(x + width * 0.18, z + upperZ, 1.8, 0.78, upperY + 0.13, upperY + 0.37);
      const cotTop = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.13, 0.72), paleMat);
      cotTop.position.set(width * 0.18, upperY + 0.43, upperZ);
      house.add(cotTop);
      furnitureBox(0.75, 1.15, 0.48, cabinetMat, -width * 0.27, upperY + 0.58, upperZ, false);
    } else {
      for (let i = 0; i < 3; i++) {
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.58, 0.68), material(i % 2 ? 0x594630 : 0x6a5438, 1));
        crate.position.set(-width * 0.26 + i * 0.85, upperY + 0.39, upperZ - 0.25);
        house.add(crate);
        addCollider(x + crate.position.x, z + crate.position.z, 0.72, 0.68, upperY + 0.10, upperY + 0.68);
      }
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.25, 0.4), wood);
      shelf.position.set(width * 0.25, upperY + 0.74, upperZ - upperDepth * 0.22);
      house.add(shelf);
      addCollider(x + shelf.position.x, z + shelf.position.z, 1.8, 0.4, upperY + 0.115, upperY + 1.365);
    }

    // A few props on the upper landing break up the repeated silhouette.
    const upperRug = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.025, 1.35), material(interiorStyle % 2 ? 0x4d4b3e : 0x39443f, 1));
    upperRug.position.set(-width * 0.20, upperY + 0.115, upperZ + upperDepth * 0.20);
    house.add(upperRug);

    const stairX = -width * 0.22;
    const stairStartZ = depth * 0.36;
    const stairEndZ = -depth * 0.20;
    const stairLength = stairStartZ - stairEndZ;
    const stairRise = upperY + 0.1;
    const stepCount = 10;
    const stepDepth = stairLength / stepCount;
    const stepRise = stairRise / stepCount;
    const stepWidth = 2.18;
    const stairWood = material(interiorStyle % 2 ? 0x654b32 : 0x59402b, 0.94);
    const stairEdge = material(0x34291f, 0.98);
    const treadEdge = material(0x8a6744, 0.9);

    for (let i = 0; i < stepCount; i++) {
      const topY = (i + 1) * stepRise;
      const frontZ = stairStartZ - i * stepDepth;
      const stepZ = frontZ - stepDepth * 0.5;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stepWidth, 0.16, stepDepth + 0.035), stairWood);
      tread.position.set(stairX, topY - 0.08, stepZ);
      tread.castShadow = true;
      tread.receiveShadow = true;
      house.add(tread);

      const riser = new THREE.Mesh(new THREE.BoxGeometry(stepWidth, stepRise + 0.025, 0.11), stairEdge);
      riser.position.set(stairX, topY - stepRise * 0.5, frontZ - 0.015);
      riser.castShadow = true;
      riser.receiveShadow = true;
      house.add(riser);

      const nosing = new THREE.Mesh(new THREE.BoxGeometry(stepWidth + 0.035, 0.045, 0.075), treadEdge);
      nosing.position.set(stairX, topY - 0.025, frontZ + 0.01);
      house.add(nosing);
    }

    const stairDirection = new THREE.Vector3(0, stairRise, -stairLength).normalize();
    const stairQuaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), stairDirection);
    const stairSlopeLength = Math.sqrt(stairRise * stairRise + stairLength * stairLength);
    const stairMidZ = (stairStartZ + stairEndZ) * 0.5;

    for (const side of [-1, 1]) {
      const railX = stairX + side * (stepWidth * 0.5 + 0.11);
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.18, stairSlopeLength, 0.25), stairEdge);
      stringer.position.set(railX, stairRise * 0.5 - 0.02, stairMidZ);
      stringer.quaternion.copy(stairQuaternion);
      stringer.castShadow = true;
      house.add(stringer);

      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.13, stairSlopeLength + 0.3, 0.13), wood);
      handrail.position.set(stairX + side * (stepWidth * 0.5 + 0.32), stairRise * 0.5 + 0.84, stairMidZ);
      handrail.quaternion.copy(stairQuaternion);
      handrail.castShadow = true;
      house.add(handrail);

      for (const t of [0.04, 0.5, 0.96]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.86, 0.10), stairEdge);
        post.position.set(stairX + side * (stepWidth * 0.5 + 0.32), t * stairRise + 0.42, stairStartZ - t * stairLength);
        post.castShadow = true;
        house.add(post);
      }

      addCollider(x + railX, z + stairMidZ, 0.18, stairLength, 0, stairRise + 1.35);
    }

    const stepsData = {
      x: x + stairX,
      width: stepWidth,
      startZ: z + stairStartZ,
      endZ: z + stairEndZ,
      stepDepth,
      stepRise,
      count: stepCount
    };
    const upperData = { x, z: z + upperZ, width: width - 0.9, depth: upperDepth, y: upperY + 0.1 };
    buildings.push({ x, z, width, depth, steps: stepsData, upper: upperData });
  } else {
    buildings.push({ x, z, width, depth });
  }

  // Real exterior-facing windows, with two front windows beside the entrance.
  addWindow(house, -sideX - thick / 2 - 0.035, 2.3, 0.15, 1.45, 1.0, -Math.PI / 2);
  addWindow(house, sideX + thick / 2 + 0.035, 2.3, -0.55, 1.45, 1.0, Math.PI / 2);
  const frontWindowX = width * 0.32;
  addWindow(house, -frontWindowX, 2.55, frontZ + thick / 2 + 0.035, 1.35, 0.95, 0);
  addWindow(house, frontWindowX, 2.55, frontZ + thick / 2 + 0.035, 1.35, 0.95, 0);
  const shutterMat = material(0x4a4035, 0.96);
  for (const wx of [-frontWindowX, frontWindowX]) {
    for (const side of [-1, 1]) {
      addBox(house, 0.22, 1.08, 0.09, 0x4a4035, wx + side * 0.82, 2.55, frontZ + thick / 2 + 0.085, { material: shutterMat });
    }
  }
  const lamp = new THREE.PointLight(0xd6bd8e, 2.0, 10, 2);
  lamp.position.set(0, 3.7, 0);
  house.add(lamp);
  const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0x383a34, roughness: 0.72, metalness: 0.18 }));
  lampHousing.position.copy(lamp.position);
  house.add(lampHousing);
  const lampLens = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.08, 8), new THREE.MeshBasicMaterial({ color: 0xffdf9e }));
  lampLens.position.copy(lamp.position);
  lampLens.position.y -= 0.13;
  house.add(lampLens);

  // Small sign above the front entrance.
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.35, 0.12), material(0x242b29, 0.95));
  sign.position.set(0, 3.55, frontZ + 0.24);
  house.add(sign);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.035, 0.13), new THREE.MeshBasicMaterial({ color: 0xb4473e }));
  stripe.position.set(0, 3.55, frontZ + 0.32);
  house.add(stripe);

  // Exterior steps at the doorway.
  for (let i = 0; i < 2; i++) {
    const stoop = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.25, 0.15, 0.42), material(0x5a5d58, 1));
    stoop.position.set(x, 0.03 - i * 0.04, z + frontZ + 0.32 + i * 0.34);
    scene.add(stoop);
  }
  return house;
}

function groundHeightAt(x, z, feetY, velocityY = 0) {
  for (const building of buildings) {
    if (building.steps) {
      const steps = building.steps;
      const onSteps = Math.abs(x - steps.x) <= steps.width / 2 && z <= steps.startZ && z >= steps.endZ;
      if (onSteps) {
        const index = THREE.MathUtils.clamp(Math.floor((steps.startZ - z) / steps.stepDepth), 0, steps.count - 1);
        return (index + 1) * steps.stepRise;
      }
    }
    if (building.upper) {
      const upper = building.upper;
      const onUpper = Math.abs(x - upper.x) <= upper.width / 2 && Math.abs(z - upper.z) <= upper.depth / 2;
      // A normal jump from the ground cannot reach this threshold. A player falling
      // from above is caught as soon as their feet cross the landing height.
      if (onUpper && velocityY <= 0.15 && feetY >= upper.y - 0.85 && feetY <= upper.y + 0.45) {
        return upper.y;
      }
    }
  }
  return 0;
}

function createTree(x, z, scale = 1) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.rotation.y = Math.random() * Math.PI * 2;
  scene.add(tree);

  const trunkHeight = 2.9 * scale;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.34 * scale, trunkHeight, 10, 3),
    treeBarkMaterial
  );
  trunk.position.y = trunkHeight / 2;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  // Angled branches break up the repeated cone silhouette.
  for (const side of [-1, 1]) {
    const branch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055 * scale, 0.095 * scale, 1.25 * scale, 7),
      treeBarkMaterial
    );
    branch.position.set(side * 0.42 * scale, trunkHeight * 0.72, 0.02);
    branch.rotation.z = side * -0.64;
    branch.castShadow = true;
    tree.add(branch);
  }

  const clumps = [
    [0, 3.42, 0, 0.92, 1.12, 0.88],
    [-0.82, 3.62, 0.08, 0.70, 0.88, 0.72],
    [0.78, 3.68, -0.06, 0.74, 0.92, 0.76],
    [-0.30, 4.30, -0.12, 0.66, 0.94, 0.66],
    [0.40, 4.34, 0.1, 0.68, 0.96, 0.68],
    [0.02, 4.98, 0, 0.48, 0.78, 0.50]
  ];
  for (let i = 0; i < clumps.length; i++) {
    const [cx, cy, cz, sx, sy, sz] = clumps[i];
    const leaves = new THREE.Mesh(treeLeafGeometry, treeLeafMaterials[(i + Math.floor(Math.random() * 3)) % treeLeafMaterials.length]);
    leaves.position.set(cx * scale, cy * scale, cz * scale);
    leaves.scale.set(sx * scale, sy * scale, sz * scale);
    leaves.rotation.set(Math.random() * 0.35, Math.random() * Math.PI, Math.random() * 0.35);
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    tree.add(leaves);
  }
  addCollider(x, z, 0.78 * scale, 0.78 * scale);
  return tree;
}

function createLamp(x, z, facingAngle = 0) {
  const fixture = new THREE.Group();
  fixture.position.set(x, 0, z);
  fixture.rotation.y = facingAngle;
  scene.add(fixture);

  const metal = material(0x252d30, 0.55, 0.45);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 5.6, 8), metal);
  pole.position.set(0, 2.8, 0);
  pole.castShadow = true;
  fixture.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.09), metal);
  arm.position.set(0.32, 5.45, 0);
  fixture.add(arm);

  const bulbPosition = new THREE.Vector3(0.66, 5.2, 0);
  if (isTouch) {
    const bulb = new THREE.PointLight(0xd9d2a8, 18, 22, 1.8);
    bulb.position.copy(bulbPosition);
    fixture.add(bulb);
  } else {
    const bulb = new THREE.SpotLight(0xd9d2a8, 38, 29, Math.PI / 3.15, 0.58, 1.15);
    bulb.position.copy(bulbPosition);
    bulb.target.position.set(6.5, 0.1, 0);
    fixture.add(bulb);
    fixture.add(bulb.target);
  }

  const lampHousing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.28), metal);
  lampHousing.position.copy(bulbPosition);
  fixture.add(lampHousing);
  const lampLens = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.07, 0.21), new THREE.MeshBasicMaterial({ color: 0xffe6a7 }));
  lampLens.position.set(bulbPosition.x + 0.05, bulbPosition.y - 0.105, bulbPosition.z);
  fixture.add(lampLens);
}

function createCar(x, z, rotation = 0) {
  const car = new THREE.Group();
  car.position.set(x, 0, z);
  car.rotation.y = rotation;
  scene.add(car);
  addBox(car, 3.6, 0.72, 1.65, 0x343c3d, 0, 0.68, 0, { roughness: 0.62, metalness: 0.28 });
  addBox(car, 2.0, 0.8, 1.42, 0x252e31, 0, 1.38, -0.08, { roughness: 0.45, metalness: 0.25 });
  addBox(car, 1.65, 0.45, 0.04, 0x18262a, 0, 1.46, 0.65, { roughness: 0.25, metalness: 0.3 });
  const wheelMat = material(0x101416, 1);
  for (const wx of [-1.15, 1.15]) for (const wz of [-0.78, 0.78]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.22, 10), wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.4, wz);
    car.add(wheel);
  }
  addCollider(x, z, 3.8, 1.9);
}

function createWorld() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), createSurfaceMaterial("#303a34", "rgba(155,164,145,ALPHA)", 22, 22, 1, 0.075));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.13;
  ground.receiveShadow = true;
  scene.add(ground);

  const roadMat = createSurfaceMaterial("#20282a", "rgba(150,158,157,ALPHA)", 8, 90, 0.78, 0.035);
  const road1 = new THREE.Mesh(new THREE.PlaneGeometry(13, 190), roadMat);
  road1.rotation.x = -Math.PI / 2;
  road1.position.y = -0.105;
  scene.add(road1);
  const road2 = new THREE.Mesh(new THREE.PlaneGeometry(190, 13), roadMat);
  road2.rotation.x = -Math.PI / 2;
  road2.position.y = -0.103;
  scene.add(road2);

  const lineMat = new THREE.MeshBasicMaterial({ color: 0x86918e, transparent: true, opacity: 0.42 });
  for (let z = -85; z <= 85; z += 9) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 3.8), lineMat);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(0, -0.095, z);
    scene.add(mark);
  }
  for (let x = -85; x <= 85; x += 9) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.18), lineMat);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(x, -0.094, 0);
    scene.add(mark);
  }

  // Scattered cracked concrete pads and low rubble.
  const rubbleMat = material(0x434945, 1);
  for (let i = 0; i < 32; i++) {
    const x = (Math.random() - 0.5) * 150;
    const z = (Math.random() - 0.5) * 150;
    if (Math.abs(x) < 9 || Math.abs(z) < 9) continue;
    const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + Math.random() * 0.55, 0), rubbleMat);
    rubble.position.set(x, 0.1, z);
    rubble.rotation.set(Math.random(), Math.random(), Math.random());
    rubble.castShadow = true;
    scene.add(rubble);
  }

  createHouse(-23, -20, 14, 12, 0x555b55, "HOLLOW HOUSE");
  createHouse(22, -29, 15, 13, 0x514e49, "CINDER HOUSE");
  createHouse(31, 22, 14, 12, 0x4b5551, "WATCH HOUSE");
  createHouse(-34, 27, 13, 12, 0x575249, "RIVER HOUSE");
  createHouse(-62, -57, 12, 10, 0x535a53, "WEST END COTTAGE");
  createHouse(62, -57, 12, 10, 0x59524a, "EAST END COTTAGE");
  createHouse(-62, 57, 12, 10, 0x4d5954, "SOUTH RESIDENCE");
  createHouse(62, 57, 12, 10, 0x5a554a, "HILLTOP HOME");

  createCar(-9, -17, Math.PI / 2);
  createCar(11, 17, -0.12);
  createCar(42, -7, Math.PI / 2);
  createCar(-51, 3, 0.18);
  createCar(52, 52, -Math.PI / 2);

  const treeSpots = [
    [-42,-12],[-44,-25],[-38,-42],[-12,-42],[2,-38],[43,-40],[49,-28],[48,35],
    [16,40],[2,44],[-12,39],[-46,40],[-48,17],[-43,2],[48,4],[35,-48]
  ];
  for (const [x,z] of treeSpots) {
    if (Math.abs(x) < 8 || Math.abs(z) < 8) continue;
    createTree(x, z, 0.8 + Math.random() * 0.35);
  }

  // Lamps sit on the road shoulders; each arm points inward toward the nearest road.
  for (const z of [-68, -34, 34, 68]) {
    createLamp(-8.2, z, 0);
    createLamp(8.2, z, Math.PI);
  }
  for (const x of [-68, -34, 34, 68]) {
    createLamp(x, -8.2, -Math.PI / 2);
    createLamp(x, 8.2, Math.PI / 2);
  }

  // Perimeter markers help keep the playable zone readable through the fog.
  const markerMat = material(0x303b3b, 0.85, 0.2);
  for (let x = -80; x <= 80; x += 20) {
    for (const z of [-82,82]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.8, 0.35), markerMat);
      post.position.set(x, 0.9, z);
      scene.add(post);
    }
  }

  // Stars and a subtle moving rain layer.
  const starPositions = [];
  for (let i = 0; i < 420; i++) starPositions.push((Math.random()-0.5)*180, 20+Math.random()*48, (Math.random()-0.5)*180);
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xbac6c1, size: 0.16, transparent: true, opacity: 0.65 }));
  scene.add(stars);

  const rainPositions = [];
  for (let i = 0; i < (isTouch ? 160 : 420); i++) rainPositions.push((Math.random()-0.5)*55, Math.random()*28, (Math.random()-0.5)*55);
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.Float32BufferAttribute(rainPositions, 3));
  const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: 0xa9c4cf, size: 0.055, transparent: true, opacity: 0.36 }));
  scene.add(rain);
  rain.userData.rain = true;

  const motePositions = [];
  for (let i = 0; i < (isTouch ? 70 : 150); i++) {
    motePositions.push((Math.random() - 0.5) * 34, 0.4 + Math.random() * 8, (Math.random() - 0.5) * 34);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.Float32BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xc8d7bd, size: 0.045, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(motes);
  scene.userData.motes = motes;

  const puddleMat = new THREE.MeshPhysicalMaterial({ color: 0x43545a, metalness: 0.18, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.045, transparent: true, opacity: 0.58, depthWrite: false });
  for (let i = 0; i < 11; i++) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 28), puddleMat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(0.8 + Math.random() * 2.1, 0.35 + Math.random() * 1.1, 1);
    puddle.position.set((Math.random() - 0.5) * 140, -0.075, (Math.random() - 0.5) * 140);
    scene.add(puddle);
  }

  const hemi = new THREE.HemisphereLight(0xaabec5, 0x18231d, 0.82);
  scene.add(hemi);
  scene.userData.hemiLight = hemi;
  const moon = new THREE.DirectionalLight(0x9fb4c4, 1.05);
  scene.userData.moonLight = moon;
  moon.position.set(-35, 55, -24);
  moon.castShadow = false;
  moon.shadow.mapSize.set(512, 512);
  moon.shadow.camera.left = -65;
  moon.shadow.camera.right = 65;
  moon.shadow.camera.top = 65;
  moon.shadow.camera.bottom = -65;
  scene.add(moon);

  const sun = new THREE.DirectionalLight(0xffe0b2, 1.2);
  sun.position.set(38, 62, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
  sun.shadow.bias = -0.00012;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 4;
  sun.shadow.camera.left = -72;
  sun.shadow.camera.right = 72;
  sun.shadow.camera.top = 72;
  sun.shadow.camera.bottom = -72;
  scene.add(sun);
  scene.userData.sunLight = sun;

  const horizonGlow = new THREE.PointLight(0x263b42, 16, 90, 2);
  horizonGlow.position.set(-4, 9, -45);
  scene.add(horizonGlow);

  scene.userData.rain = rain;
  scene.userData.stars = stars;
  worldBuilt = true;
}

function isOnExplorationRoad(x, z, margin = 3.5) {
  const verticalRoads = [
    { x: -25, half: 5 }, { x: 105, half: 5 }, { x: 240, half: 7.5 },
    { x: 375, half: 5 }, { x: 510, half: 5 }
  ];
  const horizontalRoads = [-270, -140, 0, 140, 270];
  if (verticalRoads.some(road => Math.abs(x - road.x) < road.half + margin)) return true;
  return horizontalRoads.some(roadZ => Math.abs(z - roadZ) < 6.5 + margin);
}

const explorationBuildingZones = [
  [170, -183, 14, 12], [310, -183, 15, 12],
  [170, -52, 13, 11], [310, -52, 15, 12],
  [170, 78, 14, 12], [310, 78, 14, 12],
  [65, -55, 12, 10], [415, 75, 12, 10],
  [65, -174, 13, 11], [415, 174, 14, 12],
  [18, -245, 14, 12], [478, -90, 16, 13],
  [18, 238, 15, 13], [475, 195, 17, 14], [478, 85, 14, 12],
  [410, -185, 25, 15],
  [170, -230, 14, 12], [310, -230, 15, 12],
  [170, 210, 14, 12], [310, 210, 15, 12], [440, -220, 17, 13], [40, 85, 14, 12]
];

function isNearExplorationBuilding(x, z, margin = 8) {
  return explorationBuildingZones.some(([bx, bz, width, depth]) =>
    Math.abs(x - bx) < width / 2 + margin && Math.abs(z - bz) < depth / 2 + margin
  );
}

function createExplorationMap() {
  // A separate 430 x 430 district used only by Exploration mode.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(620, 620), createSurfaceMaterial("#39423a", "rgba(163,171,147,ALPHA)", 72, 72, 1, 0.09));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(240, -0.135, 0);
  ground.receiveShadow = true;
  scene.add(ground);

  const roadMat = createSurfaceMaterial("#202729", "rgba(157,166,164,ALPHA)", 9, 110, 0.78, 0.04);
  const shoulderMat = material(0x444a43, 1);
  const roads = [
    { x: 240, z: 0, w: 15, d: 590 },
    { x: 105, z: 0, w: 10, d: 590 },
    { x: 375, z: 0, w: 10, d: 590 },
    { x: 510, z: 0, w: 10, d: 590 },
    { x: -25, z: 0, w: 10, d: 590 },
    { x: 240, z: -270, w: 570, d: 13 },
    { x: 240, z: -140, w: 570, d: 13 },
    { x: 240, z: 0, w: 570, d: 13 },
    { x: 240, z: 140, w: 570, d: 13 },
    { x: 240, z: 270, w: 570, d: 13 }
  ];
  for (const road of roads) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(road.w, road.d), roadMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(road.x, -0.105, road.z);
    scene.add(mesh);
  }

  // Broken center markings on the main roads.
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x909a96, transparent: true, opacity: 0.34 });
  for (let z = -285; z <= 285; z += 13) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 5), lineMat);
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(240, -0.094, z);
    scene.add(mark);
  }
  for (const roadZ of [-270, -140, 0, 140, 270]) {
    for (let x = -35; x <= 515; x += 13) {
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.2), lineMat);
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(x, -0.093, roadZ);
      scene.add(mark);
    }
  }

  // A new set of homes and outposts gives Exploration its own skyline and routes.
  createHouse(170, -183, 14, 12, 0x4e5b56, "NORTH RESIDENCE");
  createHouse(310, -183, 15, 12, 0x57514a, "ASH RESIDENCE");
  createHouse(170, -52, 13, 11, 0x515951, "PINE HOUSE");
  createHouse(310, -52, 15, 12, 0x5a5148, "OLD CLINIC");
  createHouse(170, 78, 14, 12, 0x505b55, "EAST WATCH");
  createHouse(310, 78, 14, 12, 0x554d48, "RANGER HOUSE");
  createHouse(65, -55, 12, 10, 0x4c5651, "EDGE CABIN");
  createHouse(415, 75, 12, 10, 0x57564c, "FOREST CABIN");
  createHouse(65, -174, 13, 11, 0x4d5650, "TRAIL CABIN");
  createHouse(415, 174, 14, 12, 0x5a5147, "FARMHOUSE");
  createHouse(170, -230, 14, 12, 0x51594f, "NORTH STORAGE HOUSE");
  createHouse(310, -230, 15, 12, 0x4f5657, "ABANDONED SCHOOL HOUSE");
  createHouse(170, 210, 14, 12, 0x5a5148, "SOUTH FARM COTTAGE");
  createHouse(310, 210, 15, 12, 0x4c5651, "RIVERSIDE RESIDENCE");
  createHouse(440, -220, 17, 13, 0x4e5552, "ABANDONED GAS STATION");
  createHouse(40, 85, 14, 12, 0x505953, "POLICE OUTPOST");

  const pumpBody = material(0x454d4b, 0.72, 0.18);
  const pumpAccent = material(0x7c4338, 0.74, 0.12);
  for (const px of [435.2, 444.8]) {
    addBox(scene, 0.78, 1.42, 0.72, 0x454d4b, px, 0.72, -211.0, { material: pumpBody });
    addBox(scene, 0.70, 0.20, 0.74, 0x7c4338, px, 1.34, -211.0, { material: pumpAccent });
    addBox(scene, 0.42, 0.27, 0.045, 0x9aaba5, px, 0.98, -210.61);
    addCollider(px, -211.0, 0.82, 0.78, 0, 1.5);
  }
  const stationSign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.72, 0.20), material(0x303a39, 0.85));
  stationSign.position.set(440, 5.4, -213.3);
  scene.add(stationSign);

  // A small lake and rocky shore create an off-road landmark to explore.
  const lake = new THREE.Mesh(
    new THREE.CircleGeometry(18, 40),
    new THREE.MeshStandardMaterial({ color: 0x244a53, roughness: 0.24, metalness: 0.18, transparent: true, opacity: 0.92 })
  );
  lake.rotation.x = -Math.PI / 2;
  lake.scale.set(1.45, 0.92, 1);
  lake.position.set(55, -0.075, 154);
  scene.add(lake);
  for (let i = 0; i < 22; i++) {
    const angle = i / 22 * Math.PI * 2;
    const rx = 25.5 * Math.cos(angle);
    const rz = 16.5 * Math.sin(angle);
    const shoreRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + Math.random() * 0.75, 0), material(0x535950, 1));
    shoreRock.position.set(55 + rx, 0.25, 154 + rz);
    shoreRock.scale.y = 0.55;
    shoreRock.rotation.set(Math.random(), Math.random(), Math.random());
    shoreRock.castShadow = true;
    scene.add(shoreRock);
    addCollider(shoreRock.position.x, shoreRock.position.z, 1.1, 1.1);
  }

  // A quiet campsite on the western trail.
  const camp = new THREE.Group();
  camp.position.set(78, 0, -155);
  scene.add(camp);
  const tentMat = material(0x554a38, 0.98);
  const tent = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.5, 4), tentMat);
  tent.rotation.y = Math.PI / 4;
  tent.position.set(0, 1.25, 0);
  tent.castShadow = true;
  camp.add(tent);
  addCollider(78, -155, 3.8, 3.8);
  const campCrate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.8), material(0x57402c, 1));
  campCrate.position.set(4.1, 0.38, 1.3);
  camp.add(campCrate);
  addCollider(82.1, -153.7, 1, 1);
  const campfireRing = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.13, 6, 14), material(0x4c4a43, 1));
  campfireRing.rotation.x = Math.PI / 2;
  campfireRing.position.set(-3.2, 0.12, 1.5);
  camp.add(campfireRing);
  const ember = new THREE.Mesh(new THREE.SphereGeometry(0.23, 8, 6), new THREE.MeshBasicMaterial({ color: 0xb65a2f }));
  ember.position.set(-3.2, 0.18, 1.5);
  camp.add(ember);

  // Farm rows and a fenced storage area around the farmhouse.
  const cropMat = material(0x56633e, 1);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 7; col++) {
      const crop = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.85, 5), cropMat);
      crop.position.set(390 + col * 2.4, 0.42, 168 + row * 2.2);
      crop.castShadow = true;
      scene.add(crop);
    }
  }
  const fenceMat = material(0x514638, 0.98);
  for (let i = 0; i < 7; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), fenceMat);
    post.position.set(385 + i * 3.4, 0.52, 163);
    scene.add(post);
    addCollider(385 + i * 3.4, 163, 0.22, 0.22, 0, 1.08);
    if (i < 6) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.12, 0.12), fenceMat);
      rail.position.set(386.7 + i * 3.4, 0.66, 163);
      scene.add(rail);
      addCollider(386.7 + i * 3.4, 163, 3.35, 0.20, 0.57, 0.75);
    }
  }

  // Industrial landmark at the far end of the district.
  const depot = new THREE.Group();
  depot.position.set(410, 0, -185);
  scene.add(depot);
  const depotWall = material(0x414947, 0.98);
  const depotMetal = material(0x252e30, 0.72, 0.28);
  addBox(depot, 25, 5.2, 15, 0x414947, 0, 2.6, 0, { material: depotWall });
  addBox(depot, 26, 0.35, 16, 0x242d2e, 0, 5.25, 0, { material: depotMetal });
  // Loading-bay opening and its side stacks make the building readable from the road.
  addBox(depot, 3, 3.1, 0.5, 0x222a2a, -6, 1.55, 7.55, { material: depotMetal });
  addBox(depot, 3, 3.1, 0.5, 0x222a2a, 6, 1.55, 7.55, { material: depotMetal });
  addCollider(410, -185, 25, 15);

  // OUTER DISTRICTS: a ranger post, roadside service stop, quarry and forest camp.
  createHouse(18, -245, 14, 12, 0x4b5750, "NORTH RANGER POST");
  createHouse(478, -90, 16, 13, 0x575044, "MOTOR POOL GARAGE");
  createHouse(18, 238, 15, 13, 0x514c43, "OLD SAWMILL OFFICE");
  createHouse(475, 195, 17, 14, 0x555951, "QUARRY WORKSHOP");
  createHouse(478, 85, 14, 12, 0x4b5557, "FIELD MEDICAL UNIT");

  // A river cuts through the western outskirts; three low bridges connect the trails.
  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 560),
    new THREE.MeshStandardMaterial({ color: 0x21434a, roughness: 0.24, metalness: 0.16, transparent: true, opacity: 0.94 })
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(-48, -0.09, 0);
  scene.add(river);
  const riverBankMat = material(0x4b554b, 1);
  for (let z = -275; z <= 275; z += 18) {
    for (const side of [-1, 1]) {
      const bankRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + Math.random() * 0.8, 0), riverBankMat);
      bankRock.position.set(-48 + side * (7.5 + Math.random() * 1.3), 0.18, z + (Math.random() - 0.5) * 5);
      bankRock.scale.y = 0.55;
      bankRock.rotation.set(Math.random(), Math.random(), Math.random());
      scene.add(bankRock);
      addCollider(bankRock.position.x, bankRock.position.z, 1.05, 1.05);
    }
  }
  // Water is blocked except at the three bridge decks, so the river is a real obstacle.
  addCollider(-48, -207.5, 13, 125);
  addCollider(-48, -70, 13, 130);
  addCollider(-48, 70, 13, 130);
  addCollider(-48, 207.5, 13, 125);
  for (const bridgeZ of [-140, 0, 140]) {
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(28, 0.34, 11), material(0x57564b, 0.96));
    bridge.position.set(-48, 0.02, bridgeZ);
    bridge.receiveShadow = true;
    bridge.castShadow = true;
    scene.add(bridge);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(27.5, 0.62, 0.16), material(0x383f3b, 0.9));
      rail.position.set(-48, 0.55, bridgeZ + side * 5.2);
      scene.add(rail);
      addCollider(-48, bridgeZ + side * 5.2, 27.5, 0.2);
    }
  }

  // Quarry rock field and a rusted conveyor frame.
  const quarryRockMat = material(0x65665d, 1);
  for (let i = 0; i < 34; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1 + Math.random() * 2.4, 1), quarryRockMat);
    rock.position.set(460 + Math.random() * 82, 0.8 + Math.random() * 1.2, 220 + Math.random() * 78);
    rock.scale.y = 0.55 + Math.random() * 0.5;
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
    addCollider(rock.position.x, rock.position.z, 2.1, 2.1);
  }
  const conveyor = new THREE.Group();
  conveyor.position.set(455, 0, 245);
  scene.add(conveyor);
  const frameMat = material(0x333a38, 0.72, 0.32);
  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.3, 11), frameMat);
    beam.position.set(side * 1.5, 1.65, 0);
    conveyor.add(beam);
  }
  const belt = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 11), material(0x242b2b, 0.85, 0.15));
  belt.position.y = 2.9;
  conveyor.add(belt);
  addCollider(455, 245, 3.8, 11.5);

  // Sawmill timber stacks and an old water tank.
  const timberMat = material(0x684a31, 0.97);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 5; col++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.8, 8), timberMat);
      log.rotation.z = Math.PI / 2;
      log.position.set(-34 + col * 0.8, 0.36 + row * 0.66, 242 + (row % 2) * 0.25);
      scene.add(log);
    }
  }
  const tank = new THREE.Group();
  tank.position.set(-4, 0, 250);
  scene.add(tank);
  const tankBody = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 4.8, 12), material(0x46504f, 0.68, 0.3));
  tankBody.position.y = 2.8;
  tank.add(tankBody);
  const tankTop = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.42, 0.22, 12), material(0x252e30, 0.62, 0.35));
  tankTop.position.y = 5.25;
  tank.add(tankTop);
  addCollider(-4, 250, 5.0, 5.0);

  // Orchard rows and scattered forest clearings away from the roads.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 8; col++) {
      const tx = 315 + col * 5.2;
      const tz = 220 + row * 5.0;
      createTree(tx, tz, 0.55 + Math.random() * 0.22);
    }
  }
  for (let i = 0; i < (isTouch ? 35 : 58); i++) {
    const x = -55 + Math.random() * 600;
    const z = -295 + Math.random() * 590;
    const nearRoad = isOnExplorationRoad(x, z, 3.5);
    const nearPoi = [[-22,-268], [500,-62], [-22,255], [495,260], [500,60], [55,154]].some(([px,pz]) => Math.abs(x-px)<17 && Math.abs(z-pz)<17);
    if (!nearRoad && !nearPoi && Math.random() > 0.28) createTree(x,z,0.7 + Math.random()*0.8);
  }

  createCar(228, 42, Math.PI / 2);
  createCar(255, -110, -Math.PI / 2);
  createCar(92, 12, 0.1);
  createCar(392, 118, Math.PI / 2);
  createCar(470, -20, Math.PI / 2);
  createCar(5, -220, -Math.PI / 2);

  // Shoulder lamps are aligned to the main streets and their arms face the road.
  for (const z of [-270, -175, -90, 0, 90, 175, 270]) {
    createLamp(230.5, z, 0);
    createLamp(249.5, z, Math.PI);
  }
  for (const roadZ of [-270, -140, 0, 140, 270]) {
    createLamp(170, roadZ - 8.5, -Math.PI / 2);
    createLamp(310, roadZ + 8.5, Math.PI / 2);
  }

  // Forest belts and roadside trees; keep the travel lanes and doorways clear.
  for (let i = 0; i < (isTouch ? 58 : 92); i++) {
    const x = 35 + Math.random() * 410;
    const z = -205 + Math.random() * 410;
    const nearRoad = isOnExplorationRoad(x, z, 5.0);
    const nearHouse = isNearExplorationBuilding(x, z, 8);
    if (!nearRoad && !nearHouse && Math.random() > 0.16) createTree(x, z, 0.85 + Math.random() * 0.65);
  }

  // Dense off-road forest pockets, fern beds and broken trail markers.
  const fernMat = material(0x344d37, 1);
  for (const patch of [[20, 92], [70, 220], [555, -205], [455, 185], [-58, 190]]) {
    const [cx, cz] = patch;
    for (let i = 0; i < (isTouch ? 8 : 14); i++) {
      const fx = cx + (Math.random() - 0.5) * 34;
      const fz = cz + (Math.random() - 0.5) * 36;
      if (isOnExplorationRoad(fx, fz, 6.5) || isNearExplorationBuilding(fx, fz, 6)) continue;
      const fern = new THREE.Group();
      fern.position.set(fx, 0, fz);
      for (let fr = 0; fr < 5; fr++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.95 + Math.random() * 0.5, 5), fernMat);
        leaf.position.set((Math.random() - 0.5) * 0.3, 0.48, (Math.random() - 0.5) * 0.3);
        leaf.rotation.z = (Math.random() - 0.5) * 0.9;
        leaf.rotation.x = (Math.random() - 0.5) * 0.9;
        fern.add(leaf);
      }
      scene.add(fern);
    }
  }

  // Wet patches and rock shelves make the terrain read as more than a flat road grid.
  const explorePuddleMat = new THREE.MeshPhysicalMaterial({ color: 0x3a5960, metalness: 0.22, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.035, transparent: true, opacity: 0.64, depthWrite: false });
  for (const [px, pz, sx, sz] of [[18, 36, 5, 2.1], [65, 142, 7, 3], [346, 18, 4, 2], [448, -82, 6, 2.6], [120, 212, 4.5, 2]]) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 32), explorePuddleMat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.scale.set(sx, sz, 1);
    puddle.position.set(px, -0.071, pz);
    scene.add(puddle);
  }

  // Distant boundary pylons help players read the much larger map edge.
  const markerMat = material(0x35413e, 0.9, 0.15);
  for (let x = 40; x <= 440; x += 40) {
    for (const z of [-210, 210]) {
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.1, 0.45), markerMat);
      marker.position.set(x, 1.05, z);
      scene.add(marker);
    }
  }
}

function createWeaponModels() {
  const gunMetal = material(0x252b2d, 0.34, 0.78);
  const darkMetal = material(0x111719, 0.28, 0.62);
  const steel = material(0x596166, 0.3, 0.82);
  const polymer = material(0x202629, 0.88, 0.08);
  const rubber = material(0x101314, 0.98, 0);
  const wood = material(0x69442b, 0.88, 0.02);
  const lightWood = material(0x8a5a35, 0.9, 0);
  const glass = new THREE.MeshStandardMaterial({ color: 0x29474e, metalness: 0.7, roughness: 0.16, emissive: 0x10252b, emissiveIntensity: 0.3 });

  function box(group, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function tube(group, radius, length, mat, x, y, z, axis = "z", segments = 14, radiusEnd = radius) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radiusEnd, length, segments), mat);
    if (axis === "z") mesh.rotation.x = Math.PI / 2;
    if (axis === "x") mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function ring(group, radius, tubeRadius, mat, x, y, z, axis = "z") {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tubeRadius, 7, 14), mat);
    if (axis === "x") mesh.rotation.y = Math.PI / 2;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  function addIronSights(group, z, height = 0.12) {
    box(group, 0.055, height, 0.075, darkMetal, 0, 0.14, z);
    box(group, 0.22, 0.035, 0.075, darkMetal, 0, 0.14 + height * 0.42, z);
    box(group, 0.045, 0.09, 0.07, steel, 0, 0.19, z - 0.015);
  }

  // SERVICE PISTOL: squared slide, textured grip, ejection port, sights and trigger guard.
  const pistol = new THREE.Group();
  box(pistol, 0.19, 0.15, 0.48, gunMetal, 0, 0.015, -0.29);
  box(pistol, 0.178, 0.073, 0.45, steel, 0, 0.102, -0.3);
  box(pistol, 0.105, 0.035, 0.16, darkMetal, 0, 0.145, -0.31);
  box(pistol, 0.13, 0.25, 0.17, polymer, 0, -0.17, -0.13, -0.16);
  box(pistol, 0.135, 0.19, 0.028, rubber, 0, -0.19, -0.035, -0.16);
  box(pistol, 0.04, 0.12, 0.03, darkMetal, 0, -0.16, -0.22);
  tube(pistol, 0.036, 0.28, darkMetal, 0, 0.025, -0.57, "z", 12);
  ring(pistol, 0.041, 0.008, steel, 0, 0.025, -0.714);
  box(pistol, 0.11, 0.035, 0.055, darkMetal, 0, 0.145, -0.53);
  // Slide serrations
  for (let i = 0; i < 5; i++) box(pistol, 0.012, 0.052, 0.018, darkMetal, 0.092, 0.095, -0.43 + i * 0.045);
  // Trigger and guard
  box(pistol, 0.018, 0.075, 0.025, steel, 0, -0.095, -0.25, -0.22);
  box(pistol, 0.105, 0.018, 0.14, darkMetal, 0, -0.115, -0.23);
  addIronSights(pistol, -0.51, 0.09);
  pistol.position.set(0.34, -0.31, -0.48);
  camera.add(pistol);

  // PUMP SHOTGUN: walnut stock, long barrel, tubular magazine and ribbed pump grip.
  const shotgun = new THREE.Group();
  box(shotgun, 0.2, 0.17, 0.52, gunMetal, 0, 0.015, -0.19);
  box(shotgun, 0.19, 0.09, 0.23, steel, 0, 0.105, -0.2);
  tube(shotgun, 0.047, 1.18, darkMetal, 0, 0.045, -0.91, "z", 14);
  tube(shotgun, 0.034, 0.95, steel, 0, -0.09, -0.79, "z", 12);
  ring(shotgun, 0.052, 0.009, steel, 0, 0.045, -1.51);
  box(shotgun, 0.18, 0.17, 0.38, wood, 0, -0.105, -0.56);
  box(shotgun, 0.185, 0.2, 0.53, lightWood, 0, -0.13, 0.28, -0.08);
  box(shotgun, 0.16, 0.12, 0.22, darkMetal, 0, -0.02, 0.56);
  // Pump grooves and top rail
  for (let i = 0; i < 6; i++) box(shotgun, 0.19, 0.012, 0.018, darkMetal, 0, -0.018, -0.72 + i * 0.055);
  box(shotgun, 0.075, 0.035, 0.76, darkMetal, 0, 0.14, -0.68);
  addIronSights(shotgun, -1.36, 0.11);
  shotgun.position.set(0.4, -0.37, -0.72);
  camera.add(shotgun);

  // ASSAULT RIFLE: full-length handguard, separate gas tube, curved magazine and stock.
  const rifle = new THREE.Group();
  box(rifle, 0.2, 0.16, 0.59, gunMetal, 0, 0.015, -0.22);
  box(rifle, 0.19, 0.19, 0.42, polymer, 0, -0.015, -0.69);
  tube(rifle, 0.032, 1.02, darkMetal, 0, 0.035, -1.16, "z", 14);
  tube(rifle, 0.027, 0.75, steel, 0, 0.105, -1.0, "z", 12);
  ring(rifle, 0.038, 0.008, steel, 0, 0.035, -1.68);
  box(rifle, 0.17, 0.25, 0.19, polymer, 0, -0.21, -0.29, -0.12);
  box(rifle, 0.15, 0.27, 0.21, rubber, 0, -0.36, -0.32, -0.17);
  box(rifle, 0.17, 0.18, 0.42, polymer, 0, -0.1, 0.34, 0.02);
  box(rifle, 0.12, 0.22, 0.17, darkMetal, 0, -0.18, 0.02);
  // Magazine and rail details
  box(rifle, 0.13, 0.35, 0.2, darkMetal, 0, -0.34, -0.31, -0.12);
  box(rifle, 0.06, 0.1, 0.52, darkMetal, 0, 0.145, -0.65);
  for (let i = 0; i < 7; i++) {
    box(rifle, 0.012, 0.045, 0.055, darkMetal, 0.091, -0.015, -0.92 + i * 0.085);
    box(rifle, 0.012, 0.045, 0.055, darkMetal, -0.091, -0.015, -0.92 + i * 0.085);
  }
  addIronSights(rifle, -1.4, 0.13);
  box(rifle, 0.09, 0.09, 0.18, darkMetal, 0, 0.23, -0.47);
  rifle.position.set(0.39, -0.37, -0.78);
  camera.add(rifle);

  // COMPACT SMG: short receiver, ventilated shroud, forward magazine and folding stock.
  const smg = new THREE.Group();
  box(smg, 0.19, 0.16, 0.43, gunMetal, 0, 0.015, -0.23);
  box(smg, 0.2, 0.18, 0.28, polymer, 0, -0.005, -0.53);
  tube(smg, 0.039, 0.55, darkMetal, 0, 0.035, -0.83, "z", 12);
  tube(smg, 0.055, 0.18, steel, 0, 0.035, -1.18, "z", 12);
  ring(smg, 0.057, 0.009, darkMetal, 0, 0.035, -1.28);
  box(smg, 0.13, 0.31, 0.18, darkMetal, 0, -0.26, -0.43, -0.18);
  box(smg, 0.13, 0.22, 0.15, polymer, 0, -0.18, -0.12, -0.18);
  box(smg, 0.12, 0.2, 0.25, rubber, 0, -0.1, 0.25);
  box(smg, 0.06, 0.035, 0.4, darkMetal, 0, 0.12, -0.55);
  for (let i = 0; i < 5; i++) box(smg, 0.012, 0.06, 0.07, steel, 0.102, 0, -0.62 + i * 0.07);
  addIronSights(smg, -0.97, 0.1);
  smg.position.set(0.39, -0.37, -0.68);
  camera.add(smg);

  // HEAVY REVOLVER: exposed cylinder, long vented barrel, hammer and shaped grip.
  const revolver = new THREE.Group();
  box(revolver, 0.19, 0.16, 0.37, gunMetal, 0, 0.015, -0.22);
  tube(revolver, 0.087, 0.2, darkMetal, 0, -0.005, -0.22, "z", 12);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    tube(revolver, 0.018, 0.13, steel, Math.cos(a) * 0.052, -0.005 + Math.sin(a) * 0.052, -0.34, "z", 6);
  }
  box(revolver, 0.095, 0.1, 0.37, darkMetal, 0, 0.055, -0.58);
  tube(revolver, 0.038, 0.52, darkMetal, 0, 0.045, -0.62, "z", 12);
  ring(revolver, 0.043, 0.009, steel, 0, 0.045, -0.89);
  box(revolver, 0.13, 0.25, 0.16, wood, 0, -0.16, -0.04, -0.2);
  box(revolver, 0.035, 0.12, 0.045, steel, 0, 0.14, 0.015, 0.12);
  box(revolver, 0.018, 0.075, 0.025, steel, 0, -0.08, -0.25, -0.25);
  addIronSights(revolver, -0.79, 0.09);
  revolver.position.set(0.35, -0.32, -0.5);
  camera.add(revolver);

  // SCOUT SNIPER: long heavy barrel, optical scope, adjustable stock and bipod.
  const sniper = new THREE.Group();
  box(sniper, 0.19, 0.16, 0.79, gunMetal, 0, 0.015, -0.28);
  box(sniper, 0.16, 0.18, 0.42, polymer, 0, -0.02, -0.72);
  tube(sniper, 0.035, 1.45, darkMetal, 0, 0.045, -1.34, "z", 14);
  tube(sniper, 0.052, 0.2, steel, 0, 0.045, -2.12, "z", 14);
  ring(sniper, 0.055, 0.009, darkMetal, 0, 0.045, -2.23);
  box(sniper, 0.17, 0.18, 0.5, polymer, 0, -0.09, 0.37, 0.02);
  box(sniper, 0.18, 0.13, 0.26, rubber, 0, -0.13, 0.7, 0.08);
  box(sniper, 0.13, 0.23, 0.16, darkMetal, 0, -0.18, -0.06);
  tube(sniper, 0.07, 0.5, darkMetal, 0, 0.17, -0.38, "z", 12);
  tube(sniper, 0.087, 0.045, steel, 0, 0.17, -0.64, "z", 12);
  tube(sniper, 0.087, 0.045, steel, 0, 0.17, -0.12, "z", 12);
  tube(sniper, 0.061, 0.025, glass, 0, 0.17, -0.65, "z", 12);
  // Folded bipod legs
  box(sniper, 0.035, 0.38, 0.035, darkMetal, -0.18, -0.27, -1.05, 0.18);
  box(sniper, 0.035, 0.38, 0.035, darkMetal, 0.18, -0.27, -1.05, -0.18);
  addIronSights(sniper, -1.92, 0.1);
  sniper.position.set(0.4, -0.37, -0.94);
  camera.add(sniper);

  // BASEBALL BAT: tapered hardwood barrel, layered grip tape and metal end cap.
  const bat = new THREE.Group();
  const batWood = material(0x936138, 0.84, 0.02);
  const batDarkWood = material(0x5b3a25, 0.92, 0);
  const gripTape = material(0x161a1a, 0.98, 0);
  const batBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.031, 1.08, 16), batWood);
  batBody.position.set(0, 0.58, 0);
  bat.add(batBody);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.28, 12), batDarkWood);
  handle.position.set(0, 0.08, 0);
  bat.add(handle);
  for (let i = 0; i < 6; i++) {
    const tape = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.006, 5, 12), gripTape);
    tape.position.set(0, 0.015 + i * 0.043, 0);
    bat.add(tape);
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.045, 12), darkMetal);
  cap.position.set(0, -0.045, 0);
  bat.add(cap);
  const barrelBand = new THREE.Mesh(new THREE.TorusGeometry(0.067, 0.008, 6, 16), lightWood);
  barrelBand.position.set(0, 1.0, 0);
  bat.add(barrelBand);
  bat.position.set(0.47, -0.36, -0.79);
  bat.rotation.set(-0.12, 0.08, -0.72);
  camera.add(bat);

  const muzzle = new THREE.PointLight(0xffc078, 0, 5, 2);
  muzzle.position.set(0.34, -0.17, -1.1);
  camera.add(muzzle);

  const flashlight = new THREE.SpotLight(0xe1e8df, 34, 44, Math.PI / 7, 0.45, 1.2);
  flashlight.position.set(0.12, -0.08, -0.18);
  flashlight.target.position.set(0, 0, -18);
  camera.add(flashlight);
  camera.add(flashlight.target);

  return { pistol, shotgun, bat, rifle, smg, revolver, sniper, muzzle, flashlight };
}
const models = createWeaponModels();
const weaponAttachmentVisuals = {};
for (const name of ["pistol", "shotgun", "revolver", "rifle", "smg", "sniper"]) {
  const model = models[name];
  const optic = new THREE.Group();
  const opticBase = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.22), material(0x14191a, 0.38, 0.68));
  opticBase.position.y = 0.01;
  optic.add(opticBase);
  const opticBody = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.12, 0.13), material(0x20282a, 0.35, 0.7));
  opticBody.position.y = 0.085;
  optic.add(opticBody);
  const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, 0.018), new THREE.MeshStandardMaterial({ color: 0x547d7b, emissive: 0x193a37, emissiveIntensity: 0.22, metalness: 0.48, roughness: 0.22 }));
  opticLens.position.set(0, 0.09, -0.072);
  optic.add(opticLens);
  optic.position.set(0, 0.185, -0.48);
  model.add(optic);

  const grip = new THREE.Group();
  const gripBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.25, 0.22), material(0x1b2222, 0.92));
  gripBody.position.set(0, -0.155, -0.76);
  grip.add(gripBody);
  for (let i = 0; i < 4; i++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.018, 0.225), material(0x313a39, 0.96));
    rib.position.set(0, -0.24 + i * 0.052, -0.76);
    grip.add(rib);
  }
  model.add(grip);

  const mountedLight = new THREE.Group();
  const lightBody = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.28, 12), material(0x171e20, 0.35, 0.7));
  lightBody.rotation.x = Math.PI / 2;
  lightBody.position.set(0.17, -0.06, -0.82);
  mountedLight.add(lightBody);
  const lightLens = new THREE.Mesh(new THREE.CircleGeometry(0.038, 12), new THREE.MeshBasicMaterial({ color: 0xdcebdc }));
  lightLens.position.set(0.17, -0.06, -0.965);
  mountedLight.add(lightLens);
  model.add(mountedLight);
  weaponAttachmentVisuals[name] = { optic, grip, flashlight: mountedLight };
}
function updateWeaponAttachments() {
  for (const groupSet of Object.values(weaponAttachmentVisuals)) {
    groupSet.optic.visible = weaponEquipment.optic;
    groupSet.grip.visible = weaponEquipment.grip;
    groupSet.flashlight.visible = weaponEquipment.flashlight && flashlightOn;
  }
  models.flashlight.visible = flashlightOn;
}
updateWeaponAttachments();
models.shotgun.visible = false;
models.bat.visible = false;
models.rifle.visible = false;
models.smg.visible = false;
models.revolver.visible = false;
models.sniper.visible = false;

function setWeapon(name, quiet = false) {
  if (!weapons[name]) return;
  if (isReloading && name !== currentWeapon) {
    if (!quiet) showMessage("FINISH RELOADING FIRST", 0.9);
    return;
  }
  if (!ownedWeapons.has(name)) {
    if (!quiet) showMessage("WEAPON LOCKED // VISIT THE SHOP");
    return;
  }
  currentWeapon = name;
  for (const modelName of ["pistol", "shotgun", "bat", "rifle", "smg", "revolver", "sniper"]) {
    models[modelName].visible = modelName === name;
  }
  updateWeaponHUD();
  if (!quiet) showMessage(weapons[name].name);
}

function updateWeaponHUD() {
  const gun = weapons[currentWeapon];
  $("weaponName").textContent = gun.name;
  $("weaponMode").textContent = gun.mode;
  if (currentWeapon === "bat") {
    $("ammo").classList.add("hidden");
  } else {
    $("ammo").classList.remove("hidden");
    $("currentAmmo").textContent = gun.ammo;
    $("reserveAmmo").textContent = gun.reserve;
  }
}

const shopCatalog = [
  { id: "buy_revolver", title: "HEAVY REVOLVER", detail: "High damage · 6-round cylinder", cost: 260, type: "weapon", weapon: "revolver" },
  { id: "buy_rifle", title: "ASSAULT RIFLE", detail: "Balanced automatic fire · 30 rounds", cost: 390, type: "weapon", weapon: "rifle" },
  { id: "buy_smg", title: "COMPACT SMG", detail: "Fast fire rate · 36-round magazine", cost: 460, type: "weapon", weapon: "smg" },
  { id: "buy_sniper", title: "SCOUT SNIPER", detail: "Precision weapon · 5-round magazine", cost: 650, type: "weapon", weapon: "sniper" },
  { id: "ammo_pistol", title: "PISTOL AMMO", detail: "+36 reserve rounds", cost: 35, type: "ammo", weapon: "pistol", amount: 36 },
  { id: "ammo_shotgun", title: "SHOTGUN SHELLS", detail: "+12 reserve shells", cost: 55, type: "ammo", weapon: "shotgun", amount: 12 },
  { id: "ammo_revolver", title: "REVOLVER AMMO", detail: "+18 reserve rounds", cost: 45, type: "ammo", weapon: "revolver", amount: 18 },
  { id: "ammo_rifle", title: "RIFLE AMMO", detail: "+60 reserve rounds", cost: 65, type: "ammo", weapon: "rifle", amount: 60 },
  { id: "ammo_smg", title: "SMG AMMO", detail: "+72 reserve rounds", cost: 60, type: "ammo", weapon: "smg", amount: 72 },
  { id: "ammo_sniper", title: "SNIPER AMMO", detail: "+10 reserve rounds", cost: 85, type: "ammo", weapon: "sniper", amount: 10 },
  { id: "field_medkit", title: "FIELD MEDKIT", detail: "Restore up to 55 health", cost: 80, type: "heal", amount: 55 }
];

function renderShop() {
  $("shopMoney").textContent = "$" + money;
  const list = $("shopItems");
  list.replaceChildren();
  for (const item of shopCatalog) {
    const owned = item.type === "weapon" && ownedWeapons.has(item.weapon);
    const card = document.createElement("article");
    card.className = "shop-card";
    const title = document.createElement("strong");
    title.textContent = item.title;
    const detail = document.createElement("span");
    detail.textContent = item.detail;
    const buy = document.createElement("button");
    buy.type = "button";
    buy.dataset.shopItem = item.id;
    buy.disabled = owned || money < item.cost;
    buy.textContent = owned ? "OWNED" : "$" + item.cost + " // BUY";
    card.append(title, detail, buy);
    list.append(card);
  }
}

function openShop() {
  if (state !== "playing" || currentMode !== "survive") return;
  state = "shop";
  isFiring = false;
  isSprinting = false;
  playLoop("walkSound", false);
  playLoop("runSound", false);
  if (document.pointerLockElement) document.exitPointerLock();
  renderShop();
  $("shopScreen").classList.remove("hidden");
  updateHUD();
}

function closeShop() {
  if (state !== "shop") return;
  $("shopScreen").classList.add("hidden");
  state = "playing";
  const bg = $("bgMusic");
  if (bg) bg.play().catch(() => {});
  if (!isTouch && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  updateHUD();
}

function buyShopItem(id) {
  if (state !== "shop") return;
  const item = shopCatalog.find(entry => entry.id === id);
  if (!item) return;
  if (item.type === "weapon" && ownedWeapons.has(item.weapon)) {
    showMessage("ALREADY OWNED", 1);
    return;
  }
  if (money < item.cost) {
    showMessage("NOT ENOUGH CASH", 1.1);
    return;
  }
  if (item.type === "heal" && player.health >= 100) {
    showMessage("HEALTH ALREADY FULL", 1.1);
    return;
  }
  if (item.type === "ammo" && !ownedWeapons.has(item.weapon)) {
    showMessage("BUY THE WEAPON FIRST", 1.1);
    return;
  }

  money -= item.cost;
  if (item.type === "weapon") {
    ownedWeapons.add(item.weapon);
    setWeapon(item.weapon, true);
    showMessage(item.title + " UNLOCKED", 1.3);
  } else if (item.type === "ammo") {
    const gun = weapons[item.weapon];
    const cap = item.weapon === "pistol" ? 180 : item.weapon === "shotgun" ? 90 : item.weapon === "smg" ? 216 : item.weapon === "rifle" ? 180 : item.weapon === "sniper" ? 60 : 72;
    gun.reserve = Math.min(cap, gun.reserve + item.amount);
    showMessage(item.title + " RESTOCKED", 1.2);
  } else if (item.type === "heal") {
    const restored = Math.min(item.amount, 100 - player.health);
    player.health += restored;
    showMessage("HEALTH RESTORED +" + restored, 1.2);
  }
  updateHUD();
  updateWeaponHUD();
  renderShop();
  playSound(item.type === "heal" ? "healSound" : "ammoSound", 460, 0.08, "sine", 0.025);
}

function initAudio() {
  if (audioContext) {
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
    return;
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (AudioCtx) {
    try { audioContext = new AudioCtx(); } catch (error) { audioContext = null; }
  }
}

function tone(frequency = 180, duration = 0.08, type = "triangle", volume = 0.035, slide = 0) {
  if (!audioContext) return;
  try {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, frequency + slide), audioContext.currentTime + duration);
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {}
}

function getSoundPool(id) {
  if (audioPools.has(id)) return audioPools.get(id);
  const sourceElement = $(id);
  if (!sourceElement) return [];
  const sourceNode = sourceElement.querySelector("source[src]");
  const source = sourceElement.currentSrc || sourceElement.getAttribute("src") || (sourceNode ? sourceNode.getAttribute("src") : "");
  if (!source) return [];
  const pool = [];
  const poolSize = ["rifleSound", "hitSound", "batHitSound"].includes(id) ? 8 : 4;
  for (let i = 0; i < poolSize; i++) {
    const audio = new Audio(source);
    audio.preload = "auto";
    audio.volume = audioVolumes[id] ?? 0.75;
    audio._lastPlayedAt = 0;
    audio.load();
    pool.push(audio);
  }
  audioPools.set(id, pool);
  return pool;
}

function playSound(id, fallbackFrequency = 180, duration = 0.08, type = "triangle", volume = 0.035) {
  const pool = getSoundPool(id);
  if (pool.length) {
    let audio = pool.find(item => item.paused || item.ended);
    if (!audio) audio = pool.reduce((oldest, item) => item._lastPlayedAt < oldest._lastPlayedAt ? item : oldest, pool[0]);
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = audioVolumes[id] ?? 0.75;
      audio._lastPlayedAt = performance.now();
      const promise = audio.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => tone(fallbackFrequency, duration, type, volume));
      }
      return;
    } catch (error) {
      tone(fallbackFrequency, duration, type, volume);
      return;
    }
  }
  tone(fallbackFrequency, duration, type, volume);
}
function playLoop(id, shouldPlay, volume = 0.4) {
  const audio = $(id);
  if (!audio || audio.error) return;
  audio.volume = volume;
  if (shouldPlay) {
    if (audio.paused) audio.play().catch(() => {});
  } else if (!audio.paused) {
    audio.pause();
    audio.currentTime = 0;
  }
}

function showMessage(text, duration = 1.7) {
  const element = $("message");
  element.textContent = text;
  element.classList.add("show");
  messageTimer = duration;
}

function showHitMarker() {
  $("hitMarker").classList.add("show");
  hitMarkerTimer = 0.12;
}

function inventoryUsed() {
  return Object.values(survivalInventory).reduce((sum, value) => sum + Math.max(0, value), 0);
}

function inventoryCapacity() {
  return backpackCapacities[backpackLevel] || backpackCapacities[0];
}

function addInventoryItem(item, amount = 1) {
  if (!(item in survivalInventory) || amount <= 0) return false;
  if (inventoryUsed() + amount > inventoryCapacity()) return false;
  survivalInventory[item] += amount;
  return true;
}

function setInventoryNotice(message) {
  const notice = $("inventoryNotice");
  if (notice) notice.textContent = message;
}

function renderSurvivalPanel() {
  const itemNames = {
    food: "FOOD RATIONS", water: "WATER BOTTLES", wood: "WOOD", scrap: "SCRAP METAL",
    cloth: "CLOTH", medicine: "MEDICINE", gunpowder: "GUNPOWDER", electronics: "ELECTRONICS",
    bandage: "BANDAGES", medkit: "MEDKITS"
  };
  $("backpackCapacityText").textContent = inventoryUsed() + " / " + inventoryCapacity() + " ITEMS";
  $("backpackNameText").textContent = backpackNames[backpackLevel] + " // STORAGE CAPACITY " + inventoryCapacity();
  $("inventoryItems").innerHTML = Object.entries(itemNames).map(([key, label]) =>
    `<div class="inventory-item"><span>${label}</span><strong>${survivalInventory[key]}</strong></div>`
  ).join("");

  const recipes = [
    { id: "bandage", title: "BANDAGE", detail: "Cloth x3 · restores 20 health", cost: { cloth: 3 } },
    { id: "medkit", title: "FIELD MEDKIT", detail: "Cloth x2 + medicine x1 · restores 45 health", cost: { cloth: 2, medicine: 1 } },
    { id: "ammo", title: "AMMO RESTOCK", detail: "Scrap x3 + gunpowder x2 · supplies owned guns", cost: { scrap: 3, gunpowder: 2 } },
    { id: "backpack", title: "BACKPACK UPGRADE", detail: backpackLevel === 0 ? "Cloth x3 + scrap x4 · capacity 22" : backpackLevel === 1 ? "Cloth x5 + scrap x6 + electronics x1 · capacity 34" : "Maximum storage reached", cost: backpackLevel === 0 ? { cloth: 3, scrap: 4 } : { cloth: 5, scrap: 6, electronics: 1 } }
  ];
  $("craftingItems").innerHTML = recipes.map(recipe => {
    const ready = Object.entries(recipe.cost).every(([key, amount]) => survivalInventory[key] >= amount);
    const locked = recipe.id === "backpack" && backpackLevel >= 2;
    return `<div class="shop-card"><strong>${recipe.title}</strong><span>${recipe.detail}</span><button type="button" data-craft="${recipe.id}" ${(!ready || locked) ? "disabled" : ""}>${locked ? "MAX LEVEL" : "CRAFT"}</button></div>`;
  }).join("");

  const attachments = [
    { id: "optic", title: "RED-DOT OPTIC", detail: "Scrap x3 + electronics x1 · improves shot spread" },
    { id: "grip", title: "STABILITY GRIP", detail: "Scrap x2 + cloth x2 · reduces recoil" },
    { id: "flashlight", title: "WEAPON LIGHT", detail: "Scrap x2 + electronics x2 · visible mounted light" }
  ];
  $("attachmentItems").innerHTML = attachments.map(item => {
    const owned = weaponAttachmentOwned[item.id];
    const equipped = weaponEquipment[item.id];
    const costs = item.id === "optic" ? { scrap: 3, electronics: 1 } : item.id === "grip" ? { scrap: 2, cloth: 2 } : { scrap: 2, electronics: 2 };
    const ready = Object.entries(costs).every(([key, amount]) => survivalInventory[key] >= amount);
    const button = owned
      ? `<button type="button" data-attach="${item.id}">${equipped ? "UNEQUIP" : "EQUIP"}</button>`
      : `<button type="button" data-craft="${item.id}" ${ready ? "" : "disabled"}>CRAFT</button>`;
    return `<div class="shop-card"><strong>${item.title}</strong><span>${item.detail}${owned ? (equipped ? " · EQUIPPED" : " · OWNED") : ""}</span>${button}</div>`;
  }).join("");

  for (const button of document.querySelectorAll("[data-use]")) {
    const key = button.dataset.use;
    button.disabled = !survivalInventory[key] || (key === "food" && player.hunger >= 99) || (key === "water" && player.thirst >= 99) || ((key === "bandage" || key === "medkit") && player.health >= 99.5);
  }
}

function openInventory() {
  if (state !== "playing" || currentMode !== "survival") return;
  renderSurvivalPanel();
  state = "inventory";
  $("inventoryScreen").classList.remove("hidden");
  isFiring = false;
  if (document.pointerLockElement) document.exitPointerLock();
}

function closeInventory() {
  if (state !== "inventory") return;
  $("inventoryScreen").classList.add("hidden");
  state = "playing";
  updateHUD();
  if (!isTouch && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
}

function useInventoryItem(item) {
  if (state !== "inventory" || currentMode !== "survival") return;
  if (!survivalInventory[item]) {
    setInventoryNotice("YOU DO NOT HAVE THAT ITEM.");
    return;
  }
  if (item === "food") {
    if (player.hunger >= 99) return setInventoryNotice("HUNGER IS ALREADY FULL.");
    survivalInventory.food--;
    player.hunger = Math.min(100, player.hunger + 36);
    setInventoryNotice("FOOD RATION USED // HUNGER RESTORED.");
  } else if (item === "water") {
    if (player.thirst >= 99) return setInventoryNotice("THIRST IS ALREADY FULL.");
    survivalInventory.water--;
    player.thirst = Math.min(100, player.thirst + 42);
    setInventoryNotice("WATER BOTTLE USED // THIRST RESTORED.");
  } else if (item === "bandage") {
    if (player.health >= 99.5) return setInventoryNotice("HEALTH IS ALREADY FULL.");
    survivalInventory.bandage--;
    player.health = Math.min(100, player.health + 20);
    setInventoryNotice("BANDAGE USED // +20 HEALTH.");
    playSound("healSound", 490, 0.12, "sine", 0.03);
  } else if (item === "medkit") {
    if (player.health >= 99.5) return setInventoryNotice("HEALTH IS ALREADY FULL.");
    survivalInventory.medkit--;
    player.health = Math.min(100, player.health + 45);
    setInventoryNotice("MEDKIT USED // +45 HEALTH.");
    playSound("healSound", 530, 0.14, "sine", 0.04);
  }
  updateHUD();
  renderSurvivalPanel();
}

function craftItem(id) {
  if (state !== "inventory" || currentMode !== "survival") return;
  const recipes = {
    bandage: { cost: { cloth: 3 } },
    medkit: { cost: { cloth: 2, medicine: 1 } },
    ammo: { cost: { scrap: 3, gunpowder: 2 } },
    optic: { cost: { scrap: 3, electronics: 1 } },
    grip: { cost: { scrap: 2, cloth: 2 } },
    flashlight: { cost: { scrap: 2, electronics: 2 } }
  };
  if (id === "backpack") {
    if (backpackLevel >= 2) return setInventoryNotice("YOUR BACKPACK IS ALREADY AT MAXIMUM CAPACITY.");
    const cost = backpackLevel === 0 ? { cloth: 3, scrap: 4 } : { cloth: 5, scrap: 6, electronics: 1 };
    for (const [key, amount] of Object.entries(cost)) if (survivalInventory[key] < amount) return setInventoryNotice("NOT ENOUGH MATERIALS FOR THIS UPGRADE.");
    for (const [key, amount] of Object.entries(cost)) survivalInventory[key] -= amount;
    backpackLevel++;
    setInventoryNotice(backpackNames[backpackLevel] + " UNLOCKED // CAPACITY INCREASED.");
    renderSurvivalPanel();
    updateHUD();
    return;
  }
  const recipe = recipes[id];
  if (!recipe) return;
  for (const [key, amount] of Object.entries(recipe.cost)) if (survivalInventory[key] < amount) return setInventoryNotice("NOT ENOUGH MATERIALS.");
  if (id === "bandage" || id === "medkit") {
    const recipeWeight = Object.values(recipe.cost).reduce((sum, amount) => sum + amount, 0);
    const resultingWeight = inventoryUsed() - recipeWeight + 1;
    if (resultingWeight > inventoryCapacity()) return setInventoryNotice("BACKPACK FULL. USE OR DROP ITEMS FIRST.");
  }
  for (const [key, amount] of Object.entries(recipe.cost)) survivalInventory[key] -= amount;
  if (id === "bandage" || id === "medkit") {
    survivalInventory[id]++;
    setInventoryNotice(id.toUpperCase() + " CRAFTED.");
  } else if (id === "ammo") {
    const hasRoom = [...ownedWeapons].some(name => name !== "bat" && weapons[name].reserve < weapons[name].magazine * 8);
    if (!hasRoom) {
      for (const [key, amount] of Object.entries(recipe.cost)) survivalInventory[key] += amount;
      setInventoryNotice("AMMO RESERVES ARE ALREADY FULL.");
      renderSurvivalPanel();
      return;
    }
    let added = 0;
    for (const name of ownedWeapons) {
      if (name === "bat") continue;
      const gun = weapons[name];
      const amount = gun.magazine * 2;
      const cap = gun.magazine * 8;
      const before = gun.reserve;
      gun.reserve = Math.min(cap, gun.reserve + amount);
      added += gun.reserve - before;
    }
    updateWeaponHUD();
    setInventoryNotice(added > 0 ? "AMMO RESTOCKED // +" + added + " RESERVE ROUNDS." : "AMMO RESERVES ARE ALREADY FULL.");
  } else {
    weaponAttachmentOwned[id] = true;
    weaponEquipment[id] = true;
    updateWeaponAttachments();
    setInventoryNotice(id.toUpperCase() + " ATTACHMENT CRAFTED AND EQUIPPED.");
  }
  renderSurvivalPanel();
  updateHUD();
}

function toggleWeaponAttachment(id) {
  if (!(id in weaponAttachmentOwned) || !weaponAttachmentOwned[id]) return;
  weaponEquipment[id] = !weaponEquipment[id];
  updateWeaponAttachments();
  setInventoryNotice(id.toUpperCase() + (weaponEquipment[id] ? " EQUIPPED." : " UNEQUIPPED."));
  renderSurvivalPanel();
}

function inspectWeapon() {
  if (state !== "playing" || isReloading) return;
  inspectTimer = 1.15;
  showMessage("WEAPON INSPECTION", 0.85);
}

function updateSurvivalNeeds(delta) {
  if (currentMode !== "survival" || state !== "playing") return;
  player.hunger = Math.max(0, player.hunger - 0.055 * delta);
  player.thirst = Math.max(0, player.thirst - 0.092 * delta);
  let drain = 0;
  if (player.hunger <= 0) drain += 0.65;
  if (player.thirst <= 0) drain += 1.05;
  if (drain > 0) {
    player.health = Math.max(0, player.health - drain * delta);
    if (player.health <= 0) {
      updateHUD();
      endGame();
      return;
    }
  }
  const warningStage = player.thirst < 18 ? 2 : player.hunger < 18 ? 1 : 0;
  if (warningStage > needWarningStage) {
    needWarningStage = warningStage;
    if (warningStage === 2) showMessage("THIRST CRITICAL // FIND WATER", 1.8);
    else if (warningStage === 1) showMessage("HUNGER LOW // FIND FOOD", 1.8);
  }
  needsHudTimer -= delta;
  if (needsHudTimer <= 0) {
    needsHudTimer = 0.5;
    updateHUD();
  }
}

function spawnEventPickup(type) {
  for (let attempt = 0; attempt < 18; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 7 + Math.random() * 10;
    const x = camera.position.x + Math.cos(angle) * distance;
    const z = camera.position.z + Math.sin(angle) * distance;
    if (!updateCollision(x, z, 0.38)) {
      createPickup(x, z, type);
      return true;
    }
  }
  return false;
}

function updateWeatherEvents(delta) {
  if (state !== "playing") return;
  weatherTimer -= delta;
  if (weatherTimer <= 0) {
    const choices = ["clear", "rain", "fog", "storm"].filter(item => item !== weatherMode);
    weatherMode = choices[Math.floor(Math.random() * choices.length)];
    weatherTimer = 48 + Math.random() * 52;
    const labels = { clear: "SKIES CLEARING", rain: "RAIN MOVING IN", fog: "DENSE FOG ROLLING IN", storm: "THUNDERSTORM APPROACHING" };
    showMessage("WEATHER // " + labels[weatherMode], 2.2);
  }
  if (weatherMode === "storm" && lightningTimer <= 0 && Math.random() < delta * 0.085) {
    lightningTimer = 0.13 + Math.random() * 0.08;
    tone(54, 0.42, "sawtooth", 0.025, -16);
  }
  if (lightningTimer > 0) lightningTimer = Math.max(0, lightningTimer - delta);

  randomEventTimer -= delta;
  if (randomEventTimer <= 0) {
    randomEventTimer = 82 + Math.random() * 65;
    if (currentMode === "survive") {
      const supply = Math.random() < 0.58 ? "ammo" : "medkit";
      const placed = spawnEventPickup(supply);
      showMessage(placed ? "RANDOM EVENT // SUPPLY CACHE DROPPED NEARBY" : "RANDOM EVENT // SUPPLY SIGNAL DETECTED", 2.1);
    } else if (Math.random() < 0.54) {
      const loot = ["food", "water", "scrap", "cloth", "medicine", "gunpowder", "electronics"];
      let placed = 0;
      for (let i = 0; i < 3; i++) if (spawnEventPickup(loot[Math.floor(Math.random() * loot.length)])) placed++;
      showMessage(placed ? "RANDOM EVENT // SUPPLIES SPOTTED NEARBY" : "RANDOM EVENT // DISTANT SUPPLY SIGNAL", 2.1);
    } else {
      const amount = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < amount; i++) spawnZombieAtDistance(25, 36);
      playSound("hordeSound", 76, 0.5, "sawtooth", 0.034);
      showMessage("RANDOM EVENT // INFECTED HORDE NEARBY", 2.1);
    }
  }
}

function updateHUD() {
  const health = THREE.MathUtils.clamp(player.health, 0, 100);
  const stamina = THREE.MathUtils.clamp(player.stamina, 0, 100);
  $("healthFill").style.width = health + "%";
  $("healthText").textContent = Math.ceil(health);
  $("staminaFill").style.width = stamina + "%";
  $("staminaText").textContent = Math.ceil(stamina);
  $("counterLabel").textContent = currentMode === "survival" ? "MODE" : "WAVE";
  $("waveText").textContent = currentMode === "survival" ? "FREE" : wave;
  $("killsText").textContent = kills;
  $("moneyText").textContent = "$" + money;
  $("moneyPanel").classList.toggle("hidden", currentMode !== "survive");
  $("shopBtn").classList.toggle("hidden", currentMode !== "survive" || state === "menu" || state === "paused" || state === "gameover");
  const showNeeds = currentMode === "survival" && state !== "menu" && state !== "gameover";
  $("hungerBox").classList.toggle("hidden", !showNeeds);
  $("thirstBox").classList.toggle("hidden", !showNeeds);
  $("hungerFill").style.width = THREE.MathUtils.clamp(player.hunger, 0, 100) + "%";
  $("thirstFill").style.width = THREE.MathUtils.clamp(player.thirst, 0, 100) + "%";
  $("hungerText").textContent = Math.ceil(player.hunger);
  $("thirstText").textContent = Math.ceil(player.thirst);
  $("inventoryBtn").classList.toggle("hidden", currentMode !== "survival" || state !== "playing");
  updateBossHUD();
}

function updateBossHUD() {
  const boss = zombies.find((zombie) => zombie.boss && !zombie.dead);
  const panel = $("bossHud");
  if (!boss) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  $("bossName").textContent = "ALPHA BRUTE // WAVE " + wave;
  $("bossHealthText").textContent = Math.max(0, Math.ceil(boss.hp)) + " / " + boss.maxHp;
  $("bossHealthFill").style.width = (Math.max(0, boss.hp) / boss.maxHp * 100) + "%";
}

function updateCollision(x, z, radius = player.radius, feetY = player.feetY, bodyHeight = player.height) {
  if (currentMode === "survival") {
    if (x < -65 || x > 545 || z < -305 || z > 305) return true;
  } else if (x < -88 || x > 88 || z < -88 || z > 88) {
    return true;
  }
  for (const wall of colliders) {
    const verticalOverlap = feetY < wall.maxY && feetY + bodyHeight > wall.minY;
    if (!verticalOverlap) continue;
    const closestX = THREE.MathUtils.clamp(x, wall.x - wall.width/2, wall.x + wall.width/2);
    const closestZ = THREE.MathUtils.clamp(z, wall.z - wall.depth/2, wall.z + wall.depth/2);
    const dx = x - closestX;
    const dz = z - closestZ;
    if (dx*dx + dz*dz < radius*radius) return true;
  }
  return false;
}

function tryMove(x, z) {
  let moved = false;
  if (!updateCollision(x, camera.position.z)) {
    camera.position.x = x;
    moved = true;
  }
  if (!updateCollision(camera.position.x, z)) {
    camera.position.z = z;
    moved = true;
  }
  return moved;
}

function updateMovement(delta) {
  const forwardInput = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - joystick.y;
  const sideInput = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joystick.x;
  const moving = Math.abs(forwardInput) > 0.045 || Math.abs(sideInput) > 0.045;
  const sprinting = (isSprinting || keys.ShiftLeft || keys.ShiftRight) && moving && player.stamina > 0.5;
  const needsSpeedFactor = currentMode === "survival" && player.thirst <= 0 ? 0.86 : 1;
  const speed = (sprinting ? player.sprintSpeed : player.speed) * needsSpeedFactor;

  if (sprinting) player.stamina = Math.max(0, player.stamina - 26 * delta);
  else {
    const recoveryFactor = currentMode === "survival" && (player.hunger < 20 || player.thirst < 20) ? 0.55 : 1;
    player.stamina = Math.min(100, player.stamina + 17 * recoveryFactor * delta);
  }

  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  let dx = forwardX * forwardInput + rightX * sideInput;
  let dz = forwardZ * forwardInput + rightZ * sideInput;
  const length = Math.hypot(dx, dz);
  if (length > 1) { dx /= length; dz /= length; }

  const targetVX = moving ? dx * speed : 0;
  const targetVZ = moving ? dz * speed : 0;
  const response = moving ? (sprinting ? 13.5 : 11.5) : 8.5;
  player.velocityX = THREE.MathUtils.damp(player.velocityX, targetVX, response, delta);
  player.velocityZ = THREE.MathUtils.damp(player.velocityZ, targetVZ, response, delta);
  if (Math.abs(player.velocityX) < 0.015) player.velocityX = 0;
  if (Math.abs(player.velocityZ) < 0.015) player.velocityZ = 0;

  const nextX = camera.position.x + player.velocityX * delta;
  if (!updateCollision(nextX, camera.position.z)) camera.position.x = nextX;
  else player.velocityX = 0;
  const nextZ = camera.position.z + player.velocityZ * delta;
  if (!updateCollision(camera.position.x, nextZ)) camera.position.z = nextZ;
  else player.velocityZ = 0;

  const actualSpeed = Math.hypot(player.velocityX, player.velocityZ);
  const actuallyMoving = actualSpeed > 0.32;
  if (actuallyMoving && player.grounded) {
    player.bobPhase += delta * (sprinting ? 14.5 : 10.5);
    const bobStrength = sprinting ? 0.052 : 0.026;
    player.cameraBob = Math.sin(player.bobPhase) * bobStrength;
  } else {
    player.cameraBob = THREE.MathUtils.damp(player.cameraBob, 0, 10, delta);
  }

  playLoop("walkSound", actuallyMoving && !sprinting && state === "playing", 0.8);
  playLoop("runSound", actuallyMoving && sprinting && state === "playing", 1);
  if (actuallyMoving && player.grounded) {
    stepSoundTimer -= delta;
    if (stepSoundTimer <= 0) {
      if (!$('walkSound').getAttribute("src") || $('walkSound').error) tone(sprinting ? 95 : 72, 0.045, "triangle", 0.016);
      stepSoundTimer = sprinting ? 0.31 : 0.48;
    }
  } else stepSoundTimer = 0;

  camera.rotation.y = yaw;
  camera.rotation.x = pitch + cameraRecoil;
}
function updatePhysics(delta) {
  const surface = groundHeightAt(camera.position.x, camera.position.z, player.feetY, player.velocityY);
  if (player.grounded) {
    if (surface < player.feetY - 0.28) {
      player.grounded = false;
    } else {
      player.feetY = surface;
      player.velocityY = 0;
    }
  }
  if (!player.grounded) {
    player.velocityY -= 18 * delta;
    player.feetY += player.velocityY * delta;
    const landing = groundHeightAt(camera.position.x, camera.position.z, player.feetY, player.velocityY);
    if (player.feetY <= landing) {
      player.feetY = landing;
      player.velocityY = 0;
      player.grounded = true;
    }
  }
  camera.position.y = player.feetY + player.height + player.cameraBob;
}

function jump() {
  if (state !== "playing" || !player.grounded) return;
  player.velocityY = 6.5;
  player.grounded = false;
  tone(115, 0.08, "triangle", 0.025, 35);
}

function chooseZombieType() {
  const progress = currentMode === "survive" ? Math.max(1, wave) : 6;
  const roll = Math.random();
  if (progress >= 3 && roll < 0.075) return "screamer";
  if (progress >= 5 && roll < 0.19) return "armored";
  if (progress >= 3 && roll < 0.31) return "brute";
  if (roll < 0.45) return "runner";
  if (roll < 0.52) return "crawler";
  return "walker";
}

const zombieOrganicGeometry = new THREE.SphereGeometry(1, 14, 12);

function createZombie(x, z, kind = chooseZombieType()) {
  const variants = {
    walker:  { hp: 1, speed: 1, damage: 1, reward: 15, scale: [1, 1, 1], cloth: [0x292f2e, 0x343331, 0x303b3e] },
    runner:  { hp: 0.72, speed: 1.72, damage: 0.82, reward: 20, scale: [0.9, 0.96, 0.9], cloth: [0x3a302d, 0x34383a, 0x3f3931] },
    brute:   { hp: 2.45, speed: 0.68, damage: 1.65, reward: 38, scale: [1.34, 1.22, 1.34], cloth: [0x302b29, 0x3b302d] },
    crawler: { hp: 0.82, speed: 1.18, damage: 1.08, reward: 22, scale: [1.12, 1, 1.12], cloth: [0x303b36, 0x3d3731] },
    armored: { hp: 1.9, speed: 0.88, damage: 1.25, reward: 42, scale: [1.08, 1.08, 1.08], cloth: [0x292f32, 0x343a3a] },
    screamer: { hp: 1.18, speed: 0.96, damage: 0.92, reward: 32, scale: [1.02, 1.02, 1.02], cloth: [0x3d3731, 0x353d3c] },
    boss:    { hp: 8.5, speed: 0.88, damage: 2.15, reward: 280, scale: [1.8, 1.75, 1.8], cloth: [0x262729] }
  };
  const stats = variants[kind] || variants.walker;
  const group = new THREE.Group();
  const skinColors = kind === "boss" ? [0x555b55] : [0x6c7970, 0x68736a, 0x7c7766, 0x596b62];
  const skin = material(skinColors[Math.floor(Math.random() * skinColors.length)], 0.96);
  const cloth = material(stats.cloth[Math.floor(Math.random() * stats.cloth.length)], 0.98);
  const clothLight = material(kind === "boss" ? 0x383b39 : 0x45483f, 0.98);
  const dark = material(0x1d2423, 0.96);
  const socketMat = material(0x202423, 0.98);
  const mouthMat = material(0x211b19, 1);
  const boneMat = material(0xb0a88f, 0.92);
  const eyeMat = new THREE.MeshStandardMaterial({
    color: kind === "boss" ? 0xff4a32 : kind === "runner" ? 0xffa05c : 0xe65a49,
    emissive: kind === "boss" ? 0x9e130c : 0x6e160e,
    emissiveIntensity: 0.8,
    roughness: 0.38
  });
  const armorMat = material(kind === "boss" ? 0x262c2d : 0x46504e, 0.52, 0.5);
  const armPivots = [];
  const legPivots = [];
  let torso;
  let head;

  const soft = (parent, mat, pos, size, cast = false) => {
    const mesh = new THREE.Mesh(zombieOrganicGeometry, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(size[0], size[1], size[2]);
    mesh.castShadow = cast;
    mesh.receiveShadow = cast;
    parent.add(mesh);
    return mesh;
  };

  const addHand = (parent, handMat, zOffset = 0.06) => {
    soft(parent, handMat, [0, -0.82, zOffset], [0.12, 0.15, 0.085]);
    for (let finger = 0; finger < 4; finger++) {
      soft(parent, handMat, [(finger - 1.5) * 0.052, -0.94, zOffset + 0.025], [0.027, 0.075, 0.035]);
    }
    soft(parent, handMat, [0.12, -0.84, zOffset + 0.015], [0.045, 0.085, 0.04]);
  };

  const addFace = (headY, headZ, headSize, isBoss = false) => {
    const eyeY = headY + 0.015;
    const frontZ = headZ + headSize[2] * 0.87;
    for (const side of [-1, 1]) {
      soft(group, socketMat, [side * headSize[0] * 0.43, eyeY, frontZ], [0.064, 0.074, 0.028]);
      soft(group, eyeMat, [side * headSize[0] * 0.43, eyeY, frontZ + 0.022], [isBoss ? 0.036 : 0.027, isBoss ? 0.04 : 0.031, 0.025]);
      soft(group, dark, [side * headSize[0] * 0.45, headY + headSize[1] * 0.26, frontZ - 0.005], [0.085, 0.036, 0.045]);
      soft(group, skin, [side * headSize[0] * 1.02, headY - 0.015, headZ], [0.065, 0.095, 0.075]);
    }
    soft(group, skin, [0, headY - 0.10, headZ + headSize[2] * 0.9], [0.07, 0.075, 0.085]);
    soft(group, mouthMat, [0, headY - headSize[1] * 0.49, frontZ + 0.01], [0.12, 0.045, 0.025]);
    soft(group, skin, [0, headY - headSize[1] * 0.61, headZ + 0.015], [headSize[0] * 0.69, 0.09, headSize[2] * 0.58]);
    for (const side of [-1, 1]) {
      soft(group, boneMat, [side * 0.045, headY - headSize[1] * 0.50, frontZ + 0.028], [0.025, 0.013, 0.01]);
    }
  };

  if (kind === "crawler") {
    torso = soft(group, cloth, [0, 0.48, -0.06], [0.42, 0.25, 0.60], true);
    torso.rotation.x = -0.08;
    soft(group, clothLight, [0, 0.43, -0.34], [0.34, 0.21, 0.33], true);
    soft(group, cloth, [0, 0.63, 0.20], [0.34, 0.20, 0.34], true);
    soft(group, skin, [0, 0.57, 0.57], [0.23, 0.20, 0.27], true);
    head = group.children[group.children.length - 1];
    addFace(0.58, 0.57, [0.23, 0.20, 0.27]);
    for (const side of [-1, 1]) {
      const frontArm = new THREE.Group();
      frontArm.position.set(side * 0.30, 0.40, 0.23);
      soft(frontArm, cloth, [0, -0.08, 0.14], [0.14, 0.16, 0.23]);
      soft(frontArm, skin, [0, -0.20, 0.37], [0.115, 0.12, 0.23]);
      soft(frontArm, skin, [0, -0.25, 0.56], [0.14, 0.08, 0.15]);
      group.add(frontArm);
      armPivots.push(frontArm);

      const rearLeg = new THREE.Group();
      rearLeg.position.set(side * 0.22, 0.40, -0.34);
      soft(rearLeg, cloth, [0, -0.04, -0.10], [0.15, 0.14, 0.22]);
      soft(rearLeg, skin, [0, -0.17, -0.28], [0.11, 0.10, 0.20]);
      soft(rearLeg, dark, [0, -0.22, -0.43], [0.14, 0.075, 0.17]);
      group.add(rearLeg);
      legPivots.push(rearLeg);
    }
    soft(group, clothLight, [-0.18, 0.60, -0.28], [0.07, 0.11, 0.24]).rotation.z = -0.22;
    soft(group, dark, [0.18, 0.57, -0.22], [0.06, 0.08, 0.18]).rotation.z = 0.24;
  } else {
    const broad = kind === "brute" || kind === "boss" ? 1.28 : kind === "armored" ? 1.10 : 1;
    const headSize = kind === "boss" ? [0.31, 0.34, 0.28] : [0.25, 0.30, 0.24];
    const headY = kind === "boss" ? 2.00 : 1.91;

    soft(group, dark, [0, 0.88, -0.015], [0.34 * broad, 0.22, 0.25], true);
    soft(group, cloth, [0, 1.13, 0], [0.36 * broad, 0.33, 0.25], true);
    torso = soft(group, cloth, [0, 1.43, 0.015], [0.40 * broad, 0.37, 0.28], true);
    torso.rotation.x = kind === "runner" ? -0.14 : kind === "brute" ? 0.04 : 0;
    soft(group, clothLight, [0, 1.26, 0.23], [0.29 * broad, 0.18, 0.075]);
    soft(group, skin, [0, 1.68, 0.005], [0.15, 0.18, 0.16]);
    head = soft(group, skin, [0, headY, 0.015], headSize, true);
    head.rotation.z = (Math.random() - 0.5) * 0.12;
    addFace(headY, 0.015, headSize, kind === "boss");

    const hairMat = material(kind === "boss" ? 0x292d2b : 0x313633, 1);
    soft(group, hairMat, [0, headY + headSize[1] * 0.72, -0.015], [headSize[0] * 0.92, headSize[1] * 0.45, headSize[2] * 0.92]);
    for (let tuft = 0; tuft < 3; tuft++) {
      soft(group, hairMat, [(tuft - 1) * 0.10, headY + headSize[1] * 0.96, 0.015], [0.075, 0.12, 0.09]).rotation.z = (tuft - 1) * -0.2;
    }

    for (const side of [-1, 1]) {
      const shoulderX = side * (kind === "brute" || kind === "boss" ? 0.48 : 0.39);
      const arm = new THREE.Group();
      arm.position.set(shoulderX, 1.50, 0.005);
      soft(arm, cloth, [0, -0.19, 0], [kind === "boss" ? 0.19 : 0.16, 0.28, 0.17], true);
      soft(arm, skin, [0, -0.42, 0.015], [0.13, 0.13, 0.13]);
      soft(arm, skin, [0, -0.61, 0.035], [0.135, 0.24, 0.135], true);
      addHand(arm, skin, 0.055);
      group.add(arm);
      armPivots.push(arm);

      const leg = new THREE.Group();
      leg.position.set(side * 0.18 * broad, 0.88, 0);
      soft(leg, dark, [0, -0.20, 0], [0.17 * broad, 0.29, 0.18], true);
      soft(leg, skin, [0, -0.42, 0.015], [0.13, 0.13, 0.13]);
      soft(leg, dark, [0, -0.64, 0], [0.135, 0.25, 0.145], true);
      soft(leg, dark, [0, -0.84, 0.075], [0.17, 0.095, 0.27], true);
      group.add(leg);
      legPivots.push(leg);
    }

    if (kind === "runner") {
      const strap = soft(group, dark, [0.12, 1.28, 0.235], [0.055, 0.45, 0.045]);
      strap.rotation.z = -0.36;
      soft(group, clothLight, [-0.29, 1.35, 0.03], [0.13, 0.18, 0.15]);
    }
    if (kind === "brute" || kind === "boss") {
      soft(group, clothLight, [0, 1.62, -0.02], [0.42, 0.10, 0.27], true);
      for (const side of [-1, 1]) {
        soft(group, cloth, [side * 0.39, 1.52, 0.02], [0.22, 0.22, 0.23], true);
      }
    }
    if (kind === "armored" || kind === "boss") {
      soft(group, armorMat, [0, 1.42, 0.24], [kind === "boss" ? 0.43 : 0.34, kind === "boss" ? 0.30 : 0.22, 0.10], true);
      soft(group, dark, [0, 1.35, 0.335], [0.07, 0.19, 0.025]);
      for (const side of [-1, 1]) {
        soft(group, armorMat, [side * 0.43, 1.48, 0.025], [0.20, 0.18, 0.19], true);
        soft(group, clothLight, [side * 0.36, 1.16, 0.24], [0.12, 0.10, 0.045]);
      }
      if (kind === "boss") {
        soft(group, armorMat, [0, 1.78, -0.10], [0.31, 0.14, 0.23], true);
        soft(group, material(0x8d4436, 0.85), [0, 1.46, 0.35], [0.10, 0.06, 0.025]);
      }
    }
    if (kind === "walker" || kind === "brute") {
      soft(group, dark, [-0.27, 1.12, 0.20], [0.12, 0.15, 0.035]).rotation.z = -0.24;
    }
    if (kind === "screamer") {
      const signalCloth = material(0x8a6440, 0.94);
      soft(group, signalCloth, [0, 1.56, 0.19], [0.30, 0.12, 0.10], true);
      soft(group, dark, [0, 1.92, 0.08], [0.07, 0.11, 0.04], true);
      for (const side of [-1, 1]) {
        soft(group, signalCloth, [side * 0.43, 1.43, 0.03], [0.20, 0.13, 0.18], true);
      }
    }
  }

  group.scale.set(...stats.scale);
  group.position.set(x, 0, z);
  scene.add(group);
  const settings = currentDifficulty();
  const hpScale = kind === "boss" ? stats.hp + wave * 0.28 : stats.hp;
  const maxHp = Math.round(settings.zombieHealth * hpScale);
  zombies.push({
    group, hp: maxHp, maxHp,
    speed: (1.15 + Math.random() * 0.42) * settings.zombieSpeed * stats.speed,
    damageMultiplier: stats.damage, reward: stats.reward,
    kind, boss: kind === "boss",
    attackCooldown: 0.5 + Math.random(), attackTimer: 0,
    phase: Math.random() * 6,
    screamCooldown: 20 + Math.random() * 12,
    armPivots, legPivots, torso, head, dead: false
  });
  if (kind === "boss") updateBossHUD();
}

function spawnZombieAtDistance(minDistance, maxDistance) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const distance = minDistance + Math.random() * (maxDistance-minDistance);
    const x = camera.position.x + Math.cos(angle)*distance;
    const z = camera.position.z + Math.sin(angle)*distance;
    if (!updateCollision(x,z,0.5)) {
      createZombie(x,z);
      return;
    }
  }
  createZombie(camera.position.x + 15 + Math.random()*4, camera.position.z - 12 - Math.random()*5);
}

function spawnWave() {
  wave++;
  waveClearAwarded = false;
  const settings = currentDifficulty();
  playSound("hordeSound", 78, 0.6, "sawtooth", 0.035);
  if (wave % 5 === 0) {
    // Boss waves replace the normal crowd with a boss and a small escort.
    let bossSpawned = false;
    for (let attempt = 0; attempt < 35 && !bossSpawned; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = 19 + Math.random() * 7;
      const x = camera.position.x + Math.cos(angle) * distance;
      const z = camera.position.z + Math.sin(angle) * distance;
      if (!updateCollision(x, z, 0.8)) {
        createZombie(x, z, "boss");
        bossSpawned = true;
      }
    }
    if (!bossSpawned) createZombie(camera.position.x + 22, camera.position.z - 18, "boss");
    for (let i = 0; i < 3; i++) spawnZombieAtDistance(14, 24);
    $("objective").textContent = "BOSS ENCOUNTER // DEFEAT THE ALPHA";
    showMessage("BOSS WAVE " + wave + " // ALPHA BRUTE", 3);
  } else {
    const count = Math.min(settings.waveBase + wave * settings.waveGrowth, 24);
    for (let i = 0; i < count; i++) spawnZombieAtDistance(13, 25);
    $("objective").textContent = "WAVE " + wave + " // HOLD YOUR GROUND";
    showMessage("WAVE " + wave + " INCOMING", 2.1);
  }
  updateHUD();
}

function updateZombies(delta) {
  zombieSoundTimer -= delta;
  if (zombieSoundTimer <= 0 && zombies.some(z => !z.dead)) {
    const nearest = zombies.reduce((best,z) => Math.min(best, z.group.position.distanceTo(camera.position)), Infinity);
    if (nearest < 22) playSound("zombieSound", 68, 0.2, "sawtooth", 0.018);
    zombieSoundTimer = 4.2 + Math.random()*3.2;
  }

  for (const zombie of zombies) {
    if (zombie.dead) continue;
    const group = zombie.group;
    const dx = camera.position.x - group.position.x;
    const dz = camera.position.z - group.position.z;
    const distance = Math.hypot(dx,dz);
    const attackReach = zombie.boss ? 2.35 : zombie.kind === "crawler" ? 1.38 : 1.35;
    const moving = distance > attackReach;
    const cycleRate = zombie.kind === "runner" ? 11.5 : zombie.kind === "crawler" ? 8.8 : zombie.kind === "brute" || zombie.boss ? 4.2 : zombie.kind === "armored" ? 5.5 : zombie.kind === "screamer" ? 6.1 : 7;
    if (zombie.kind === "screamer") {
      zombie.screamCooldown -= delta;
      const aliveCount = zombies.filter(item => !item.dead).length;
      if (zombie.screamCooldown <= 0 && distance < 31 && aliveCount < currentDifficulty().exploreMax + (currentMode === "survive" ? 14 : 0)) {
        const angle = Math.random() * Math.PI * 2;
        const sx = group.position.x + Math.cos(angle) * 13;
        const sz = group.position.z + Math.sin(angle) * 13;
        if (!updateCollision(sx, sz, 0.5)) createZombie(sx, sz, Math.random() < 0.35 ? "runner" : "walker");
        zombie.screamCooldown = 28 + Math.random() * 10;
        showMessage("SCREAMER ALERT // MORE INFECTED APPROACHING", 1.6);
        playSound("zombieSound", 78, 0.22, "sawtooth", 0.024);
      }
    }
    zombie.phase += delta * (moving ? cycleRate : 2.0);
    zombie.attackCooldown -= delta;
    zombie.attackTimer = Math.max(0, zombie.attackTimer - delta);
    group.rotation.y = Math.atan2(dx,dz);
    const swing = Math.sin(zombie.phase) * (moving ? (zombie.kind === "crawler" ? 0.82 : zombie.kind === "brute" || zombie.boss ? 0.42 : 0.62) : 0.045);
    if (zombie.kind === "crawler") {
      const crawlAttack = zombie.attackTimer > 0 ? Math.sin((zombie.attackTimer / 0.34) * Math.PI) : 0;
      zombie.armPivots[0].rotation.x = 0.45 + swing - crawlAttack * 0.52;
      zombie.armPivots[1].rotation.x = 0.45 - swing - crawlAttack * 0.52;
      zombie.legPivots[0].rotation.x = -0.32 - swing * 0.72;
      zombie.legPivots[1].rotation.x = -0.32 + swing * 0.72;
      zombie.torso.rotation.x = -0.08 + Math.sin(zombie.phase * 2) * 0.025 - crawlAttack * 0.08;
      group.position.y = Math.abs(Math.sin(zombie.phase * 2)) * 0.018;
    } else {
      const attackPose = zombie.attackTimer > 0 ? Math.sin((zombie.attackTimer / 0.34) * Math.PI) : 0;
      zombie.legPivots[0].rotation.x = swing;
      zombie.legPivots[1].rotation.x = -swing;
      const armBase = zombie.kind === "brute" || zombie.boss ? -0.5 : zombie.kind === "armored" ? -0.48 : -0.68;
      zombie.armPivots[0].rotation.x = armBase - swing * 0.4 - attackPose * 0.72;
      zombie.armPivots[1].rotation.x = armBase + swing * 0.4 - attackPose * 0.72;
      zombie.armPivots[0].rotation.z = -0.12;
      zombie.armPivots[1].rotation.z = 0.12;
      zombie.torso.rotation.x = zombie.kind === "runner" && moving ? -0.18 : 0;
      group.position.y = Math.abs(Math.sin(zombie.phase * 2)) * (zombie.kind === "brute" || zombie.boss ? 0.055 : 0.035);
    }

    if (moving) {
      const step = zombie.speed * delta;
      const nx = group.position.x + (dx/distance)*step;
      const nz = group.position.z + (dz/distance)*step;
      if (!updateCollision(nx, group.position.z, 0.3)) group.position.x = nx;
      if (!updateCollision(group.position.x, nz, 0.3)) group.position.z = nz;
    } else if (zombie.attackCooldown <= 0 && player.attackCooldown <= 0) {
      const settings = currentDifficulty();
      const baseDamage = settings.damageMin + Math.floor(Math.random() * (settings.damageMax - settings.damageMin + 1));
      damagePlayer(Math.round(baseDamage * zombie.damageMultiplier));
      zombie.attackCooldown = zombie.boss ? 1.85 : zombie.kind === "runner" ? 0.92 : 1.15;
      zombie.attackTimer = 0.34;
      player.attackCooldown = 0.58;
    }
  }
  player.attackCooldown = Math.max(0, player.attackCooldown - delta);
  for (let i = zombies.length - 1; i >= 0; i--) {
    if (zombies[i].dead) zombies.splice(i,1);
  }
}

function createHitParticles(position, color = 0xe0c48a) {
  for (let i = 0; i < 5; i++) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.045 + Math.random()*0.035, 5, 4), new THREE.MeshBasicMaterial({ color, transparent: true }));
    dot.position.copy(position);
    scene.add(dot);
    particles.push({ mesh: dot, velocity: new THREE.Vector3((Math.random()-0.5)*2, Math.random()*2.1, (Math.random()-0.5)*2), life: 0.28 + Math.random()*0.18 });
  }
}

function updateParticles(delta) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const particle = particles[i];
    particle.life -= delta;
    particle.mesh.position.addScaledVector(particle.velocity, delta);
    particle.velocity.y -= 4*delta;
    particle.mesh.scale.multiplyScalar(0.97);
    if (particle.life <= 0) {
      scene.remove(particle.mesh);
      particle.mesh.geometry.dispose();
      particle.mesh.material.dispose();
      particles.splice(i,1);
    }
  }
}

function damageZombie(zombie, damage) {
  if (!zombie || zombie.dead) return;
  zombie.hp -= damage;
  const hitPos = zombie.group.position.clone();
  hitPos.y += zombie.boss ? 2.0 : 1.25;
  createHitParticles(hitPos, zombie.boss ? 0xe2a35c : 0xd6c18d);
  showHitMarker();
  playSound(currentWeapon === "bat" ? "batHitSound" : "hitSound", 240, 0.045, "triangle", 0.022);
  if (zombie.boss) updateBossHUD();
  if (zombie.hp <= 0) {
    zombie.dead = true;
    scene.remove(zombie.group);
    kills++;
    if (currentMode === "survive") {
      money += zombie.reward;
      if (zombie.boss) showMessage("ALPHA DEFEATED // +$" + zombie.reward, 2.8);
      else if (Math.random() < 0.28) showMessage("+$" + zombie.reward, 0.8);
    }
    updateHUD();
    if (Math.random() < (zombie.boss ? 1 : 0.24)) createPickup(zombie.group.position.x, zombie.group.position.z, Math.random() < 0.5 ? "ammo" : "medkit");
    const living = zombies.filter(z => !z.dead);
    if (living.length === 0 && currentMode === "survive" && !waveClearAwarded) {
      waveClearAwarded = true;
      const bonus = 35 + wave * 12;
      money += bonus;
      waveCountdown = 7;
      $("objective").textContent = "AREA CLEAR // NEXT WAVE APPROACHING";
      showMessage("WAVE CLEAR // BONUS +$" + bonus, 2.5);
      updateHUD();
    }
    updateBossHUD();
  }
}

function shootRay(offsetX, damage, hitSet) {
  raycaster.setFromCamera(new THREE.Vector2(offsetX,0), camera);
  const groups = zombies.filter(z => !z.dead).map(z => z.group);
  const intersections = raycaster.intersectObjects(groups, true);
  if (!intersections.length || intersections[0].distance > 30) return;
  let object = intersections[0].object;
  while (object && !object.userData.zombie && object.parent) object = object.parent;
  const zombie = zombies.find(z => z.group === object || z.group === intersections[0].object.parent);
  const resolved = zombie || findZombieForObject(intersections[0].object);
  if (resolved && !hitSet.has(resolved)) {
    hitSet.add(resolved);
    damageZombie(resolved, damage);
  }
}

function findZombieForObject(object) {
  let current = object;
  while (current) {
    const match = zombies.find(z => z.group === current);
    if (match) return match;
    current = current.parent;
  }
  return null;
}

function shoot() {
  if (state !== "playing" || isReloading) return;
  const gun = weapons[currentWeapon];
  const now = performance.now() / 1000;
  if (now - lastShot < gun.delay) return;
  if (currentWeapon !== "bat" && gun.ammo <= 0) {
    showMessage("EMPTY // RELOAD", 1.1);
    tone(130, 0.06, "square", 0.018);
    return;
  }
  lastShot = now;
  const gripFactor = currentMode === "survival" && weaponEquipment.grip ? 0.82 : 1;
  recoil = (gun.recoil || (currentWeapon === "bat" ? 0.14 : 0.08)) * gripFactor;
  if (currentWeapon !== "bat") {
    const cameraKick = (gun.recoil || 0.08) * gripFactor * (currentWeapon === "sniper" ? 0.72 : 0.58);
    cameraRecoil = Math.min(0.42, cameraRecoil + cameraKick);
  }
  $("crosshair").classList.add("firing");
  setTimeout(() => $("crosshair").classList.remove("firing"), 80);

  if (currentWeapon === "bat") {
    batSwingTimer = batSwingDuration;
    playSound("swingSound", 110, 0.12, "sawtooth", 0.025);
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    for (const zombie of zombies) {
      if (zombie.dead) continue;
      const toZombie = new THREE.Vector3(zombie.group.position.x - camera.position.x, 0, zombie.group.position.z - camera.position.z);
      const distance = toZombie.length();
      const reach = zombie.boss ? 2.8 : 2.45;
      if (distance < reach && distance > 0.01 && forward.dot(toZombie.normalize()) > 0.15) {
        damageZombie(zombie, gun.damage);
      }
    }
    return;
  }

  gun.ammo--;
  updateWeaponHUD();
  const sound = gun.sound || "pistolSound";
  const isShotgun = currentWeapon === "shotgun";
  playSound(sound, isShotgun ? 95 : currentWeapon === "revolver" ? 105 : 145, isShotgun ? 0.19 : 0.085, isShotgun ? "sawtooth" : "square", isShotgun ? 0.055 : 0.04);
  models.muzzle.intensity = isShotgun ? 7 : currentWeapon === "rifle" || currentWeapon === "smg" ? 3.8 : 4.5;
  muzzleTimer = isShotgun ? 0.09 : 0.055;
  const hitSet = new Set();
  const pellets = gun.pellets || 1;
  for (let i = 0; i < pellets; i++) {
    const spreadFactor = currentMode === "survival" && weaponEquipment.optic ? 0.7 : 1;
    const effectiveSpread = (gun.spread || 0) * spreadFactor;
    const offset = pellets === 1 ? (Math.random() - 0.5) * effectiveSpread : (Math.random() - 0.5) * effectiveSpread;
    shootRay(offset, gun.damage, hitSet);
  }
  updateWeaponHUD();
}

function reload() {
  if (state !== "playing" || isReloading || currentWeapon === "bat") return;
  const gun = weapons[currentWeapon];
  if (!gun || gun.ammo >= gun.magazine || gun.reserve <= 0) {
    showMessage(!gun || gun.reserve <= 0 ? "NO RESERVE AMMO" : "MAGAZINE FULL", 1.1);
    return;
  }
  isReloading = true;
  reloadWeaponName = currentWeapon;
  reloadRemaining = Math.max(0.35, gun.reload || 1.4);
  showMessage("RELOADING", reloadRemaining);
  $("reloadBtn").classList.add("active");
  $("reloadStatus").classList.add("show");
  $("reloadStatusText").textContent = "RELOADING";
  $("reloadStatusFill").style.width = "0%";
  playSound("reloadSound", 190, 0.14, "triangle", 0.025);
}

function updateReload(delta) {
  if (!isReloading || !reloadWeaponName) return;
  const gun = weapons[reloadWeaponName];
  if (!gun) {
    isReloading = false;
    reloadWeaponName = null;
    $("reloadBtn").classList.remove("active");
    $("reloadStatus").classList.remove("show");
    return;
  }
  const total = Math.max(0.35, gun.reload || 1.4);
  reloadRemaining = Math.max(0, reloadRemaining - delta);
  const progress = 1 - reloadRemaining / total;
  $("reloadStatusFill").style.width = (progress * 100) + "%";
  $("reloadStatusText").textContent = "RELOADING " + reloadRemaining.toFixed(1) + "s";
  if (reloadRemaining > 0) return;

  const needed = gun.magazine - gun.ammo;
  const loaded = Math.min(needed, gun.reserve);
  gun.ammo += loaded;
  gun.reserve -= loaded;
  isReloading = false;
  reloadWeaponName = null;
  $("reloadBtn").classList.remove("active");
  $("reloadStatus").classList.remove("show");
  updateWeaponHUD();
  if (state === "playing") showMessage("RELOADED +" + loaded, 0.9);
}

function damagePlayer(amount) {
  if (state !== "playing") return;
  player.health = Math.max(0, player.health - amount);
  $("damageVignette").classList.add("show");
  damageFlashTimer = 0.24;
  updateHUD();
  playSound("playerHurtSound", 58, 0.12, "sawtooth", 0.035);
  if (player.health <= 0) endGame();
}

function createPickup(x, z, type) {
  const group = new THREE.Group();
  const isMedkit = type === "medkit";
  const isAmmo = type === "ammo";
  const darkMat = material(0x202728, 0.48, 0.45);
  if (isMedkit || isAmmo) {
    const baseMat = isMedkit ? material(0xd9d8cf, 0.5) : material(0x877044, 0.82);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.5, 0.64), baseMat);
    body.position.y = 0.36;
    body.castShadow = true;
    group.add(body);
    const stripeMat = new THREE.MeshStandardMaterial({ color: isMedkit ? 0xb93430 : 0xd5b45d, emissive: isMedkit ? 0x50100d : 0x3b2c0c, emissiveIntensity: 0.45 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.11, 0.66), stripeMat);
    stripe.position.y = 0.36;
    group.add(stripe);
    if (isMedkit) {
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.68), new THREE.MeshBasicMaterial({ color: 0xd13b35 }));
      crossV.position.y = 0.39;
      group.add(crossV);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.34, 0.15), new THREE.MeshBasicMaterial({ color: 0xd13b35 }));
      crossH.position.y = 0.39;
      group.add(crossH);
    } else {
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.08), darkMat);
      latch.position.set(0, 0.63, 0.31);
      group.add(latch);
    }
  } else if (type === "food") {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.46, 14), material(0x7b6848, 0.55, 0.25));
    can.position.y = 0.28;
    group.add(can);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.035, 14), material(0xb8b8a8, 0.35, 0.65));
    lid.position.y = 0.525;
    group.add(lid);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.025), material(0xa9a58b, 0.9));
    label.position.set(0, 0.29, 0.218);
    group.add(label);
  } else if (type === "water") {
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x4c9bae, roughness: 0.22, metalness: 0.08, transparent: true, opacity: 0.78 });
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.55, 12), bottleMat);
    bottle.position.y = 0.34;
    group.add(bottle);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.13, 12), bottleMat);
    neck.position.y = 0.68;
    group.add(neck);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.075, 10), material(0x303c3e, 0.7));
    cap.position.y = 0.78;
    group.add(cap);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.025), material(0xd2d9ce, 0.8));
    label.position.set(0, 0.34, 0.16);
    group.add(label);
  } else if (type === "wood") {
    for (let i = 0; i < 3; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.13, 0.2), material(i % 2 ? 0x795536 : 0x63472f, 0.98));
      plank.position.set((i - 1) * 0.04, 0.18 + i * 0.12, (i - 1) * 0.09);
      plank.rotation.y = (i - 1) * 0.08;
      plank.castShadow = true;
      group.add(plank);
    }
  } else if (type === "scrap") {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.42), material(0x596365, 0.42, 0.72));
    plate.position.y = 0.18;
    plate.rotation.set(0.1, 0.18, -0.12);
    group.add(plate);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 0.14), material(0x464f52, 0.45, 0.68));
    bar.position.set(0.14, 0.36, 0.02);
    bar.rotation.z = 0.22;
    group.add(bar);
  } else if (type === "cloth") {
    const bundle = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.48), material(0x767b70, 1));
    bundle.position.y = 0.23;
    bundle.rotation.y = 0.12;
    group.add(bundle);
    const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.5), material(0x9a927a, 1));
    wrap.position.y = 0.23;
    group.add(wrap);
  } else if (type === "medicine") {
    const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 12), material(0xe2dfd2, 0.48));
    vial.position.y = 0.27;
    group.add(vial);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.09, 10), material(0x8b3934, 0.5));
    cap.position.y = 0.525;
    group.add(cap);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.1, 0.025), material(0xb6423d, 0.7));
    stripe.position.set(0, 0.27, 0.17);
    group.add(stripe);
  } else if (type === "gunpowder") {
    const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.4, 12), material(0x454c42, 0.72, 0.1));
    tin.position.y = 0.25;
    group.add(tin);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.13, 0.035), material(0xb79d57, 0.85));
    band.position.set(0, 0.26, 0.21);
    group.add(band);
  } else if (type === "electronics") {
    const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.34, 0.42), material(0x39494a, 0.55, 0.42));
    caseMesh.position.y = 0.22;
    group.add(caseMesh);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.045, 0.25), material(0x596c4d, 0.8, 0.15));
    board.position.set(0, 0.41, 0);
    group.add(board);
    const chip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.12), darkMat);
    chip.position.set(0, 0.46, 0);
    group.add(chip);
  }

  const colorMap = { medkit: 0xff5a54, ammo: 0xe8c66a, food: 0xd4a75a, water: 0x65c6df, wood: 0xb98a52, scrap: 0xb4c0c0, cloth: 0xb3b7a9, medicine: 0xf07972, gunpowder: 0xd9c179, electronics: 0x82bda4 };
  const glowColor = colorMap[type] || 0xd9d2bd;
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.24, 1.45, 10),
    new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.075, depthWrite: false })
  );
  beacon.position.y = 0.95;
  group.add(beacon);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.035, 7, 22),
    new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.62 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.035;
  group.add(ring);
  group.position.set(x, 0, z);
  group.userData.pickupType = type;
  scene.add(group);
  pickups.push({ group, type, baseY: 0, collected: false });
}

function collectPickup(index) {
  const pickup = pickups[index];
  if (!pickup || pickup.collected) return false;
  const inventoryTypes = ["food", "water", "wood", "scrap", "cloth", "medicine", "gunpowder", "electronics"];
  if (currentMode === "survival" && inventoryTypes.includes(pickup.type)) {
    if (!addInventoryItem(pickup.type, pickup.type === "wood" || pickup.type === "scrap" ? 2 : 1)) {
      showMessage("BACKPACK FULL // OPEN INVENTORY", 1.2);
      return false;
    }
    showMessage(pickup.type.toUpperCase() + " COLLECTED", 1.0);
  } else if (currentMode === "survival" && pickup.type === "medkit") {
    if (!addInventoryItem("medkit", 1)) {
      showMessage("BACKPACK FULL // OPEN INVENTORY", 1.2);
      return false;
    }
    showMessage("MEDKIT STORED IN FIELD PACK", 1.15);
    playSound("healSound", 520, 0.12, "sine", 0.035);
  } else if (pickup.type === "medkit") {
    if (player.health >= 99.5) {
      showMessage("HEALTH ALREADY FULL", 0.85);
      return false;
    }
    const amount = Math.min(45, 100 - player.health);
    player.health = Math.min(100, player.health + amount);
    showMessage("MEDKIT // +" + Math.round(amount) + " HEALTH", 1.2);
    playSound("healSound", 520, 0.12, "sine", 0.035);
    updateHUD();
  } else if (pickup.type === "ammo") {
    let totalAdded = 0;
    const reserveCaps = { pistol: 180, shotgun: 90, revolver: 72, rifle: 180, smg: 216, sniper: 60 };
    for (const name of ownedWeapons) {
      if (name === "bat") continue;
      const gun = weapons[name];
      if (!gun) continue;
      const missingMagazine = gun.magazine - gun.ammo;
      const loadNow = Math.min(missingMagazine, Math.ceil(gun.magazine * 0.35));
      gun.ammo += loadNow;
      totalAdded += loadNow;
      const reserveGain = gun.magazine * 2;
      const cap = reserveCaps[name] || gun.magazine * 5;
      const before = gun.reserve;
      gun.reserve = Math.min(cap, gun.reserve + reserveGain);
      totalAdded += gun.reserve - before;
    }
    if (totalAdded <= 0) {
      showMessage("AMMO SUPPLIES ALREADY FULL", 1.0);
      return false;
    }
    showMessage("AMMO SUPPLIES // +" + totalAdded, 1.25);
    playSound("ammoSound", 410, 0.09, "sine", 0.03);
    updateWeaponHUD();
  }
  pickup.collected = true;
  scene.remove(pickup.group);
  pickups.splice(index, 1);
  updateHUD();
  return true;
}

function updatePickups(delta) {
  let nearestIndex = -1;
  let nearestDistance = Infinity;
  for (let i = pickups.length - 1; i >= 0; i--) {
    const pickup = pickups[i];
    if (!pickup.group || !pickup.group.parent) {
      pickups.splice(i, 1);
      continue;
    }
    pickup.group.rotation.y += delta * 0.62;
    pickup.group.position.y = pickup.baseY + 0.12 + Math.sin(performance.now() * 0.002 + i) * 0.07;
    const distance = Math.hypot(camera.position.x - pickup.group.position.x, camera.position.z - pickup.group.position.z);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }

  // Nearby supplies show a clear prompt; walking close still collects them automatically.
  if (nearestIndex >= 0 && nearestDistance <= 4.4) {
    const pickup = pickups[nearestIndex];
    const pickupLabels = { ammo: "AMMO CRATE // RESTOCK WEAPONS", medkit: currentMode === "survival" ? "MEDKIT // STORE IN FIELD PACK" : (player.health >= 99.5 ? "MEDKIT // HEALTH FULL" : "MEDKIT // +45 HEALTH"), food: "FOOD RATION", water: "WATER BOTTLE", wood: "WOOD PLANKS", scrap: "SCRAP METAL", cloth: "CLOTH BUNDLE", medicine: "MEDICINE", gunpowder: "GUNPOWDER TIN", electronics: "ELECTRONICS" };
    const label = pickupLabels[pickup.type] || "SUPPLIES";
    $("interactionPrompt").textContent = "E / USE  ·  " + label;
    $("interactionPrompt").classList.add("show");
    if (nearestDistance <= 2.15) collectPickup(nearestIndex);
  } else {
    $("interactionPrompt").classList.remove("show");
  }
}

function spawnInitialPickups() {
  if (currentMode === "survival") {
    // A small starter cache near the exploration spawn, plus supplies at the outer landmarks.
    createPickup(240, 190, "ammo");
    createPickup(254, 199, "medkit");
    createPickup(224, 220, "ammo");
    createPickup(274, 178, "medkit");
    createPickup(500, -62, "medkit");
    createPickup(495, 260, "ammo");
    createPickup(-22, -268, "ammo");
    createPickup(-22, 255, "medkit");
    createPickup(55, 154, "ammo");
    createPickup(415, 174, "medkit");
    createPickup(405, -80, "ammo");
    createPickup(475, -220, "medkit");
    createPickup(20, -260, "ammo");
    createPickup(166, -172, "food");
    createPickup(316, -170, "water");
    createPickup(74, -47, "food");
    createPickup(420, 82, "water");
    createPickup(176, -224, "wood");
    createPickup(308, -220, "wood");
    createPickup(72, -164, "scrap");
    createPickup(426, -172, "scrap");
    createPickup(180, 64, "cloth");
    createPickup(315, -48, "medicine");
    createPickup(484, 73, "medicine");
    createPickup(482, -82, "gunpowder");
    createPickup(418, -191, "electronics");
    createPickup(472, 190, "electronics");
    createPickup(26, 238, "food");
    createPickup(416, 180, "water");
    createPickup(60, 157, "cloth");
    createPickup(440, -218, "scrap");
    createPickup(40, 85, "medicine");
    createPickup(447, -218, "electronics");
    return;
  }
  createPickup(-8, 27, "ammo");
  createPickup(8, 34, "medkit");
  createPickup(-38, -8, "ammo");
  createPickup(38, -35, "medkit");
  createPickup(0, -49, "ammo");
}

function useNearby() {
  if (state !== "playing") return;
  let nearestIndex = -1;
  let nearestDistance = Infinity;
  for (let i = 0; i < pickups.length; i++) {
    const pickup = pickups[i];
    const distance = Math.hypot(camera.position.x - pickup.group.position.x, camera.position.z - pickup.group.position.z);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
    }
  }
  if (nearestIndex >= 0 && nearestDistance <= 4.4) {
    collectPickup(nearestIndex);
    return;
  }
  showMessage(nearestDistance < 7 ? "MOVE CLOSER TO THE SUPPLY" : "NO SUPPLIES NEARBY", 0.9);
}

function updateWeaponAnimation(delta) {
  recoil = THREE.MathUtils.damp(recoil, 0, 12, delta);
  cameraRecoil = THREE.MathUtils.damp(cameraRecoil, 0, currentWeapon === "sniper" ? 8.5 : 10.5, delta);
  const active = models[currentWeapon] || models.pistol;
  const baseZ = { pistol: -0.48, shotgun: -0.72, bat: -0.79, rifle: -0.78, smg: -0.68, revolver: -0.5, sniper: -0.94 }[currentWeapon] || -0.48;
  active.position.z = baseZ + (currentWeapon === "bat" ? 0 : recoil * 0.22);
  if (currentWeapon !== "bat") {
    const restY = { pistol: -0.31, shotgun: -0.37, rifle: -0.37, smg: -0.37, revolver: -0.32, sniper: -0.37 }[currentWeapon] ?? -0.31;
    const reloadProgress = isReloading && reloadWeaponName === currentWeapon ? 1 - reloadRemaining / Math.max(0.35, weapons[currentWeapon].reload || 1.4) : 0;
    const reloadDip = isReloading && reloadWeaponName === currentWeapon ? Math.sin(reloadProgress * Math.PI) : 0;
    inspectTimer = Math.max(0, inspectTimer - delta);
    const inspectProgress = inspectTimer > 0 ? 1 - inspectTimer / 1.15 : 0;
    const inspectArc = inspectTimer > 0 ? Math.sin(inspectProgress * Math.PI) : 0;
    const targetY = restY + Math.sin(performance.now() * 0.0018) * 0.0035 - reloadDip * 0.15 + inspectArc * 0.13;
    active.position.y = THREE.MathUtils.damp(active.position.y, targetY, 9, delta);
    active.rotation.x = THREE.MathUtils.damp(active.rotation.x, -recoil * 0.24 - reloadDip * 0.18 + inspectArc * 0.26, 12, delta);
    active.rotation.y = THREE.MathUtils.damp(active.rotation.y, inspectArc * 0.55, 8, delta);
    active.rotation.z = THREE.MathUtils.damp(active.rotation.z, -reloadDip * 0.16 + inspectArc * 0.32, 8, delta);
  }

  if (currentWeapon === "bat" && batSwingTimer > 0) {
    batSwingTimer = Math.max(0,batSwingTimer-delta);
    const t = 1 - batSwingTimer / batSwingDuration;
    const restAngle = -0.72;
    const impactAngle = 0.98;
    let swingAmount;
    if (t < 0.48) {
      const p = t / 0.48;
      const eased = p * p * (3 - 2 * p);
      swingAmount = THREE.MathUtils.lerp(restAngle, impactAngle, eased);
    } else {
      const p = (t - 0.48) / 0.52;
      const eased = p * p * (3 - 2 * p);
      swingAmount = THREE.MathUtils.lerp(impactAngle, restAngle, eased);
    }
    const arc = Math.sin(t * Math.PI);
    models.bat.rotation.z = swingAmount;
    models.bat.rotation.x = -0.12 + arc * 0.72;
    models.bat.rotation.y = 0.08 - arc * 0.28;
    models.bat.position.x = 0.47 - arc * 0.13;
    models.bat.position.y = -0.36 + arc * 0.045;
    models.bat.position.z = baseZ - arc * 0.24;
  } else if (currentWeapon === "bat") {
    inspectTimer = Math.max(0, inspectTimer - delta);
    const inspectArc = inspectTimer > 0 ? Math.sin((1 - inspectTimer / 1.15) * Math.PI) : 0;
    models.bat.rotation.z = THREE.MathUtils.damp(models.bat.rotation.z,-0.72 + inspectArc * 0.45,13,delta);
    models.bat.rotation.x = THREE.MathUtils.damp(models.bat.rotation.x,-0.12 + inspectArc * 0.24,13,delta);
    models.bat.rotation.y = THREE.MathUtils.damp(models.bat.rotation.y,0.08 - inspectArc * 0.42,13,delta);
    models.bat.position.x = THREE.MathUtils.damp(models.bat.position.x,0.47,13,delta);
    models.bat.position.y = THREE.MathUtils.damp(models.bat.position.y,-0.36,13,delta);
    models.bat.position.z = THREE.MathUtils.damp(models.bat.position.z,-0.79,13,delta);
  }

  if (muzzleTimer > 0) {
    muzzleTimer -= delta;
    if (muzzleTimer <= 0) models.muzzle.intensity = 0;
  }
}

function updateAtmosphere(delta) {
  if (currentMode === "survival" && state === "playing") {
    dayCycleTime = (dayCycleTime + delta) % 300;
  }

  const phase = (dayCycleTime / 300) * Math.PI * 2 - Math.PI / 2;
  const cycleDaylight = 0.5 + 0.5 * Math.sin(phase);
  let daylight;
  if (currentMode === "survival") {
    daylight = 0.08 + cycleDaylight * 0.92;
    if (selectedDifficulty === "Nightmare") daylight *= 0.64;
    if (selectedDifficulty === "Hell") daylight *= 0.48;
  } else {
    daylight = selectedDifficulty === "Easy" ? 1 : selectedDifficulty === "Hard" ? 0.84 : selectedDifficulty === "Nightmare" ? 0.13 : 0.065;
  }

  const hemi = scene.userData.hemiLight;
  const moon = scene.userData.moonLight;
  const sun = scene.userData.sunLight;
  if (hemi) hemi.intensity = 0.2 + daylight * 0.92 + (lightningTimer > 0 ? 1.9 : 0);
  if (moon) moon.intensity = 0.08 + (1 - daylight) * 0.96;
  if (sun) {
    sun.intensity = 0.02 + daylight * 1.42;
    sun.position.set(camera.position.x + 38, 28 + daylight * 45, camera.position.z + 26);
    sun.target.position.set(camera.position.x, 0, camera.position.z);
    sun.target.updateMatrixWorld();
  }
  scene.background.copy(lightingPalette.nightSky).lerp(lightingPalette.daySky, daylight);
  scene.fog.color.copy(lightingPalette.nightFog).lerp(lightingPalette.dayFog, daylight);
  const weatherFogFactor = weatherMode === "fog" ? 2.0 : weatherMode === "storm" ? 1.24 : weatherMode === "rain" ? 1.08 : 1;
  scene.fog.density = currentDifficulty().fog * (0.72 + (1 - daylight) * 0.78) * weatherFogFactor;
  $("lightningFlash").classList.toggle("show", state === "playing" && lightningTimer > 0);

  const rain = scene.userData.rain;
  if (rain) {
    const positions = rain.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      let y = positions.getY(i) - delta * 17;
      let x = positions.getX(i);
      let z = positions.getZ(i);
      if (y < 0) {
        y = 22 + Math.random() * 8;
        x = (Math.random() - 0.5) * 55 + camera.position.x;
        z = (Math.random() - 0.5) * 55 + camera.position.z;
      }
      positions.setXYZ(i, x, y, z);
    }
    positions.needsUpdate = true;
    rain.visible = state !== "menu" && state !== "gameover" && (weatherMode === "rain" || weatherMode === "storm");
    rain.material.opacity = weatherMode === "storm" ? 0.42 : 0.28;
  }
  const stars = scene.userData.stars;
  if (stars) {
    stars.position.x = camera.position.x * 0.08;
    stars.position.z = camera.position.z * 0.08;
    stars.material.opacity = 0.02 + (1 - daylight) * 0.68;
    stars.visible = daylight < 0.62 && state !== "menu";
  }
  const motes = scene.userData.motes;
  if (motes) {
    motes.position.set(camera.position.x, 0, camera.position.z);
    motes.rotation.y += delta * 0.008;
    motes.visible = state === "playing" && daylight < 0.48;
    motes.material.opacity = 0.16 + (1 - daylight) * 0.42;
  }
  const clockDisplay = $("timeOfDay");
  if (clockDisplay) {
    clockDisplay.classList.toggle("hidden", state === "menu" || state === "gameover");
    const totalMinutes = Math.floor((dayCycleTime / 300) * 24 * 60) % (24 * 60);
    const hour24 = Math.floor(totalMinutes / 60);
    const minute = totalMinutes % 60;
    const hour12 = hour24 % 12 || 12;
    const meridiem = hour24 < 12 ? "AM" : "PM";
    const label = daylight > 0.68 ? "DAY" : daylight > 0.34 ? "DUSK / DAWN" : "NIGHT";
    clockDisplay.textContent = (currentMode === "survival" ? label + " // " + hour12 + ":" + String(minute).padStart(2, "0") + " " + meridiem : "FIELD CONDITIONS") + " // " + weatherMode.toUpperCase();
  }
}
function updateWave(delta) {
  if (currentMode !== "survive") return;
  if (zombies.length === 0 && wave > 0 && state === "playing") {
    waveCountdown -= delta;
    if (waveCountdown <= 0) spawnWave();
    else $("objective").textContent = "NEXT WAVE IN " + Math.ceil(waveCountdown) + " SECONDS";
  }
}

function updateExploration(delta) {
  if (currentMode !== "survival" || state !== "playing") return;
  explorationSpawnTimer -= delta;
  const alive = zombies.filter(z => !z.dead).length;
  if (explorationSpawnTimer <= 0 && alive < currentDifficulty().exploreMax) {
    const remaining = currentDifficulty().exploreMax - alive;
    const amount = Math.min(1 + (Math.random() < 0.35 ? 1 : 0), remaining);
    for (let i = 0; i < amount; i++) spawnZombieAtDistance(19, 34);
    showMessage("MOVEMENT DETECTED NEARBY", 1.6);
    explorationSpawnTimer = currentDifficulty().exploreDelay + Math.random() * 9;
  }
  if (alive === 0) $("objective").textContent = "EXPLORE THE OUTSKIRTS // SEARCH FOR SUPPLIES";
  else $("objective").textContent = "EXPLORATION // " + alive + " INFECTED NEARBY";
}

function startGame() {
  initAudio();
  applyDifficulty();
  state = "playing";
  $("loadingScreen").classList.add("hidden");
  $("startScreen").classList.add("hidden");
  $("pauseScreen").classList.add("hidden");
  $("gameOverScreen").classList.add("hidden");
  $("inventoryScreen").classList.add("hidden");
  $("pauseBtn").classList.remove("hidden");
  const bg = $("bgMusic");
  if (bg) { bg.volume = 0.3; bg.play().catch(() => {}); }
  if (!isTouch && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  if (currentMode === "survive" && wave === 0) spawnWave();
  if (currentMode === "survival" && zombies.length === 0) {
    const initial = Math.min(3 + Math.floor(currentDifficulty().exploreMax / 3), currentDifficulty().exploreMax);
    for (let i = 0; i < initial; i++) spawnZombieAtDistance(18, 32);
    explorationSpawnTimer = currentDifficulty().exploreDelay;
    $("objective").textContent = "EXPLORE THE OUTSKIRTS // SEARCH FOR SUPPLIES";
    showMessage("NEW DISTRICT // FREE EXPLORATION", 2.4);
  }
  updateHUD();
}

function pauseGame() {
  if (state !== "playing") return;
  state = "paused";
  isFiring = false;
  isSprinting = false;
  player.velocityX = 0;
  player.velocityZ = 0;
  player.cameraBob = 0;
  playLoop("walkSound",false);
  playLoop("runSound",false);
  $("pauseScreen").classList.remove("hidden");
  const bg = $("bgMusic");
  if (bg) bg.pause();
  if (document.pointerLockElement) document.exitPointerLock();
}

function resumeGame() {
  if (state !== "paused") return;
  state = "playing";
  $("pauseScreen").classList.add("hidden");
  const bg = $("bgMusic");
  if (bg) bg.play().catch(() => {});
  if (!isTouch && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
}

function endGame() {
  state = "gameover";
  isFiring = false;
  isReloading = false;
  reloadRemaining = 0;
  reloadWeaponName = null;
  $("reloadBtn").classList.remove("active");
  $("reloadStatus").classList.remove("show");
  isSprinting = false;
  playLoop("walkSound",false);
  playLoop("runSound",false);
  const bg = $("bgMusic");
  if (bg) bg.pause();
  playSound("gameOverSound", 72, 0.35, "sawtooth", 0.04);
  if (document.pointerLockElement) document.exitPointerLock();
  $("finalCounterLabel").firstChild.textContent = currentMode === "survival" ? "MODE " : "WAVE ";
  $("finalWave").textContent = currentMode === "survival" ? "FREE" : wave;
  $("finalKills").textContent = kills;
  $("gameOverScreen").classList.remove("hidden");
}

function resetRun() {
  for (const zombie of zombies) scene.remove(zombie.group);
  zombies.length = 0;
  for (const pickup of pickups) scene.remove(pickup.group);
  pickups.length = 0;
  for (const particle of particles) scene.remove(particle.mesh);
  particles.length = 0;
  player.health = 100;
  player.stamina = 100;
  player.hunger = 100;
  player.thirst = 100;
  player.feetY = 0;
  player.velocityY = 0;
  player.velocityX = 0;
  player.velocityZ = 0;
  player.cameraBob = 0;
  player.bobPhase = 0;
  player.grounded = true;
  player.attackCooldown = 0;
  currentMode = selectedMode;
  camera.position.set(currentMode === "survival" ? 240 : 0, player.height, currentMode === "survival" ? 198 : 18);
  yaw = 0;
  pitch = 0;
  wave = 0;
  kills = 0;
  waveCountdown = 0;
  waveClearAwarded = false;
  money = 180;
  ownedWeapons.clear();
  for (const name of startingWeapons) ownedWeapons.add(name);
  weapons.pistol.ammo = 12; weapons.pistol.reserve = 60;
  weapons.shotgun.ammo = 6; weapons.shotgun.reserve = 30;
  weapons.revolver.ammo = 6; weapons.revolver.reserve = 24;
  weapons.rifle.ammo = 30; weapons.rifle.reserve = 90;
  weapons.smg.ammo = 36; weapons.smg.reserve = 108;
  weapons.sniper.ammo = 5; weapons.sniper.reserve = 20;
  player.velocityX = 0; player.velocityZ = 0; player.cameraBob = 0; player.bobPhase = 0;
  dayCycleTime = 150;
  weatherMode = "clear";
  weatherTimer = 42 + Math.random() * 24;
  randomEventTimer = 68 + Math.random() * 30;
  lightningTimer = 0;
  needWarningStage = 0;
  needsHudTimer = 0;
  backpackLevel = 0;
  for (const key of Object.keys(survivalInventory)) survivalInventory[key] = 0;
  Object.assign(survivalInventory, { food: 2, water: 2, wood: 2, scrap: 1, cloth: 1, medkit: 1 });
  weaponEquipment.optic = false;
  weaponEquipment.grip = false;
  weaponEquipment.flashlight = false;
  weaponAttachmentOwned.optic = false;
  weaponAttachmentOwned.grip = false;
  weaponAttachmentOwned.flashlight = false;
  updateWeaponAttachments();
  inspectTimer = 0;
  explorationSpawnTimer = currentDifficulty().exploreDelay;
  batSwingTimer = 0;
  recoil = 0;
  cameraRecoil = 0;
  isFiring = false;
  isSprinting = false;
  joystick.x = 0;
  joystick.y = 0;
  for (const key of Object.keys(keys)) keys[key] = false;
  isReloading = false;
  reloadRemaining = 0;
  reloadWeaponName = null;
  $("reloadBtn").classList.remove("active");
  $("reloadStatus").classList.remove("show");
  setWeapon("pistol",true);
  spawnInitialPickups();
  applyDifficulty();
  updateHUD();
  updateWeaponHUD();
  startGame();
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  const profile = graphicsProfiles[selectedGraphicsQuality] || graphicsProfiles.ultra;
  const ratio = Math.min(window.devicePixelRatio || 1, profile.pixelRatio);
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) {
    composer.setPixelRatio(ratio);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(),0.045);
  if (state === "playing") {
    updateMovement(delta);
    updateReload(delta);
    updatePhysics(delta);
    updateZombies(delta);
    updatePickups(delta);
    updateParticles(delta);
    updateWeaponAnimation(delta);
    updateWave(delta);
    updateExploration(delta);
    updateSurvivalNeeds(delta);
    updateWeatherEvents(delta);
    if (isFiring) shoot();
    if (messageTimer > 0) {
      messageTimer -= delta;
      if (messageTimer <= 0) $("message").classList.remove("show");
    }
    if (hitMarkerTimer > 0) {
      hitMarkerTimer -= delta;
      if (hitMarkerTimer <= 0) $("hitMarker").classList.remove("show");
    }
    if (damageFlashTimer > 0) {
      damageFlashTimer -= delta;
      if (damageFlashTimer <= 0) $("damageVignette").classList.remove("show");
    }
  }
  updateAtmosphere(delta);
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

function bindControls() {
  window.addEventListener("resize",onResize);
  window.addEventListener("keydown",(event) => {
    keys[event.code] = true;
    if (["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(event.code)) event.preventDefault();
    if (event.repeat) return;
    if (event.code === "Space") jump();
    if (event.code === "KeyR") reload();
    if (event.code === "KeyF") toggleFlashlight();
    if (event.code === "KeyE") useNearby();
    if (event.code === "KeyI") openInventory();
    if (event.code === "KeyV") inspectWeapon();
    if (event.code === "Escape" && state === "inventory") closeInventory();
    if (event.code === "Digit1") setWeapon("pistol");
    if (event.code === "Digit2") setWeapon("bat");
    if (event.code === "Digit3") setWeapon("shotgun");
    if (event.code === "Digit4") setWeapon("revolver");
    if (event.code === "Digit5") setWeapon("rifle");
    if (event.code === "Digit6") setWeapon("smg");
    if (event.code === "Digit7") setWeapon("sniper");
    if (event.code === "KeyB") openShop();
    if (event.code === "Escape" && state === "shop") closeShop();
    else if (event.code === "Escape" && state === "playing" && !isTouch) pauseGame();
  });
  window.addEventListener("keyup",(event) => { keys[event.code] = false; });
  document.addEventListener("mousemove",(event) => {
    if (state !== "playing" || isTouch || document.pointerLockElement !== renderer.domElement) return;
    yaw -= event.movementX*0.00225;
    pitch -= event.movementY*0.00215;
    pitch = THREE.MathUtils.clamp(pitch,-1.35,1.35);
  });
  renderer.domElement.addEventListener("click",() => {
    if (state === "playing" && !isTouch && document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
  });
  renderer.domElement.addEventListener("mousedown",(event) => {
    if (event.button === 0 && state === "playing" && !isTouch && document.pointerLockElement === renderer.domElement) {
      isFiring = true;
      shoot();
    }
  });
  window.addEventListener("mouseup",() => { isFiring = false; });
  document.addEventListener("pointerlockchange",() => {
    if (!isTouch && document.pointerLockElement !== renderer.domElement && state === "playing") pauseGame();
  });

  const joystickArea = $("joystickArea");
  const knob = $("joystickKnob");
  joystickArea.addEventListener("pointerdown",(event) => {
    event.preventDefault();
    joystickPointer = event.pointerId;
    joystickArea.setPointerCapture(event.pointerId);
    updateJoystick(event);
  });
  joystickArea.addEventListener("pointermove",(event) => {
    if (event.pointerId === joystickPointer) updateJoystick(event);
  });
  const releaseJoystick = (event) => {
    if (event.pointerId !== joystickPointer) return;
    joystickPointer = null;
    joystick.x = 0;
    joystick.y = 0;
    knob.style.transform = "translate(0px,0px)";
  };
  joystickArea.addEventListener("pointerup",releaseJoystick);
  joystickArea.addEventListener("pointercancel",releaseJoystick);

  const lookArea = $("lookArea");
  lookArea.addEventListener("pointerdown",(event) => {
    event.preventDefault();
    mobileLookPointer = event.pointerId;
    mobileLookX = event.clientX;
    mobileLookY = event.clientY;
    lookArea.setPointerCapture(event.pointerId);
  });
  lookArea.addEventListener("pointermove",(event) => {
    if (event.pointerId !== mobileLookPointer || state !== "playing") return;
    const dx = event.clientX-mobileLookX;
    const dy = event.clientY-mobileLookY;
    mobileLookX = event.clientX;
    mobileLookY = event.clientY;
    yaw -= dx*0.0042;
    pitch = THREE.MathUtils.clamp(pitch-dy*0.0034,-1.35,1.35);
  });
  const endLook = (event) => { if (event.pointerId === mobileLookPointer) mobileLookPointer = null; };
  lookArea.addEventListener("pointerup",endLook);
  lookArea.addEventListener("pointercancel",endLook);

  const bindTap = (id, callback) => $(id).addEventListener("pointerdown",(event) => { event.preventDefault(); event.stopPropagation(); if (state === "playing") callback(); });
  bindTap("jumpBtn",jump);
  bindTap("reloadBtn",reload);
  bindTap("flashlightBtn",toggleFlashlight);
  bindTap("switchWeaponBtn",cycleWeapon);
  bindTap("useBtn",useNearby);
  bindTap("inspectBtn",inspectWeapon);
  $("inventoryBtn").addEventListener("pointerdown", (event) => { event.preventDefault(); event.stopPropagation(); openInventory(); });
  $("closeInventoryBtn").addEventListener("click", closeInventory);
  $("inventoryScreen").addEventListener("click", (event) => {
    const useButton = event.target.closest("[data-use]");
    const craftButton = event.target.closest("[data-craft]");
    const attachButton = event.target.closest("[data-attach]");
    if (useButton) useInventoryItem(useButton.dataset.use);
    if (craftButton && !craftButton.disabled) craftItem(craftButton.dataset.craft);
    if (attachButton) toggleWeaponAttachment(attachButton.dataset.attach);
  });
  $("shopBtn").addEventListener("pointerdown", (event) => { event.preventDefault(); event.stopPropagation(); openShop(); });
  $("closeShopBtn").addEventListener("click", closeShop);
  $("shopItems").addEventListener("click", (event) => {
    const button = event.target.closest("[data-shop-item]");
    if (button) buyShopItem(button.dataset.shopItem);
  });

  const sprintButton = $("sprintBtn");
  sprintButton.addEventListener("pointerdown",(event) => { event.preventDefault(); event.stopPropagation(); isSprinting = true; sprintButton.classList.add("active"); });
  const stopSprint = () => { isSprinting = false; sprintButton.classList.remove("active"); };
  sprintButton.addEventListener("pointerup",stopSprint);
  sprintButton.addEventListener("pointercancel",stopSprint);
  sprintButton.addEventListener("pointerleave",stopSprint);

  const shootButton = $("shootBtn");
  shootButton.addEventListener("pointerdown",(event) => { event.preventDefault(); event.stopPropagation(); if (state !== "playing") return; isFiring = true; shootButton.classList.add("active"); shoot(); });
  const stopFire = () => { isFiring = false; shootButton.classList.remove("active"); };
  shootButton.addEventListener("pointerup",stopFire);
  shootButton.addEventListener("pointercancel",stopFire);
  shootButton.addEventListener("pointerleave",stopFire);

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedMode = button.dataset.mode;
      document.querySelectorAll("[data-mode]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("selected", active);
        item.setAttribute("aria-pressed", String(active));
      });
    });
  });
  document.querySelectorAll("[data-difficulty]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedDifficulty = button.dataset.difficulty;
      document.querySelectorAll("[data-difficulty]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("selected", active);
        item.setAttribute("aria-pressed", String(active));
      });
    });
  });
  document.querySelectorAll("[data-graphics]").forEach((button) => {
    button.addEventListener("click", () => applyGraphicsQuality(button.dataset.graphics, false));
  });

  $("startBtn").addEventListener("click", resetRun);
  $("howToPlayBtn").addEventListener("click", () => {
    $("startScreen").classList.add("hidden");
    $("howToPlayScreen").classList.remove("hidden");
  });
  $("backToMenuBtn").addEventListener("click", () => {
    $("howToPlayScreen").classList.add("hidden");
    $("startScreen").classList.remove("hidden");
  });
  $("resumeBtn").addEventListener("click",resumeGame);
  $("pauseBtn").addEventListener("click",pauseGame);
  $("restartBtn").addEventListener("click",resetRun);
  $("pauseMenuBtn").addEventListener("click",returnToMenu);
  $("gameOverMenuBtn").addEventListener("click",returnToMenu);
}

function returnToMenu() {
  if (document.pointerLockElement) document.exitPointerLock();
  state = "menu";
  isFiring = false;
  isSprinting = false;
  joystick.x = 0;
  joystick.y = 0;
  for (const key of Object.keys(keys)) keys[key] = false;
  playLoop("walkSound", false);
  playLoop("runSound", false);
  const bg = $("bgMusic");
  if (bg) bg.pause();
  $("pauseScreen").classList.add("hidden");
  $("gameOverScreen").classList.add("hidden");
  $("howToPlayScreen").classList.add("hidden");
  $("shopScreen").classList.add("hidden");
  $("inventoryScreen").classList.add("hidden");
  $("startScreen").classList.remove("hidden");
  $("pauseBtn").classList.add("hidden");
}

function updateJoystick(event) {
  const rect = $("joystickArea").getBoundingClientRect();
  const centerX = rect.left+rect.width/2;
  const centerY = rect.top+rect.height/2;
  let dx = event.clientX-centerX;
  let dy = event.clientY-centerY;
  const max = 42;
  const distance = Math.hypot(dx,dy);
  if (distance > max) { dx = dx/distance*max; dy = dy/distance*max; }
  joystick.x = dx/max;
  joystick.y = dy/max;
  $("joystickKnob").style.transform = `translate(${dx}px,${dy}px)`;
}

function cycleWeapon() {
  const order = ["pistol", "bat", "shotgun", "revolver", "rifle", "smg", "sniper"].filter(name => ownedWeapons.has(name));
  const index = order.indexOf(currentWeapon);
  setWeapon(order[(index + 1) % order.length]);
}

function toggleFlashlight() {
  flashlightOn = !flashlightOn;
  models.flashlight.visible = flashlightOn;
  updateWeaponAttachments();
  $("flashlightBtn").classList.toggle("active",flashlightOn);
  showMessage(flashlightOn ? "FLASHLIGHT ON" : "FLASHLIGHT OFF",0.8);
  tone(flashlightOn?430:250,0.05,"sine",0.018);
}

function initialize() {
  createWorld();
  createExplorationMap();
  applyGraphicsQuality(selectedGraphicsQuality, false);
  camera.position.set(0, player.height, 18);
  camera.lookAt(0,player.height,0);
  yaw = 0;
  pitch = 0;
  models.flashlight.visible = true;
  currentMode = selectedMode;
  spawnInitialPickups();
  applyDifficulty();
  updateHUD();
  updateWeaponHUD();
  $("pauseBtn").classList.add("hidden");
  bindControls();
  $("loadingScreen").classList.add("hidden");
  animate();
}

initialize();
