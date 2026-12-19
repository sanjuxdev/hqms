import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export const CAMERA_PRESETS = {
  overview: { pos: [18, 16, 18], target: [0, 0, 0] },
  waiting: { pos: [7, 10, 12], target: [-2, 0, 2] },
  doctors: { pos: [14, 10, -4], target: [5, 0, -4] },
};

export const CLINIC_ZONES = {
  entrance: new THREE.Vector3(-10, 0, 8),
  kiosk: new THREE.Vector3(-7, 0, 5),
  exit: new THREE.Vector3(10, 0, -8),
  seats: [],
  rooms: [
    new THREE.Vector3(5, 0, -6),
    new THREE.Vector3(5, 0, -2),
    new THREE.Vector3(5, 0, 2),
  ],
};

for (let row = 0; row < 4; row += 1) {
  for (let col = 0; col < 6; col += 1) {
    CLINIC_ZONES.seats.push(new THREE.Vector3(-5 + col * 1.4, 0, -1 + row * 1.6));
  }
}

function makeBox(w, h, d, color, opacity = 1) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.65,
    metalness: 0.15,
    transparent: opacity < 1,
    opacity,
  });
  return new THREE.Mesh(geo, mat);
}

export function createClinicScene(canvas) {
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return null;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07101e);
  scene.fog = new THREE.FogExp2(0x07101e, 0.018);

  const camera = new THREE.PerspectiveCamera(
    40,
    window.innerWidth / window.innerHeight,
    0.1,
    120
  );
  camera.position.set(28, 24, 28);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 8;
  controls.maxDistance = 42;
  controls.maxPolarAngle = Math.PI / 2.15;

  const ambient = new THREE.AmbientLight(0x94a3b8, 0.9);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xe2e8f0, 1.4);
  keyLight.position.set(14, 24, 12);
  scene.add(keyLight);

  const cyanFill = new THREE.PointLight(0x22d3ee, 1.2, 30);
  cyanFill.position.set(-6, 5, 4);
  scene.add(cyanFill);

  const floor = makeBox(26, 0.2, 20, 0x0b1628);
  floor.position.y = -0.1;
  scene.add(floor);

  const grid = new THREE.GridHelper(26, 26, 0x1e3a5f, 0x11223d);
  grid.position.y = 0.01;
  scene.add(grid);

  const entrancePad = makeBox(2.4, 0.06, 2.4, 0x22d3ee, 0.35);
  entrancePad.position.copy(CLINIC_ZONES.entrance).setY(0.03);
  scene.add(entrancePad);

  const kiosk = makeBox(1.2, 1.5, 0.8, 0x1e293b);
  kiosk.position.copy(CLINIC_ZONES.kiosk).setY(0.75);
  scene.add(kiosk);

  for (const seatPos of CLINIC_ZONES.seats) {
    const seat = makeBox(0.7, 0.28, 0.7, 0x1e293b);
    seat.position.copy(seatPos).setY(0.14);
    scene.add(seat);
  }

  for (const roomPos of CLINIC_ZONES.rooms) {
    const room = makeBox(3.4, 1.8, 3.0, 0x0f213d, 0.6);
    room.position.copy(roomPos).setY(0.9);
    scene.add(room);
  }

  const exitPad = makeBox(2.4, 0.06, 2.4, 0x22d3ee, 0.35);
  exitPad.position.copy(CLINIC_ZONES.exit).setY(0.03);
  scene.add(exitPad);

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  window.addEventListener("resize", resize);

  return { scene, camera, renderer, controls };
}
