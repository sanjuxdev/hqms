/**
 * Architectural 5-story hospital exterior, campus grounds, and surrounding
 * virtual earth world for Live 3D ("all" + "building" mode).
 */

import * as THREE from "three";
import type { HospitalFloorSpec } from "./hospitalFloors";

function meshBox(
  width: number,
  height: number,
  depth: number,
  color: number,
  options?: {
    opacity?: number;
    roughness?: number;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
  },
): THREE.Mesh {
  const opacity = options?.opacity ?? 1;
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: options?.roughness ?? 0.68,
    metalness: options?.metalness ?? 0.08,
    transparent: opacity < 1,
    opacity,
    emissive: options?.emissive ?? 0x000000,
    emissiveIntensity: options?.emissiveIntensity ?? 0,
    depthWrite: opacity >= 0.7,
  });
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
}

function makeCrownSignTexture(text: string, subtitle?: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1400;
  canvas.height = 300;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#18181b";
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 28);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#d8c3a5";
    ctx.stroke();

    ctx.fillStyle = "#ef4444";
    ctx.fillRect(72, 118, 128, 64);
    ctx.fillRect(104, 86, 64, 128);

    ctx.fillStyle = "#f7f4c8";
    ctx.font = `800 92px "Inter Variable", "Inter", system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 236, subtitle ? 128 : 152, canvas.width - 280);

    if (subtitle) {
      ctx.fillStyle = "#e7e0d4";
      ctx.font = `600 40px "JetBrains Mono Variable", ui-monospace, monospace`;
      ctx.fillText(subtitle, 244, 224);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

function makeHelipadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#4b5563";
    ctx.fillRect(0, 0, 512, 512);

    ctx.beginPath();
    ctx.arc(256, 256, 214, 0, Math.PI * 2);
    ctx.fillStyle = "#374151";
    ctx.fill();
    ctx.lineWidth = 18;
    ctx.strokeStyle = "#f7f4c8";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(256, 256, 178, 0, Math.PI * 2);
    ctx.lineWidth = 6;
    ctx.setLineDash([20, 16]);
    ctx.strokeStyle = "rgba(255, 253, 249, 0.72)";
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#fffdf9";
    ctx.font = `800 220px "Inter Variable", "Inter", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("H", 256, 266);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, "#68a8de");
    grad.addColorStop(0.28, "#9fd0f2");
    grad.addColorStop(0.49, "#e6f2fa");
    grad.addColorStop(0.54, "#dce9d3");
    grad.addColorStop(1.0, "#8ea97d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTree(x: number, z: number, scale = 1, kind: "round" | "pine" = "round"): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.28 * scale, 1.7 * scale, 8),
    new THREE.MeshStandardMaterial({ color: 0x6b5643, roughness: 0.92 }),
  );
  trunk.position.y = 0.85 * scale;
  trunk.castShadow = true;
  g.add(trunk);

  if (kind === "pine") {
    const tiers: Array<[number, number, number, number]> = [
      [1.3, 2.2, 2.2, 0x4f7553],
      [1.0, 1.9, 3.35, 0x5d8461],
      [0.68, 1.4, 4.35, 0x6d9670],
    ];
    for (const [r, h, y, col] of tiers) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(r * scale, h * scale, 8),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 }),
      );
      cone.position.y = y * scale;
      cone.castShadow = true;
      g.add(cone);
    }
  } else {
    const lower = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.18 * scale, 1),
      new THREE.MeshStandardMaterial({ color: 0x678a5d, roughness: 0.88 }),
    );
    lower.position.y = 2.35 * scale;
    lower.castShadow = true;
    g.add(lower);

    const upper = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.84 * scale, 1),
      new THREE.MeshStandardMaterial({ color: 0x82a775, roughness: 0.88 }),
    );
    upper.position.set(0.32 * scale, 3.15 * scale, -0.15 * scale);
    upper.castShadow = true;
    g.add(upper);
  }

  g.position.set(x, -0.35, z);
  return g;
}

function makeLampPost(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.09, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.4 }),
  );
  pole.position.y = 1.6;
  pole.castShadow = true;
  g.add(pole);

  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xfde68a,
      emissiveIntensity: 0.5,
      roughness: 0.25,
    }),
  );
  globe.position.y = 3.3;
  g.add(globe);

  g.position.set(x, -0.35, z);
  return g;
}

function makeCar(x: number, z: number, color: number, rotY = 0): THREE.Group {
  const g = new THREE.Group();
  const chassis = meshBox(2.0, 0.62, 4.0, color, { roughness: 0.35, metalness: 0.25 });
  chassis.position.set(0, 0.55, 0);
  chassis.castShadow = true;
  g.add(chassis);

  const cabin = meshBox(1.74, 0.55, 2.15, 0xfafaf9, { roughness: 0.28, metalness: 0.2 });
  cabin.position.set(0, 1.08, -0.15);
  cabin.castShadow = true;
  g.add(cabin);

  const glass = meshBox(1.78, 0.36, 1.92, 0x334155, { roughness: 0.15, metalness: 0.6 });
  glass.position.set(0, 1.08, -0.15);
  g.add(glass);

  for (const [wx, wz] of [
    [-0.96, -1.2],
    [0.96, -1.2],
    [-0.96, 1.2],
    [0.96, 1.2],
  ]) {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 }),
    );
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.32, wz);
    g.add(wheel);
  }

  g.position.set(x, -0.26, z);
  g.rotation.y = rotY;
  return g;
}

function makeAmbulance(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const body = meshBox(4.3, 1.55, 2.0, 0xfffdf9, { roughness: 0.35, metalness: 0.15 });
  body.position.set(0, 1.22, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const cab = meshBox(1.3, 1.0, 1.92, 0xfffdf9, { roughness: 0.35, metalness: 0.15 });
  cab.position.set(-2.45, 0.94, 0);
  cab.castShadow = true;
  g.add(cab);

  const windshield = meshBox(0.08, 0.62, 1.66, 0x334155, { roughness: 0.15, metalness: 0.6 });
  windshield.position.set(-2.22, 1.44, 0);
  g.add(windshield);

  const stripe = meshBox(4.36, 0.24, 2.04, 0xef4444);
  stripe.position.set(0, 1.05, 0);
  g.add(stripe);

  for (const sideZ of [-1.02, 1.02]) {
    const ch = meshBox(0.58, 0.16, 0.04, 0xef4444);
    const cv = meshBox(0.16, 0.58, 0.04, 0xef4444);
    ch.position.set(0.4, 1.52, sideZ);
    cv.position.set(0.4, 1.52, sideZ);
    g.add(ch, cv);
  }

  const lightL = meshBox(0.28, 0.16, 0.55, 0xef4444, { emissive: 0xef4444, emissiveIntensity: 0.7 });
  const lightR = meshBox(0.28, 0.16, 0.55, 0x3b82f6, { emissive: 0x3b82f6, emissiveIntensity: 0.55 });
  lightL.position.set(-1.7, 2.08, -0.35);
  lightR.position.set(-1.7, 2.08, 0.35);
  g.add(lightL, lightR);

  for (const [wx, wz] of [
    [-2.05, -0.92],
    [-2.05, 0.92],
    [1.25, -0.92],
    [1.25, 0.92],
  ]) {
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.26, 14),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 }),
    );
    tire.rotation.x = Math.PI / 2;
    tire.position.set(wx, 0.42, wz);
    tire.castShadow = true;
    g.add(tire);
  }

  for (const hz of [-0.62, 0.62]) {
    const lamp = meshBox(0.08, 0.22, 0.34, 0xfef3c7, { emissive: 0xfef08a, emissiveIntensity: 0.7 });
    lamp.position.set(-3.12, 0.85, hz);
    g.add(lamp);
  }

  g.position.set(x, -0.26, z);
  return g;
}

function makeNeighborBuilding(
  x: number,
  z: number,
  w: number,
  h: number,
  d: number,
  bodyColor: number,
  roofColor: number,
  floors = 2,
): THREE.Group {
  const g = new THREE.Group();
  const body = meshBox(w, h, d, bodyColor, { roughness: 0.78 });
  body.position.set(0, h / 2, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const parapet = meshBox(w + 0.4, 0.45, d + 0.4, roofColor, { roughness: 0.68 });
  parapet.position.set(0, h + 0.22, 0);
  g.add(parapet);

  // Subtle architectural window strips on every floor.
  for (let f = 0; f < floors; f += 1) {
    const wy = 1.4 + f * (h / floors);
    if (wy > h - 0.8) continue;
    const stripZ = meshBox(w - 1.4, 0.95, d + 0.08, 0x8fb0c4, {
      roughness: 0.2,
      metalness: 0.38,
    });
    stripZ.position.set(0, wy, 0);
    g.add(stripZ);
    const stripX = meshBox(w + 0.08, 0.95, d - 1.4, 0x8fb0c4, {
      roughness: 0.2,
      metalness: 0.38,
    });
    stripX.position.set(0, wy, 0);
    g.add(stripX);
  }

  g.position.set(x, -0.35, z);
  return g;
}

function makeCloudCluster(x: number, y: number, z: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 0.9,
  });
  const puffs: Array<[number, number, number, number]> = [
    [0, 0, 0, 3.2],
    [2.8, -0.4, 0.5, 2.4],
    [-2.7, -0.5, -0.3, 2.3],
    [1.1, 1.0, -0.4, 2.2],
    [-1.1, 0.6, 0.6, 2.0],
  ];
  for (const [px, py, pz, r] of puffs) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r * scale, 1), mat);
    puff.scale.set(1.25, 0.62, 0.9);
    puff.position.set(px * scale, py * scale, pz * scale);
    g.add(puff);
  }
  g.position.set(x, y, z);
  return g;
}

/**
 * Expansive virtual earth world: daytime sky dome, drifting clouds, rolling green
 * horizon hills, continuous city boulevard & cross avenue, parking lot with cars,
 * courtyard fountain garden, neighbor medical district, ambulance bay & landscaping.
 */
export function buildVirtualEarthWorld(): { group: THREE.Group; clouds: THREE.Group } {
  const world = new THREE.Group();

  // Gradient daytime sky dome surrounding the entire virtual world.
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(220, 32, 20),
    new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false }),
  );
  world.add(skyDome);

  // Gently drifting fluffy white clouds high above the hospital.
  const clouds = new THREE.Group();
  const cloudSpots: Array<[number, number, number, number]> = [
    [-46, 52, -38, 1.3],
    [28, 56, -54, 1.5],
    [68, 48, -10, 1.1],
    [-70, 50, 18, 1.2],
    [-6, 62, 42, 1.05],
    [48, 58, 36, 1.25],
  ];
  for (const [cx, cy, cz, sc] of cloudSpots) {
    clouds.add(makeCloudCluster(cx, cy, cz, sc));
  }
  world.add(clouds);

  // Vast earth meadow ground extending seamlessly to the sky horizon.
  const earth = new THREE.Mesh(
    new THREE.CircleGeometry(215, 64),
    new THREE.MeshStandardMaterial({ color: 0xaec69c, roughness: 0.95, metalness: 0 }),
  );
  earth.rotation.x = -Math.PI / 2;
  earth.position.set(0, -0.35, 0);
  earth.receiveShadow = true;
  world.add(earth);

  // Gentle rolling distant hills ringing the entire horizon so no hard edge exists.
  const hillConfigs: Array<[number, number, number, number, number]> = [
    [-95, -92, 44, 16, 0x8ea97d],
    [-28, -118, 52, 20, 0x95b184],
    [52, -108, 48, 18, 0x8ca67a],
    [118, -58, 42, 16, 0x93ae82],
    [122, 34, 46, 15, 0x8fa97e],
    [72, 108, 50, 17, 0x97b385],
    [-18, 118, 54, 19, 0x8aa478],
    [-96, 86, 46, 16, 0x92ad81],
    [-124, 12, 44, 17, 0x8ea97d],
  ];
  for (const [hx, hz, radius, height, color] of hillConfigs) {
    const hill = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 18, 12),
      new THREE.MeshStandardMaterial({ color, roughness: 0.96, metalness: 0 }),
    );
    hill.scale.set(1.2, height / radius, 1.0);
    hill.position.set(hx, -height * 0.28, hz);
    world.add(hill);
  }

  // Main Hospital Campus landscaped lawn apron sized for the expanded 42×30 building.
  const campusLawn = meshBox(86, 0.04, 62, 0xc3d6b3, { roughness: 0.94, metalness: 0 });
  campusLawn.position.set(0.0, -0.34, 0.5);
  campusLawn.receiveShadow = true;
  world.add(campusLawn);

  // Warm limestone walkway plaza immediately surrounding the 42×30 hospital building.
  const plaza = meshBox(50.0, 0.06, 36.8, 0xe8e1d4, { roughness: 0.85 });
  plaza.position.set(0.0, -0.31, -0.2);
  plaza.receiveShadow = true;
  world.add(plaza);

  // Continuous Main Boulevard running far past the horizon East ↔ West.
  const mainRoad = meshBox(320, 0.05, 8.8, 0x4b5058, { roughness: 0.88, metalness: 0.04 });
  mainRoad.position.set(0, -0.295, 24.4);
  mainRoad.receiveShadow = true;
  world.add(mainRoad);

  // Continuous Cross Avenue running North ↔ South on the East side of the campus.
  const crossRoad = meshBox(7.8, 0.052, 260, 0x4b5058, { roughness: 0.88, metalness: 0.04 });
  crossRoad.position.set(44.5, -0.293, 0);
  crossRoad.receiveShadow = true;
  world.add(crossRoad);

  // Sidewalks framing the Main Boulevard & Cross Avenue.
  const northWalk = meshBox(320, 0.07, 1.9, 0xd9d2c5, { roughness: 0.86 });
  northWalk.position.set(0, -0.285, 19.05);
  northWalk.receiveShadow = true;
  world.add(northWalk);
  const southWalk = meshBox(320, 0.07, 1.9, 0xd9d2c5, { roughness: 0.86 });
  southWalk.position.set(0, -0.285, 29.75);
  southWalk.receiveShadow = true;
  world.add(southWalk);

  // Dashed yellow-cream boulevard lane dividers.
  for (let dx = -120; dx <= 120; dx += 6.2) {
    if (Math.abs(dx - 44.5) < 5.5) continue;
    const dash = meshBox(2.8, 0.02, 0.22, 0xf7f4c8);
    dash.position.set(dx, -0.265, 24.4);
    world.add(dash);
  }
  for (let dz = -110; dz <= 110; dz += 6.2) {
    if (Math.abs(dz - 24.4) < 5.8) continue;
    const dash = meshBox(0.22, 0.02, 2.8, 0xf7f4c8);
    dash.position.set(44.5, -0.263, dz);
    world.add(dash);
  }

  // Zebra crosswalk straight into the Main Entrance portico.
  for (let cx = -2.2; cx <= 2.2; cx += 0.95) {
    const stripe = meshBox(0.48, 0.02, 6.8, 0xfffdf9);
    stripe.position.set(cx, -0.262, 24.4);
    world.add(stripe);
  }

  // Hospital Visitor Parking Lot on the West side of the expanded building.
  const lotPad = meshBox(16.0, 0.055, 22.0, 0x474c54, { roughness: 0.88 });
  lotPad.position.set(-34.2, -0.29, 3.0);
  lotPad.receiveShadow = true;
  world.add(lotPad);
  for (let pz = -5.5; pz <= 11.5; pz += 3.2) {
    const lineL = meshBox(5.2, 0.02, 0.14, 0xfffdf9);
    lineL.position.set(-39.2, -0.258, pz);
    world.add(lineL);
    const lineR = meshBox(5.2, 0.02, 0.14, 0xfffdf9);
    lineR.position.set(-29.2, -0.258, pz);
    world.add(lineR);
  }
  const cars: Array<[number, number, number, number]> = [
    [-39.2, -3.9, 0x6780d9, Math.PI / 2],
    [-39.2, -0.7, 0xd9826c, Math.PI / 2],
    [-39.2, 5.7, 0x45a37e, Math.PI / 2],
    [-39.2, 8.9, 0xe2e8f0, Math.PI / 2],
    [-29.2, -3.9, 0xd4a437, -Math.PI / 2],
    [-29.2, 2.5, 0x334155, -Math.PI / 2],
    [-29.2, 8.9, 0x8d6ec4, -Math.PI / 2],
  ];
  for (const [cx, cz, col, rot] of cars) {
    world.add(makeCar(cx, cz, col, rot));
  }

  // Emergency ambulance bay & parked Ambulance immediately outside the East Emergency awning.
  const bayPad = meshBox(9.6, 0.05, 4.6, 0x3f434a, { roughness: 0.86 });
  bayPad.position.set(13.2, -0.28, 16.5);
  bayPad.receiveShadow = true;
  world.add(bayPad);
  const bayLine = meshBox(9.8, 0.025, 0.28, 0xef4444);
  bayLine.position.set(13.2, -0.255, 14.35);
  world.add(bayLine);
  world.add(makeAmbulance(13.2, 16.6));

  // Moving-feel boulevard cars driving peacefully along the main avenue.
  world.add(makeCar(-16.5, 26.6, 0x64748b, Math.PI / 2));
  world.add(makeCar(23.5, 22.2, 0xd9826c, -Math.PI / 2));

  // Healing Courtyard Garden & Fountain on the East plaza between hospital and cross avenue.
  const gardenPad = meshBox(11.5, 0.05, 18.5, 0xd6e1cc, { roughness: 0.92 });
  gardenPad.position.set(32.5, -0.30, -2.5);
  gardenPad.receiveShadow = true;
  world.add(gardenPad);

  const pathV = meshBox(2.2, 0.055, 18.0, 0xe8e0d0);
  pathV.position.set(32.5, -0.285, -2.5);
  world.add(pathV);
  const pathH = meshBox(11.0, 0.055, 2.2, 0xe8e0d0);
  pathH.position.set(32.5, -0.285, -2.5);
  world.add(pathH);

  const fountainRim = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 2.75, 0.55, 24),
    new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.72 }),
  );
  fountainRim.position.set(32.5, -0.02, -2.5);
  fountainRim.castShadow = true;
  world.add(fountainRim);
  const pool = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.25, 0.12, 24),
    new THREE.MeshStandardMaterial({
      color: 0x6fb3d2,
      roughness: 0.12,
      metalness: 0.35,
      emissive: 0x3b82a6,
      emissiveIntensity: 0.18,
    }),
  );
  pool.position.set(32.5, 0.22, -2.5);
  world.add(pool);
  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.35, 1.35, 12),
    new THREE.MeshStandardMaterial({ color: 0xd5cdc0, roughness: 0.65 }),
  );
  spout.position.set(32.5, 0.68, -2.5);
  world.add(spout);

  // Entry monument sign along the west boulevard edge.
  const signBase = meshBox(5.2, 0.45, 0.75, 0xd8c3a5);
  signBase.position.set(-16.2, -0.12, 19.6);
  world.add(signBase);
  const signPanel = new THREE.Mesh(
    new THREE.BoxGeometry(4.8, 1.6, 0.38),
    new THREE.MeshStandardMaterial({
      map: makeCrownSignTexture("VITA HEALTHCARE", "24/7 EMERGENCY & OPD"),
      roughness: 0.4,
      metalness: 0.15,
    }),
  );
  signPanel.position.set(-16.2, 0.88, 19.6);
  signPanel.castShadow = true;
  world.add(signPanel);

  // Neighboring virtual medical district & town buildings (open boulevard front for unobstructed hospital view).
  world.add(makeNeighborBuilding(-52, 4, 15, 7.5, 22, 0xe4ddd0, 0xccc2b2, 2)); // Staff Parking Structure
  world.add(makeNeighborBuilding(-26, -38, 20, 9.0, 14, 0xe8dfd1, 0xcfc5b4, 2)); // Rehabilitation Wing
  world.add(makeNeighborBuilding(12, -40, 24, 10.5, 15, 0xe0e8de, 0xc5d2c3, 3)); // Medical College Block
  world.add(makeNeighborBuilding(58, -14, 18, 12.0, 16, 0xe8e2d9, 0xd0c6b7, 3)); // East Commercial Plaza
  world.add(makeNeighborBuilding(58, 36, 16, 8.0, 14, 0xeae1d3, 0xd1c6b4, 2)); // South Town Clinic

  // Trimmed entrance hedges flanking the main front plaza.
  for (const hx of [-9.4, -7.2, 3.6, 5.8]) {
    const hedge = meshBox(1.85, 0.72, 0.85, 0x719264, { roughness: 0.9 });
    hedge.position.set(hx, 0.04, 14.3);
    hedge.castShadow = true;
    world.add(hedge);
  }

  // Lush mix of rounded deciduous & evergreen pine trees framing the campus & avenues.
  const trees: Array<[number, number, number, "round" | "pine"]> = [
    [-22.5, -16.5, 1.15, "round"],
    [-34.0, -15.5, 1.25, "pine"],
    [-40.5, -5.0, 1.1, "round"],
    [-41.0, 10.5, 1.0, "pine"],
    [-10.0, -21.0, 1.15, "pine"],
    [3.5, -21.5, 1.25, "round"],
    [16.0, -20.5, 1.1, "pine"],
    [28.0, -14.5, 1.0, "round"],
    [32.5, 4.5, 0.95, "round"],
    [25.5, 10.5, 0.92, "pine"],
    [-38.0, 30.5, 1.2, "round"],
    [-5.0, 32.0, 1.05, "round"],
    [30.5, 31.5, 1.15, "pine"],
    [47.5, 4.0, 1.15, "round"],
    [47.5, 10.5, 1.0, "pine"],
    [48.5, -34.0, 1.3, "pine"],
    [-44.0, -30.0, 1.35, "pine"],
    [-64.0, -22.0, 1.4, "round"],
    [68.0, -36.0, 1.45, "pine"],
    [72.0, 14.0, 1.35, "round"],
  ];
  for (const [tx, tz, sc, kind] of trees) {
    world.add(makeTree(tx, tz, sc, kind));
  }

  // Lamp posts lining both sides of the main boulevard.
  for (const lx of [-28, -16, -6, 3, 18, 28, 46]) {
    world.add(makeLampPost(lx, 14.8));
  }

  return { group: world, clouds };
}

/**
 * Full 5-story architectural hospital building frame, 4-sided solid limestone &
 * reflective glass curtain walls, projecting atrium tower, grand portico,
 * rooftop parapet deck, skylight, HVAC penthouse, solar array, helipad & crown sign.
 */
export function buildHospitalExteriorShell(
  floors: HospitalFloorSpec[],
  floorSpacing: number,
  showFullShell: boolean,
): THREE.Group {
  const shell = new THREE.Group();
  const topSlabY = floors.length * floorSpacing;
  const totalHeight = topSlabY + 0.4;

  // Heavy limestone corner structural piers wrapping the expanded 42×30 tower.
  for (const [px, pz] of [
    [-21.05, -15.25],
    [21.05, -15.25],
    [-21.05, 14.85],
    [21.05, 14.85],
  ]) {
    const pier = meshBox(1.1, totalHeight, 1.1, 0xe2d9ca, { roughness: 0.72 });
    pier.position.set(px, totalHeight / 2 - 0.32, pz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    shell.add(pier);
  }

  // Per-floor exterior spandrel bands + outward-facing reflective glass curtain walls.
  floors.forEach((floorSpec, idx) => {
    const yBase = idx * floorSpacing;
    const midY = yBase + floorSpacing / 2;

    if (showFullShell) {
      const windowBandH = floorSpacing - 1.75;
      const spandrelH = 1.1;

      const makeFacadeSide = (
        width: number,
        posX: number,
        posZ: number,
        rotY: number,
      ) => {
        const side = new THREE.Group();
        side.userData.floorId = floorSpec.id;
        side.position.set(posX, yBase, posZ);
        side.rotation.y = rotY; // local +Z always faces OUTWARD from the building!

        // Solid lower sill spandrel band.
        const sill = meshBox(width, spandrelH, 0.36, 0xf2ede3, { roughness: 0.72 });
        sill.position.set(0, spandrelH / 2, 0);
        sill.castShadow = true;
        sill.receiveShadow = true;
        side.add(sill);

        // Colored floor-accent fascia stripe right under the windows.
        const band = meshBox(width + 0.08, 0.16, 0.42, floorSpec.accentColor, { roughness: 0.5 });
        band.position.set(0, spandrelH + 0.04, 0);
        side.add(band);

        // Solid upper lintel spandrel band.
        const lintelH = floorSpacing - spandrelH - windowBandH;
        const lintel = meshBox(width, lintelH, 0.36, 0xeae3d6, { roughness: 0.72 });
        lintel.position.set(0, floorSpacing - lintelH / 2, 0);
        lintel.castShadow = true;
        side.add(lintel);

        // Solid lit interior backing strip inside the glass so building casts one crisp shadow.
        const backing = meshBox(width - 0.6, windowBandH, 0.1, idx === 0 ? 0xfff8e1 : 0xdfebf4, {
          emissive: idx === 0 ? 0xfde68a : 0xcadceb,
          emissiveIntensity: idx === 0 ? 0.24 : 0.12,
          roughness: 0.5,
        });
        backing.position.set(0, spandrelH + windowBandH / 2, -0.14);
        backing.castShadow = true;
        side.add(backing);

        // Outward-facing slate-blue reflective curtain-wall glazing.
        const glass = meshBox(width - 0.5, windowBandH, 0.12, 0x5f8aa3, {
          opacity: 0.64,
          roughness: 0.12,
          metalness: 0.52,
        });
        glass.position.set(0, spandrelH + windowBandH / 2, 0.04);
        side.add(glass);

        // Outward-facing dark charcoal architectural mullions.
        const step = 3.2;
        for (let mx = -width / 2 + 1.6; mx <= width / 2 - 1.2; mx += step) {
          const mullion = meshBox(0.14, windowBandH + 0.08, 0.24, 0x27272a, {
            roughness: 0.4,
            metalness: 0.45,
          });
          mullion.position.set(mx, spandrelH + windowBandH / 2, 0.08);
          side.add(mullion);
        }

        // Solid limestone corner shoulder pilasters left & right.
        for (const sx of [-width / 2 + 0.45, width / 2 - 0.45]) {
          const shoulder = meshBox(0.9, floorSpacing, 0.44, 0xe2d9ca, { roughness: 0.72 });
          shoulder.position.set(sx, floorSpacing / 2, 0);
          shoulder.castShadow = true;
          side.add(shoulder);
        }

        shell.add(side);
      };

      // Properly oriented OUTWARD on all 4 facades of the expanded 42×30 building.
      makeFacadeSide(41.8, 0.0, 14.8, 0); // South (+Z)
      makeFacadeSide(41.8, 0.0, -15.2, Math.PI); // North (-Z)
      makeFacadeSide(29.8, -21.0, -0.2, -Math.PI / 2); // West (-X)
      makeFacadeSide(29.8, 21.0, -0.2, Math.PI / 2); // East (+X)
    } else {
      // Cutaway mode: faint perimeter glass only so all 5 interiors stay completely readable.
      const nGlass = meshBox(41.6, floorSpacing - 0.48, 0.12, 0xc5e1ee, {
        opacity: 0.1,
        roughness: 0.15,
        metalness: 0.35,
      });
      nGlass.userData.floorId = floorSpec.id;
      nGlass.position.set(0.0, midY, -15.1);
      shell.add(nGlass);

      const wGlass = meshBox(0.12, floorSpacing - 0.48, 29.6, 0xc5e1ee, {
        opacity: 0.1,
        roughness: 0.15,
        metalness: 0.35,
      });
      wGlass.userData.floorId = floorSpec.id;
      wGlass.position.set(-20.9, midY, -0.2);
      shell.add(wGlass);

      const eGlass = meshBox(0.12, floorSpacing - 0.48, 29.6, 0xc5e1ee, {
        opacity: 0.1,
        roughness: 0.15,
        metalness: 0.35,
      });
      eGlass.userData.floorId = floorSpec.id;
      eGlass.position.set(20.9, midY, -0.2);
      shell.add(eGlass);
    }
  });

  // Vertical glowing red-cross blade sign mounted on the South-East corner pier (Emergency side).
  const bladeBracket = meshBox(0.4, 0.22, 0.65, 0x27272a);
  bladeBracket.position.set(21.05, 11.2, 15.6);
  shell.add(bladeBracket);
  const bladeBody = meshBox(1.5, 4.6, 0.34, 0x18181b, { roughness: 0.4 });
  bladeBody.position.set(21.05, 11.2, 16.25);
  bladeBody.castShadow = true;
  shell.add(bladeBody);
  const bCrossH = meshBox(0.95, 0.28, 0.38, 0xef4444, { emissive: 0xef4444, emissiveIntensity: 0.5 });
  const bCrossV = meshBox(0.28, 0.95, 0.38, 0xef4444, { emissive: 0xef4444, emissiveIntensity: 0.5 });
  bCrossH.position.set(21.05, 12.2, 16.25);
  bCrossV.position.set(21.05, 12.2, 16.25);
  shell.add(bCrossH, bCrossV);

  if (showFullShell) {
    // Central vertical projecting glass atrium tower.
    const atriumBody = meshBox(10.8, totalHeight - 0.5, 1.35, 0x5c89a3, {
      opacity: 0.72,
      roughness: 0.12,
      metalness: 0.52,
    });
    atriumBody.position.set(0.0, totalHeight / 2 - 0.1, 15.4);
    shell.add(atriumBody);
    for (const ax of [-5.45, 0.0, 5.45]) {
      const aPier = meshBox(0.45, totalHeight, 1.65, 0x18181b, { roughness: 0.48 });
      aPier.position.set(ax, totalHeight / 2 - 0.2, 15.45);
      aPier.castShadow = true;
      shell.add(aPier);
    }
    for (let f = 1; f < floors.length; f += 1) {
      const aBand = meshBox(11.1, 0.3, 1.7, 0xd8c3a5);
      aBand.position.set(0.0, f * floorSpacing, 15.45);
      shell.add(aBand);
    }

    // Grand Main Entrance Portico canopy connecting to the drop-off driveway.
    const grandCanopy = meshBox(11.2, 0.48, 4.8, 0x18181b, { roughness: 0.45 });
    grandCanopy.position.set(0.0, 3.7, 17.3);
    grandCanopy.castShadow = true;
    shell.add(grandCanopy);
    const canopyTrim = meshBox(11.4, 0.16, 4.95, 0xf7f4c8);
    canopyTrim.position.set(0.0, 3.46, 17.3);
    shell.add(canopyTrim);
    const entranceFascia = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.05, 0.22),
      new THREE.MeshStandardMaterial({
        map: makeCrownSignTexture("MAIN ENTRANCE"),
        roughness: 0.35,
      }),
    );
    entranceFascia.position.set(0.0, 4.35, 19.55);
    shell.add(entranceFascia);
    for (const px of [-4.9, 4.9]) {
      const col = meshBox(0.42, 3.85, 0.42, 0x27272a);
      col.position.set(px, 1.6, 19.2);
      col.castShadow = true;
      shell.add(col);
    }

    // Emergency wing red drop-off awning + sign right above the Ambulance Bay.
    const emgAwning = meshBox(7.2, 0.38, 2.8, 0xb91c1c, { roughness: 0.4 });
    emgAwning.position.set(13.2, 3.45, 16.2);
    emgAwning.castShadow = true;
    shell.add(emgAwning);
    const emgFascia = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.9, 0.22),
      new THREE.MeshStandardMaterial({
        map: makeCrownSignTexture("EMERGENCY"),
        roughness: 0.35,
      }),
    );
    emgFascia.position.set(13.2, 4.1, 17.5);
    shell.add(emgFascia);

    // Rooftop Deck, Parapet, Skylight, Mechanical Penthouse, Solar Array, Helipad & Crown Sign.
    const roofSlab = meshBox(43.0, 0.48, 31.0, 0xeae3d6, { roughness: 0.78 });
    roofSlab.position.set(0.0, topSlabY, -0.2);
    roofSlab.receiveShadow = true;
    roofSlab.castShadow = true;
    shell.add(roofSlab);

    const parapets: Array<[number, number, number, number, number, number]> = [
      [43.2, 0.95, 0.55, 0.0, topSlabY + 0.68, -15.45],
      [43.2, 0.95, 0.55, 0.0, topSlabY + 0.68, 15.05],
      [0.55, 0.95, 30.8, -21.25, topSlabY + 0.68, -0.2],
      [0.55, 0.95, 30.8, 21.25, topSlabY + 0.68, -0.2],
    ];
    for (const [w, h, d, x, y, z] of parapets) {
      const p = meshBox(w, h, d, 0xf2ede3, { roughness: 0.7 });
      p.position.set(x, y, z);
      p.castShadow = true;
      shell.add(p);

      const cap = meshBox(w + 0.14, 0.12, d + 0.14, 0x18181b, { roughness: 0.5 });
      cap.position.set(x, y + 0.52, z);
      shell.add(cap);
    }

    // Elevator core rooftop overrun house directly above the relocated Dual-Bay Lift Lobby (-17.4, -11.4).
    const overrun = meshBox(4.4, 2.5, 4.0, 0x27272a, { roughness: 0.6 });
    overrun.position.set(-17.4, topSlabY + 1.48, -11.4);
    overrun.castShadow = true;
    shell.add(overrun);

    const mechHouse = meshBox(7.4, 1.9, 5.4, 0xd8d1c5, { roughness: 0.78 });
    mechHouse.position.set(-13.2, topSlabY + 1.18, 2.8);
    mechHouse.castShadow = true;
    shell.add(mechHouse);
    for (const hz of [1.2, 4.0]) {
      const unit = meshBox(1.8, 0.85, 1.8, 0x94a3b8, { metalness: 0.35, roughness: 0.45 });
      unit.position.set(-7.6, topSlabY + 0.65, hz);
      unit.castShadow = true;
      shell.add(unit);
    }

    const skylightFrame = meshBox(8.2, 0.75, 6.2, 0x18181b, { roughness: 0.5 });
    skylightFrame.position.set(0.0, topSlabY + 0.58, -1.6);
    shell.add(skylightFrame);
    const skylightGlass = meshBox(7.6, 0.42, 5.6, 0xbde0f0, {
      opacity: 0.68,
      roughness: 0.12,
      metalness: 0.45,
    });
    skylightGlass.position.set(0.0, topSlabY + 0.96, -1.6);
    shell.add(skylightGlass);

    for (let sx = -8.6; sx <= 12.6; sx += 3.6) {
      const panel = meshBox(2.9, 0.1, 2.1, 0x1e293b, { metalness: 0.65, roughness: 0.25 });
      panel.position.set(sx, topSlabY + 0.78, -11.2);
      panel.rotation.x = 0.28;
      panel.castShadow = true;
      shell.add(panel);
    }

    const heliPad = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 0.24, 9.2),
      new THREE.MeshStandardMaterial({
        map: makeHelipadTexture(),
        roughness: 0.82,
        metalness: 0.08,
      }),
    );
    heliPad.position.set(13.6, topSlabY + 0.34, 3.2);
    heliPad.receiveShadow = true;
    shell.add(heliPad);

    for (const [lx, lz] of [
      [9.4, -1.0],
      [17.8, -1.0],
      [9.4, 7.4],
      [17.8, 7.4],
    ]) {
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 10),
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.8,
        }),
      );
      beacon.position.set(lx, topSlabY + 0.56, lz);
      shell.add(beacon);
    }

    const crownSign = new THREE.Mesh(
      new THREE.BoxGeometry(16.8, 3.2, 0.55),
      new THREE.MeshStandardMaterial({
        map: makeCrownSignTexture("VITA HEALTHCARE", "5 FLOORS · 62 SUITES · 24/7 CARE"),
        roughness: 0.35,
        metalness: 0.2,
        emissive: 0x18181b,
        emissiveIntensity: 0.15,
      }),
    );
    crownSign.position.set(0.0, topSlabY + 2.7, 14.7);
    crownSign.castShadow = true;
    shell.add(crownSign);

    for (const sx of [-6.4, 6.4]) {
      const strut = meshBox(0.32, 1.4, 0.32, 0x27272a);
      strut.position.set(sx, topSlabY + 1.1, 14.7);
      shell.add(strut);
    }
  }

  return shell;
}
