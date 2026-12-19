import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import type { DoctorRow, PatientGender, QueueEntryRow } from "../../api/types";
import { patientAvatarUrl } from "./avatarAssets";
import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MIN_DISTANCE,
  clampDistance,
  distanceToZoomPercent,
  dollyDistance,
  zoomPercentToDistance,
} from "./cameraMath";
import {
  type FloorSelection,
  HOSPITAL_FLOORS,
  type HospitalFloorSpec,
  type HospitalRoomSpec,
  mapDoctorsToFloor1Slots,
  mapDoctorsToFloorSlots,
  resolveLiveRoomTitle,
} from "./hospitalFloors";
import { buildHospitalExteriorShell, buildVirtualEarthWorld } from "./hospitalExterior";

export type CameraPreset = "overview" | "waiting" | "doctors";
export type InteractionMode = "orbit" | "pan";
export type ExteriorMode = "building" | "cutaway";

export interface ClinicSceneHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  setZoom: (percent: number) => void;
}

const FLOOR_SPACING = 4.6;
const ELEVATOR_POS = { x: -17.4, z: -11.4 } as const;

type Pose = { position: [number, number, number]; target: [number, number, number] };

const FLOOR_PRESETS: Record<CameraPreset, Pose> = {
  overview: { position: [24, 24, 31], target: [0.0, 0.5, -0.4] },
  waiting: { position: [0.0, 13.0, 21.0], target: [0.0, 0.4, 3.2] },
  doctors: { position: [20.5, 16.0, 1.5], target: [4.2, 0.8, -4.0] },
};

const TOWER_BUILDING_PRESETS: Record<CameraPreset, Pose> = {
  overview: { position: [50, 30, 66], target: [0.0, 9.2, 1.5] },
  waiting: { position: [22, 14, 48], target: [0.5, 5.2, 12.0] },
  doctors: { position: [62, 30, 12], target: [4.0, 9.5, -1.0] },
};

const TOWER_CUTAWAY_PRESETS: Record<CameraPreset, Pose> = {
  overview: { position: [44, 28, 56], target: [0.0, 9.4, -0.4] },
  waiting: { position: [28, 21, 38], target: [-0.6, 8.6, 1.2] },
  doctors: { position: [42, 25, 8], target: [2.2, 9.6, -2.5] },
};

function getCameraPose(
  preset: CameraPreset,
  floor: FloorSelection,
  exteriorMode: ExteriorMode,
): Pose {
  if (floor !== "all") return FLOOR_PRESETS[preset];
  return exteriorMode === "building" ? TOWER_BUILDING_PRESETS[preset] : TOWER_CUTAWAY_PRESETS[preset];
}

const TRIAGE_COLORS = { 1: 0xef4444, 2: 0xf59e0b, 3: 0x22c55e } as const;

const CHAIR_SPEC = {
  seatWidth: 0.72,
  seatDepth: 0.58,
  seatThickness: 0.1,
  seatCenterY: 0.29,
  backrestHeight: 0.5,
  backrestThickness: 0.1,
  backrestZOffset: -0.25,
  armrestOffsetX: 0.34,
  armrestY: 0.41,
} as const;

/** 36 waiting seats on Floor 1: 6 rows × 2 banks of 3 seats centered in the 42×30 hall. */
export const WAITING_CAPACITY = 36;
const SEAT_COLS = [-4.6, -3.2, -1.8, 1.8, 3.2, 4.6];
const SEAT_ROWS = [-1.0, 0.65, 2.3, 3.95, 5.6, 7.25];
const FLOOR_1_SEATS: Array<[number, number]> = [];
for (const z of SEAT_ROWS) {
  for (const x of SEAT_COLS) {
    FLOOR_1_SEATS.push([x, z]);
  }
}

/** 48 waiting seats on Floors 2–5: 6 rows × 2 banks of 4 seats centered around the Nurse Station. */
const UPPER_SEAT_COLS = [-5.0, -3.75, -2.5, -1.25, 1.25, 2.5, 3.75, 5.0];
const UPPER_SEAT_ROWS = [0.6, 2.25, 3.9, 5.55, 7.2, 8.85];
const UPPER_SEATS: Array<[number, number]> = [];
for (const z of UPPER_SEAT_ROWS) {
  for (const x of UPPER_SEAT_COLS) {
    UPPER_SEATS.push([x, z]);
  }
}

function findFloorId(object: THREE.Object3D | null): 1 | 2 | 3 | 4 | 5 | null {
  let node: THREE.Object3D | null = object;
  while (node) {
    const id = node.userData?.floorId;
    if (id === 1 || id === 2 || id === 3 || id === 4 || id === 5) return id;
    node = node.parent;
  }
  return null;
}

const FLOOR_1_SPEC = HOSPITAL_FLOORS[0];

const TRIAGE_EMISSIVE: Record<1 | 2 | 3, number> = {
  1: 0xef4444,
  2: 0xf59e0b,
  3: 0x22c55e,
};

/** Per-room pastel bodies and saturated roof caps matching the Vita editorial palette. */
const ROOM_BODY_COLORS = [
  0xffe4d8, 0xd8f0e2, 0xdde7ff, 0xfff0c8, 0xfdd8d8, 0xe8e2f8, 0xd9eef7, 0xfde2eb, 0xd8f0cc,
] as const;
const ROOM_CAP_COLORS = [
  0xd9826c, 0x45a37e, 0x6780d9, 0xd4a437, 0xd95454, 0x8d6ec4, 0x469bb8, 0xd17492, 0x5c9a49,
] as const;

function tintFromAccent(accent: number, mix = 0.78): number {
  return new THREE.Color(accent).lerp(new THREE.Color(0xfffdf9), mix).getHex();
}

type CharacterAssets = {
  maleDoctor: THREE.Object3D | null;
  femaleDoctor: THREE.Object3D | null;
  patients: Record<PatientGender, THREE.Object3D | null>;
  standingPatients: Record<PatientGender, THREE.Object3D | null>;
};

const EMPTY_CHARACTER_ASSETS = (): CharacterAssets => ({
  maleDoctor: null,
  femaleDoctor: null,
  patients: { FEMALE: null, MALE: null, OTHER: null },
  standingPatients: { FEMALE: null, MALE: null, OTHER: null },
});

function box(
  width: number,
  height: number,
  depth: number,
  color: number,
  opacity = 1,
): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.65,
    metalness: 0.12,
    transparent: opacity < 1,
    opacity,
  });
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
}

function makePlanter(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.34, 0.56, 12),
    new THREE.MeshStandardMaterial({ color: 0xd9c6b0, roughness: 0.85, metalness: 0.05 }),
  );
  pot.position.y = 0.28;
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: 0x5c4c3d, roughness: 0.95 }),
  );
  soil.position.y = 0.55;
  g.add(soil);

  const crown = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.48, 0),
    new THREE.MeshStandardMaterial({ color: 0x7b9670, roughness: 0.88 }),
  );
  crown.position.y = 0.96;
  crown.castShadow = true;
  g.add(crown);

  const top = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.32, 0),
    new THREE.MeshStandardMaterial({ color: 0x93ad85, roughness: 0.88 }),
  );
  top.position.set(0.18, 1.24, -0.08);
  top.castShadow = true;
  g.add(top);

  g.position.set(x, 0, z);
  return g;
}

function addChair(
  parent: THREE.Group,
  x: number,
  z: number,
  cushionColor = 0x475569,
  backColor = 0x64748b,
): { seat: THREE.Mesh; back: THREE.Mesh } {
  const legHeight = CHAIR_SPEC.seatCenterY - CHAIR_SPEC.seatThickness / 2;
  for (const [lx, lz] of [
    [-0.29, -0.23],
    [0.29, -0.23],
    [-0.29, 0.23],
    [0.29, 0.23],
  ]) {
    const leg = box(0.06, legHeight, 0.06, 0x64748b);
    leg.position.set(x + lx, legHeight / 2, z + lz);
    leg.castShadow = true;
    parent.add(leg);
  }
  const seat = box(
    CHAIR_SPEC.seatWidth,
    CHAIR_SPEC.seatThickness,
    CHAIR_SPEC.seatDepth,
    cushionColor,
  );
  seat.position.set(x, CHAIR_SPEC.seatCenterY, z);
  seat.castShadow = true;
  seat.receiveShadow = true;
  parent.add(seat);

  const backrest = box(
    CHAIR_SPEC.seatWidth,
    CHAIR_SPEC.backrestHeight,
    CHAIR_SPEC.backrestThickness,
    backColor,
  );
  backrest.position.set(
    x,
    CHAIR_SPEC.seatCenterY + CHAIR_SPEC.backrestHeight / 2,
    z + CHAIR_SPEC.backrestZOffset,
  );
  backrest.castShadow = true;
  parent.add(backrest);

  for (const ax of [-CHAIR_SPEC.armrestOffsetX, CHAIR_SPEC.armrestOffsetX]) {
    const arm = box(0.06, 0.18, 0.46, 0x94a3b8);
    arm.position.set(x + ax, CHAIR_SPEC.armrestY, z - 0.02);
    arm.castShadow = true;
    parent.add(arm);
  }
  return { seat, back: backrest };
}

function disposeObject(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    const materials = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of materials) {
      const map = (item as THREE.MeshStandardMaterial).map;
      if (map) map.dispose();
      item.dispose();
    }
  });
}

const TRIAGE_HEX: Record<1 | 2 | 3, string> = {
  1: "#ef4444",
  2: "#f59e0b",
  3: "#16a34a",
};

/** Wrap a room title cleanly across up to 2 lines so letters stay bold and large. */
function wrapTitleLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text.trim() || "Suite"];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (lines.length < maxLines - 1) {
      lines.push(current);
      current = words[i];
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines;
}

/** High-contrast, extra-readable canvas plaque showing room/department title, code, and status. */
function makeRoomLabel(
  roomTitle: string,
  options?: {
    roomCode?: string;
    status?: string;
    ticketCode?: string;
    triage?: 1 | 2 | 3;
    muted?: boolean;
    accentHex?: string;
    compact?: boolean;
  },
): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const width = 1024;
  const height = 304;
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(scale, scale);
    const accent = options?.triage
      ? TRIAGE_HEX[options.triage]
      : options?.muted
        ? "#9ca3af"
        : options?.accentHex ?? "#3f6246";

    // Crisp solid white plaque with strong border & shadow.
    ctx.beginPath();
    ctx.roundRect(10, 10, width - 20, height - 20, 34);
    ctx.shadowColor = "rgba(17, 17, 19, 0.24)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = options?.muted ? "#fdfcf9" : "#ffffff";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = options?.triage ? 8 : 5;
    ctx.strokeStyle = options?.triage ? accent : "#18181b";
    ctx.stroke();

    // Thick colored left accent bar for instant wing/triage recognition.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(10, 10, width - 20, height - 20, 34);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(10, 10, 28, height - 20);
    ctx.restore();

    const label = roomTitle.trim() || "Suite";
    const textX = 64;
    const maxWidth = width - 96;
    ctx.fillStyle = options?.muted ? "#3f3f46" : "#111113";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    // Try bold single-line first; wrap cleanly to 2 big lines if needed.
    let fontPx = 88;
    ctx.font = `800 ${fontPx}px "Inter Variable", "Inter", system-ui, sans-serif`;
    let lines = [label];
    if (ctx.measureText(label).width > maxWidth) {
      fontPx = 74;
      ctx.font = `800 ${fontPx}px "Inter Variable", "Inter", system-ui, sans-serif`;
      if (ctx.measureText(label).width > maxWidth) {
        fontPx = 68;
        ctx.font = `800 ${fontPx}px "Inter Variable", "Inter", system-ui, sans-serif`;
        lines = wrapTitleLines(ctx, label, maxWidth, 2);
        while (
          lines.some((line) => ctx.measureText(line).width > maxWidth) &&
          fontPx > 46
        ) {
          fontPx -= 3;
          ctx.font = `800 ${fontPx}px "Inter Variable", "Inter", system-ui, sans-serif`;
          lines = wrapTitleLines(ctx, label, maxWidth, 2);
        }
      }
    }

    if (lines.length === 1) {
      ctx.fillText(lines[0], textX, 112, maxWidth);
    } else {
      ctx.fillText(lines[0], textX, 82, maxWidth);
      ctx.fillText(lines[1], textX, 152, maxWidth);
    }

    const statusLine = options?.ticketCode
      ? `${options.ticketCode} · ${options.status === "IN_SERVICE" ? "IN ROOM" : "CALLED"}`
      : options?.status ?? "";
    const subText = [options?.roomCode, statusLine].filter(Boolean).join("  ·  ");
    if (subText) {
      ctx.font = `700 40px "JetBrains Mono Variable", ui-monospace, monospace`;
      ctx.fillStyle = options?.triage ? accent : "#4b5563";
      ctx.fillText(subText, textX, lines.length > 1 ? 232 : 216, maxWidth);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  const w = options?.compact ? 4.1 : 4.9;
  sprite.scale.set(w, w * (height / width), 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Compact floating triage-coded ticket pill above occupied waiting chairs. */
function makeTicketBadge(ticketCode: string, triage: 1 | 2 | 3): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const width = 260;
  const height = 84;
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.roundRect(6, 6, width - 12, height - 12, 36);
    ctx.fillStyle = TRIAGE_HEX[triage];
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#fffdf9";
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 40px "JetBrains Mono Variable", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ticketCode, width / 2, height / 2 + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.12, 1.12 * (height / width), 1);
  sprite.renderOrder = 9;
  return sprite;
}

function makeWingBadge(
  text: string,
  color = "#18181b",
  bg = "#fffdf9",
  borderColor = "#dfd7ca",
  widthScale = 3.4,
): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const width = 560;
  const height = 104;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(2, 2);
    ctx.beginPath();
    ctx.roundRect(6, 6, width - 12, height - 12, 46);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = `700 32px "JetBrains Mono Variable", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, width / 2, height / 2 + 1, width - 48);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  sprite.scale.set(widthScale, widthScale * (height / width), 1);
  sprite.renderOrder = 8;
  return sprite;
}

function facingRotationY(facing: HospitalRoomSpec["facing"]): number {
  switch (facing) {
    case "west":
      return -Math.PI / 2;
    case "east":
      return Math.PI / 2;
    case "north":
      return Math.PI;
    default:
      return 0;
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Smoothly articulate a standing single-mesh patient GLB around virtual hip
 * and knee hinge joints so it sits naturally on CHAIR_SPEC without torn faces.
 */
function makeSeatedVariant(template: THREE.Object3D): THREE.Object3D {
  const clone = template.clone(true);
  clone.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(clone);
  const minY = bounds.min.y;
  const height = bounds.max.y - minY;
  if (height <= 0) return clone;

  const hipY = minY + height * 0.5;
  const kneeY = minY + height * 0.25;
  const hipAngle = 1.5;
  const kneeAngle = -1.5;

  const hipDy = kneeY - hipY;
  const kneePivotY = hipY + hipDy * Math.cos(hipAngle);
  const kneePivotZ = -hipDy * Math.sin(hipAngle);

  clone.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geom = mesh.geometry.clone();
    const pos = geom.getAttribute("position");
    if (!pos) return;

    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const t = (y - minY) / height;

      const legMask = t <= 0.4 ? 1 : 1 - smoothstep(0.21, 0.25, Math.abs(x));
      const hipW = (1 - smoothstep(0.45, 0.54, t)) * legMask;
      const kneeW = 1 - smoothstep(0.22, 0.3, t);

      let ny = y;
      let nz = z;

      if (hipW > 0.001) {
        const a = hipAngle * hipW;
        const dy = y - hipY;
        const dz = z;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        ny = hipY + dy * cosA + dz * sinA;
        nz = -dy * sinA + dz * cosA;
      }

      if (kneeW > 0.001 && legMask > 0.001) {
        const b = kneeAngle * kneeW * legMask;
        const dy = ny - kneePivotY;
        const dz = nz - kneePivotZ;
        const cosB = Math.cos(b);
        const sinB = Math.sin(b);
        ny = kneePivotY + dy * cosB + dz * sinB;
        nz = kneePivotZ - dy * sinB + dz * cosB;
      }

      pos.setY(i, ny);
      pos.setZ(i, nz);
    }

    pos.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    mesh.geometry = geom;
  });

  return clone;
}

function placeSeatedCharacter(
  group: THREE.Group,
  template: THREE.Object3D,
  chairX: number,
  chairZ: number,
  standingHeight: number,
): void {
  const wrapper = new THREE.Group();
  const model = template.clone(true);
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  model.updateMatrixWorld(true);
  const standingSpan = 1.9;
  model.scale.multiplyScalar(standingHeight / standingSpan);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  const backrestFrontZ = CHAIR_SPEC.backrestZOffset + CHAIR_SPEC.backrestThickness / 2;
  model.position.x -= center.x;
  model.position.z += backrestFrontZ + 0.03 - bounds.min.z;
  model.position.y -= bounds.min.y;
  wrapper.add(model);
  wrapper.position.set(chairX, 0, chairZ);
  group.add(wrapper);
}

function placeCharacter(
  group: THREE.Group,
  template: THREE.Object3D,
  x: number,
  z: number,
  height: number,
  rotationY: number,
  y = 0,
): void {
  const wrapper = new THREE.Group();
  const model = template.clone(true);
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  model.updateMatrixWorld(true);
  const initialBox = new THREE.Box3().setFromObject(model);
  const initialSize = initialBox.getSize(new THREE.Vector3());
  if (initialSize.y > 0) {
    model.scale.multiplyScalar(height / initialSize.y);
  }
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= bounds.min.y;
  wrapper.add(model);
  wrapper.position.set(x, y, z);
  wrapper.rotation.y = rotationY;
  group.add(wrapper);
}

function addElevatorCore(parent: THREE.Group, floorId: number, showBadge: boolean): void {
  const { x, z } = ELEVATOR_POS;
  // Dual-bay architectural Lift Core with twin sliding glass doors facing South into the lobby landing.
  const shaft = box(3.8, 2.7, 3.2, 0x18181b, 0.94);
  shaft.position.set(x, 1.35, z);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  parent.add(shaft);

  for (const dx of [-0.82, 0.82]) {
    const glassDoor = box(1.26, 1.95, 0.08, 0xc7e6f5, 0.78);
    glassDoor.position.set(x + dx, 0.98, z + 1.62);
    parent.add(glassDoor);
    const frame = box(0.08, 1.98, 0.1, 0xd8c3a5);
    frame.position.set(x + dx, 0.99, z + 1.63);
    parent.add(frame);
  }

  const headerBar = box(3.96, 0.2, 3.36, 0xd8c3a5);
  headerBar.position.set(x, 2.74, z);
  parent.add(headerBar);

  // Subtle paved lift lobby landing mat directly in front of the twin doors.
  const landing = box(4.4, 0.03, 2.2, 0xded5c5);
  landing.position.set(x, 0.008, z + 2.7);
  landing.receiveShadow = true;
  parent.add(landing);

  if (showBadge) {
    const badge = makeWingBadge(
      `LIFTS · F${floorId}`,
      "#f7f4c8",
      "#18181b",
      "#d8c3a5",
      2.6,
    );
    badge.position.set(x, 3.45, z);
    parent.add(badge);
  }
}

interface FloorBuildRefs {
  roomMeshes: THREE.Mesh[];
  roomCaps: THREE.Mesh[];
  roomWindows: THREE.Mesh[];
  roomDoorPivots: THREE.Group[];
  roomRings: THREE.Mesh[];
  seatCushions: THREE.Mesh[];
  seatBacks: THREE.Mesh[];
}

function buildFloorGroup(
  floorSpec: HospitalFloorSpec,
  yOffset: number,
  options: { isTowerView: boolean; showFloorBanners: boolean },
): { group: THREE.Group; liveRefs: FloorBuildRefs | null } {
  const floorGroup = new THREE.Group();
  floorGroup.userData.floorId = floorSpec.id;
  floorGroup.position.y = yOffset;
  const isGround = floorSpec.id === 1;
  const accentHex = `#${floorSpec.accentColor.toString(16).padStart(6, "0")}`;

  // Expanded 42×30 warm architectural hospital floor slab + stepped base plinth + floor accent fascia.
  const floor = box(42.0, 0.24, 30.0, 0xf4efe6);
  floor.position.set(0.0, -0.12, -0.2);
  floor.receiveShadow = true;
  floorGroup.add(floor);

  const floorEdge = box(42.6, 0.08, 30.6, 0xe2d9ca);
  floorEdge.position.set(0.0, -0.28, -0.2);
  floorGroup.add(floorEdge);

  const southTrim = box(42.6, 0.12, 0.18, floorSpec.accentColor);
  southTrim.position.set(0.0, -0.16, 15.06);
  floorGroup.add(southTrim);

  // Subtle low cutaway perimeter walls behind North & East wings (plus West on upper floors).
  const northWall = box(39.0, 0.65, 0.28, 0xdcd2c2);
  northWall.position.set(0.0, 0.325, -13.9);
  northWall.receiveShadow = true;
  floorGroup.add(northWall);

  const eastWall = box(0.28, 0.65, 27.6, 0xdcd2c2);
  eastWall.position.set(19.2, 0.325, -0.1);
  eastWall.receiveShadow = true;
  floorGroup.add(eastWall);

  if (!isGround) {
    const westWall = box(0.28, 0.65, 22.8, 0xdcd2c2);
    westWall.position.set(-16.1, 0.325, 2.2);
    westWall.receiveShadow = true;
    floorGroup.add(westWall);
  }

  // Dedicated NW Dual-Bay Glass Lift Core connecting all 5 floors.
  addElevatorCore(floorGroup, floorSpec.id, !options.isTowerView);

  // Spacious main corridor walkways connecting Lift Lobby, Reception, Waiting Hall & all wings.
  const backWalkway = box(32.0, 0.022, 2.8, 0xe0d7c7);
  backWalkway.position.set(-2.6, 0.005, -7.2);
  backWalkway.receiveShadow = true;
  floorGroup.add(backWalkway);

  const eastWalkway = box(2.8, 0.022, 22.0, 0xe0d7c7);
  eastWalkway.position.set(12.2, 0.005, 2.2);
  eastWalkway.receiveShadow = true;
  floorGroup.add(eastWalkway);

  if (!isGround) {
    const westWalkway = box(2.6, 0.022, 20.8, 0xe0d7c7);
    westWalkway.position.set(-9.6, 0.005, 2.0);
    westWalkway.receiveShadow = true;
    floorGroup.add(westWalkway);
  }

  const liveRefs: FloorBuildRefs | null =
    isGround || !options.isTowerView
      ? {
          roomMeshes: [],
          roomCaps: [],
          roomWindows: [],
          roomDoorPivots: [],
          roomRings: [],
          seatCushions: [],
          seatBacks: [],
        }
      : null;

  if (isGround) {
    // Waiting-hall stone mat grounding all 36 seats + wide central aisle runner.
    const waitingMat = box(12.2, 0.025, 11.2, 0xeae2d4);
    waitingMat.position.set(0.0, 0.006, 3.12);
    waitingMat.receiveShadow = true;
    floorGroup.add(waitingMat);

    const centerAisle = box(2.0, 0.03, 11.2, 0xf4efe6);
    centerAisle.position.set(0.0, 0.008, 3.12);
    centerAisle.receiveShadow = true;
    floorGroup.add(centerAisle);

    // Emergency lane red accent strip leading to RM 105 (Emergency Medicine).
    const emgStrip = box(3.6, 0.028, 0.28, 0xef4444, 0.78);
    emgStrip.position.set(10.4, 0.01, -9.2);
    floorGroup.add(emgStrip);

    // Main Hospital Entrance canopy & welcome mat on the south edge.
    const entranceMat = box(5.2, 0.03, 2.0, 0x2b2b30);
    entranceMat.position.set(0.0, 0.01, 13.0);
    floorGroup.add(entranceMat);
    const canopy = box(6.0, 0.16, 2.6, 0x18181b, 0.9);
    canopy.position.set(0.0, 2.55, 13.0);
    canopy.castShadow = true;
    floorGroup.add(canopy);
    for (const px of [-2.6, 2.6]) {
      const pillar = box(0.18, 2.55, 0.18, 0x3f3f46);
      pillar.position.set(px, 1.275, 13.9);
      pillar.castShadow = true;
      floorGroup.add(pillar);
    }
    if (!options.isTowerView || options.showFloorBanners) {
      const entranceSign = makeWingBadge("MAIN ENTRANCE", "#f7f4c8", "#18181b", "#3f3f46", 3.4);
      entranceSign.position.set(0.0, 3.1, 13.0);
      floorGroup.add(entranceSign);
    }

    // Reception & Check-in desk along the west lobby edge facing the Waiting Hall.
    const receptionDesk = box(1.3, 1.0, 5.0, 0x18181b);
    receptionDesk.position.set(-14.6, 0.5, 1.4);
    receptionDesk.castShadow = true;
    receptionDesk.receiveShadow = true;
    floorGroup.add(receptionDesk);
    const receptionTop = box(1.48, 0.1, 5.2, 0xd8c3a5);
    receptionTop.position.set(-14.6, 1.05, 1.4);
    floorGroup.add(receptionTop);
    const recMonitor = box(0.08, 0.42, 0.62, 0xf7f4c8);
    recMonitor.position.set(-14.35, 1.32, 1.4);
    floorGroup.add(recMonitor);
    if (!options.isTowerView) {
      const receptionSign = makeWingBadge("RECEPTION", "#18181b", "#fffdf9", "#dfd7ca", 2.8);
      receptionSign.position.set(-14.6, 2.35, 1.4);
      floorGroup.add(receptionSign);
    }

    // Self check-in kiosk.
    const kiosk = box(1.0, 1.6, 0.7, 0x18181b);
    kiosk.position.set(-14.6, 0.8, 7.6);
    kiosk.castShadow = true;
    floorGroup.add(kiosk);
    const kioskScreen = box(0.68, 0.56, 0.06, 0xf7f4c8);
    kioskScreen.position.set(-14.6, 1.08, 7.97);
    floorGroup.add(kioskScreen);
    if (!options.isTowerView) {
      const kioskSign = makeWingBadge("CHECK-IN KIOSK", "#18181b", "#fffdf9", "#dfd7ca", 2.5);
      kioskSign.position.set(-14.6, 2.3, 7.6);
      floorGroup.add(kioskSign);
    }

    const planters: Array<[number, number]> = [
      [-17.4, -3.4],
      [-17.4, 11.4],
      [-6.8, 12.6],
      [6.8, 12.6],
      [10.2, 11.4],
      [12.2, -7.2],
    ];
    for (const [px, pz] of planters) {
      floorGroup.add(makePlanter(px, pz));
    }

    for (const [x, z] of FLOOR_1_SEATS) {
      const { seat, back } = addChair(floorGroup, x, z);
      liveRefs?.seatCushions.push(seat);
      liveRefs?.seatBacks.push(back);
    }
  } else {
    // Upper floors: Central Nurse Station + 48-seat Waiting Lounge with central aisle + planters.
    const loungeMat = box(13.2, 0.025, 10.6, 0xeae2d4);
    loungeMat.position.set(0.0, 0.006, 4.72);
    loungeMat.receiveShadow = true;
    floorGroup.add(loungeMat);

    const centerAisle = box(1.85, 0.03, 10.6, 0xf4efe6);
    centerAisle.position.set(0.0, 0.008, 4.72);
    centerAisle.receiveShadow = true;
    floorGroup.add(centerAisle);

    const nurseDesk = box(5.0, 1.0, 1.4, 0x18181b);
    nurseDesk.position.set(0.0, 0.5, -2.0);
    nurseDesk.castShadow = true;
    nurseDesk.receiveShadow = true;
    floorGroup.add(nurseDesk);

    const deskTop = box(5.2, 0.1, 1.6, 0xd8c3a5);
    deskTop.position.set(0.0, 1.05, -2.0);
    floorGroup.add(deskTop);

    const deskMonitor = box(0.62, 0.4, 0.08, floorSpec.accentColor);
    deskMonitor.position.set(0.0, 1.32, -1.85);
    floorGroup.add(deskMonitor);

    if (!options.isTowerView) {
      const stationBadge = makeWingBadge(
        `F${floorSpec.id} · NURSE STATION`,
        "#18181b",
        "#fffdf9",
        accentHex,
        3.2,
      );
      stationBadge.position.set(0.0, 2.35, -2.0);
      floorGroup.add(stationBadge);
    }

    for (const [x, z] of UPPER_SEATS) {
      addChair(floorGroup, x, z, 0x525e6f, 0x6c7a8d);
    }

    const planters: Array<[number, number]> = [
      [-6.2, -2.0],
      [6.2, -2.0],
      [-6.4, 10.6],
      [6.4, 10.6],
    ];
    for (const [px, pz] of planters) {
      floorGroup.add(makePlanter(px, pz));
    }
  }

  // Build every consultation room / suite around local +Z facing.
  floorSpec.rooms.forEach((slot, index) => {
    const roomGroup = new THREE.Group();
    roomGroup.position.set(slot.x, 0, slot.z);
    roomGroup.rotation.y = facingRotationY(slot.facing);
    floorGroup.add(roomGroup);

    const bodyColor = isGround
      ? ROOM_BODY_COLORS[index % ROOM_BODY_COLORS.length]
      : tintFromAccent(floorSpec.accentColor, index % 2 === 0 ? 0.8 : 0.88);
    const capColor = isGround
      ? ROOM_CAP_COLORS[index % ROOM_CAP_COLORS.length]
      : floorSpec.accentColor;

    const room = box(3.4, 2.0, 3.0, bodyColor, 0.96);
    room.position.set(0, 1.0, 0);
    room.castShadow = true;
    room.receiveShadow = true;
    roomGroup.add(room);

    const cap = box(3.62, 0.18, 3.22, capColor, 0.9);
    cap.position.set(0, 2.09, 0);
    roomGroup.add(cap);

    const winMesh = box(1.35, 0.72, 0.05, 0xf8fbff, 0.78);
    winMesh.position.set(-0.65, 1.15, 1.52);
    roomGroup.add(winMesh);

    if (slot.isEmergency) {
      const crossH = box(0.62, 0.18, 0.06, 0xef4444);
      const crossV = box(0.18, 0.62, 0.06, 0xef4444);
      crossH.position.set(-0.65, 1.72, 1.53);
      crossV.position.set(-0.65, 1.72, 1.53);
      roomGroup.add(crossH, crossV);
    }

    const doorOpening = box(0.92, 1.48, 0.04, 0x1e1e22);
    doorOpening.position.set(0.72, 0.74, 1.51);
    roomGroup.add(doorOpening);

    const pivot = new THREE.Group();
    pivot.position.set(0.29, 0.72, 1.53);
    const door = box(0.84, 1.42, 0.06, 0xfffdf9);
    door.position.set(0.42, 0, 0);
    pivot.add(door);

    const handle = box(0.07, 0.16, 0.05, capColor);
    handle.position.set(0.68, 0, 0.05);
    pivot.add(handle);
    roomGroup.add(pivot);

    if (isGround || !options.isTowerView) {
      const ringGeo = new THREE.RingGeometry(2.05, 2.34, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0.025, 0);
      roomGroup.add(ring);

      liveRefs?.roomMeshes.push(room);
      liveRefs?.roomCaps.push(cap);
      liveRefs?.roomWindows.push(winMesh);
      liveRefs?.roomDoorPivots.push(pivot);
      liveRefs?.roomRings.push(ring);
    }
  });

    // Floating floor-level banner positioned cleanly OUTSIDE the expanded west edge (Cutaway mode only).
  if (options.showFloorBanners) {
    const floorBanner = makeWingBadge(
      `${floorSpec.shortLabel.toUpperCase()} · ${floorSpec.rooms.length} ROOMS`,
      "#18181b",
      "#fffdf9",
      accentHex,
      6.4,
    );
    floorBanner.scale.set(6.4, 6.4 * (104 / 560), 1);
    floorBanner.position.set(-25.4, 2.1, 9.0);
    floorGroup.add(floorBanner);
  }

  return { group: floorGroup, liveRefs };
}

export const ClinicScene = forwardRef<
  ClinicSceneHandle,
  {
    waiting: QueueEntryRow[];
    doctors: DoctorRow[];
    preset: CameraPreset;
    floor?: FloorSelection;
    exteriorMode?: ExteriorMode;
    interactionMode?: InteractionMode;
    reducedMotion: boolean;
    onFallback: () => void;
    onZoomChange?: (percent: number) => void;
    onModelsLoaded?: () => void;
    onSelectFloor?: (floor: 1 | 2 | 3 | 4 | 5) => void;
    onHoverFloor?: (floor: 1 | 2 | 3 | 4 | 5 | null) => void;
    onSelectPatient?: (entry: QueueEntryRow) => void;
    /** When false (default), plain wheel scrolls the page; Ctrl/⌘ + wheel zooms 3D. */
    wheelZoom?: boolean;
  }
>(function ClinicScene(
  {
    waiting,
    doctors,
    preset,
    floor = "all",
    exteriorMode = "building",
    interactionMode = "orbit",
    wheelZoom = false,
    reducedMotion,
    onFallback,
    onZoomChange,
    onModelsLoaded,
    onSelectFloor,
    onHoverFloor,
    onSelectPatient,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const structureGroupRef = useRef<THREE.Group | null>(null);
  const cloudsRef = useRef<THREE.Group | null>(null);
  const roomMeshesRef = useRef<THREE.Mesh[]>([]);
  const roomCapsRef = useRef<THREE.Mesh[]>([]);
  const roomWindowsRef = useRef<THREE.Mesh[]>([]);
  const roomDoorPivotsRef = useRef<THREE.Group[]>([]);
  const roomRingsRef = useRef<THREE.Mesh[]>([]);
  const roomStatesRef = useRef<Array<{ triage: 1 | 2 | 3 | null; status: string | null }>>([]);
  const seatTriageRef = useRef<Array<1 | 2 | 3 | null>>([]);
  const labelGroupRef = useRef<THREE.Group | null>(null);
  const ticketGroupRef = useRef<THREE.Group | null>(null);
  const characterGroupRef = useRef<THREE.Group | null>(null);
  const seatCushionsRef = useRef<THREE.Mesh[]>([]);
  const seatBacksRef = useRef<THREE.Mesh[]>([]);
  const characterAssetsRef = useRef<CharacterAssets>(EMPTY_CHARACTER_ASSETS());
  const [assetVersion, setAssetVersion] = useState(0);
  const [sceneVersion, setSceneVersion] = useState(0);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const presetRef = useRef<CameraPreset>(preset);
  const floorRef = useRef<FloorSelection>(floor);
  const exteriorRef = useRef<ExteriorMode>(exteriorMode);
  const wheelZoomRef = useRef(wheelZoom);
  wheelZoomRef.current = wheelZoom;
  const reducedRef = useRef(reducedMotion);
  const [scrollHintVisible, setScrollHintVisible] = useState(false);
  const scrollHintTimerRef = useRef<number | undefined>(undefined);
  const transitioningRef = useRef(false);
  const onZoomChangeRef = useRef<((percent: number) => void) | undefined>(undefined);
  const onModelsLoadedRef = useRef<(() => void) | undefined>(undefined);
  const onSelectFloorRef = useRef<((floor: 1 | 2 | 3 | 4 | 5) => void) | undefined>(undefined);
  const onHoverFloorRef = useRef<((floor: 1 | 2 | 3 | 4 | 5 | null) => void) | undefined>(undefined);
  const onSelectPatientRef = useRef<((entry: QueueEntryRow) => void) | undefined>(undefined);
  const waitingRef = useRef<QueueEntryRow[]>(waiting);
  const hoveredTicketRef = useRef<THREE.Sprite | null>(null);
  const hoverBandRef = useRef<THREE.Mesh | null>(null);
  const hoveredFloorRef = useRef<1 | 2 | 3 | 4 | 5 | null>(null);
  presetRef.current = preset;
  floorRef.current = floor;
  exteriorRef.current = exteriorMode;
  reducedRef.current = reducedMotion;
  onZoomChangeRef.current = onZoomChange;
  onModelsLoadedRef.current = onModelsLoaded;
  onSelectFloorRef.current = onSelectFloor;
  onHoverFloorRef.current = onHoverFloor;
  onSelectPatientRef.current = onSelectPatient;
  waitingRef.current = waiting;

  useEffect(() => {
    transitioningRef.current = true;
  }, [preset, floor, exteriorMode]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (interactionMode === "pan") {
      controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
      controls.touches.ONE = THREE.TOUCH.PAN;
    } else {
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      controls.touches.ONE = THREE.TOUCH.ROTATE;
    }
  }, [interactionMode]);

  useImperativeHandle(
    ref,
    () => {
      const applyDistance = (targetDistance: number) => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) return;
        transitioningRef.current = false;
        const offset = camera.position.clone().sub(controls.target);
        if (offset.lengthSq() <= 0.000001) return;
        offset.setLength(clampDistance(targetDistance));
        camera.position.copy(controls.target).add(offset);
        controls.update();
      };
      const zoomBy = (factor: number) => {
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!camera || !controls) return;
        const currentDist = camera.position.distanceTo(controls.target);
        applyDistance(dollyDistance(currentDist, factor));
      };
      return {
        zoomIn: () => zoomBy(0.8),
        zoomOut: () => zoomBy(1.25),
        resetView: () => {
          transitioningRef.current = true;
        },
        setZoom: (percent: number) => {
          applyDistance(zoomPercentToDistance(percent));
        },
      };
    },
    [],
  );

  // Initialize Three.js renderer, lighting, camera, OrbitControls, and GLB assets once.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const canvas = document.createElement("canvas");
    canvas.className = "clinic-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!context) {
      canvas.remove();
      onFallback();
      return;
    }

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      context: context as WebGLRenderingContext,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xf8f5f0, 0.0052);
    sceneRef.current = scene;

    const initialPose = getCameraPose(presetRef.current, floorRef.current, exteriorRef.current);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 520);
    camera.position.set(...initialPose.position);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 1.0;
    controls.enableZoom = true;
    controls.zoomSpeed = 1.15;
    controls.minDistance = CAMERA_MIN_DISTANCE;
    controls.maxDistance = CAMERA_MAX_DISTANCE;
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.target.set(...initialPose.target);
    const stopPresetTransition = () => {
      transitioningRef.current = false;
    };
    // Let plain wheel scroll the page naturally from anywhere over Live 3D unless
    // the operator enables Scroll Zoom or holds Ctrl/⌘ (pinch-to-zoom).
    const onWheelCapture = (event: WheelEvent) => {
      if (!wheelZoomRef.current && !event.ctrlKey && !event.metaKey) {
        event.stopPropagation();
        setScrollHintVisible(true);
        window.clearTimeout(scrollHintTimerRef.current);
        scrollHintTimerRef.current = window.setTimeout(() => setScrollHintVisible(false), 1800);
        return;
      }
      stopPresetTransition();
    };
    controls.addEventListener("start", stopPresetTransition);
    canvas.addEventListener("wheel", onWheelCapture, { capture: true, passive: true });
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight(0xfffdf9, 0xd9cfc0, 1.18));
    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.48);
    keyLight.position.set(22, 36, 20);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -44;
    keyLight.shadow.camera.right = 44;
    keyLight.shadow.camera.top = 44;
    keyLight.shadow.camera.bottom = -34;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 140;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);
    const softRim = new THREE.DirectionalLight(0xd7e6f5, 0.45);
    softRim.position.set(-22, 18, -14);
    scene.add(softRim);

    const structureGroup = new THREE.Group();
    scene.add(structureGroup);
    structureGroupRef.current = structureGroup;

    const labelGroup = new THREE.Group();
    scene.add(labelGroup);
    labelGroupRef.current = labelGroup;

    const ticketGroup = new THREE.Group();
    scene.add(ticketGroup);
    ticketGroupRef.current = ticketGroup;

    const characterGroup = new THREE.Group();
    scene.add(characterGroup);
    characterGroupRef.current = characterGroup;

    // Translucent glowing highlight band hugging whichever floor the pointer hovers in tower view.
    const hoverBand = new THREE.Mesh(
      new THREE.BoxGeometry(43.2, FLOOR_SPACING - 0.15, 31.2),
      new THREE.MeshBasicMaterial({
        color: 0xf7f4c8,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    hoverBand.visible = false;
    hoverBand.renderOrder = 5;
    scene.add(hoverBand);
    hoverBandRef.current = hoverBand;

    // Raycasting pointer handlers so clicking any floor on the 3D building zooms straight into it.
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const hitFloorAtEvent = (event: PointerEvent): 1 | 2 | 3 | 4 | 5 | null => {
      if (floorRef.current !== "all") return null;
      const sg = structureGroupRef.current;
      if (!sg) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(sg.children, true);
      for (const hit of hits) {
        const fid = findFloorId(hit.object);
        if (fid !== null) return fid;
      }
      return null;
    };

    const setHoverFloor = (fid: 1 | 2 | 3 | 4 | 5 | null) => {
      if (hoveredFloorRef.current === fid) return;
      hoveredFloorRef.current = fid;
      onHoverFloorRef.current?.(fid);
      if (fid === null) {
        hoverBand.visible = false;
        canvas.style.cursor = "";
      } else {
        const spec = HOSPITAL_FLOORS.find((item) => item.id === fid);
        const mat = hoverBand.material as THREE.MeshBasicMaterial;
        mat.color.setHex(spec?.accentColor ?? 0xf7f4c8);
        hoverBand.position.set(0.0, (fid - 1) * FLOOR_SPACING + FLOOR_SPACING / 2, -0.2);
        hoverBand.visible = true;
        canvas.style.cursor = "pointer";
      }
    };

    const hitTicketAtEvent = (event: PointerEvent): THREE.Sprite | null => {
      const tg = ticketGroupRef.current;
      if (!tg || tg.children.length === 0) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(tg.children, false);
      return hits.length > 0 ? (hits[0].object as THREE.Sprite) : null;
    };

    const setHoveredTicket = (sprite: THREE.Sprite | null) => {
      if (hoveredTicketRef.current === sprite) return;
      const prev = hoveredTicketRef.current;
      if (prev && prev.userData.baseScale) {
        const [bx, by, bz] = prev.userData.baseScale as [number, number, number];
        prev.scale.set(bx, by, bz);
      }
      hoveredTicketRef.current = sprite;
      if (sprite && sprite.userData.baseScale) {
        const [bx, by, bz] = sprite.userData.baseScale as [number, number, number];
        sprite.scale.set(bx * 1.24, by * 1.24, bz);
        canvas.style.cursor = "pointer";
      } else if (hoveredFloorRef.current === null) {
        canvas.style.cursor = "";
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      downX = event.clientX;
      downY = event.clientY;
    };
    const onPointerMove = (event: PointerEvent) => {
      // Check patient ticket ID badges first so staff can click tickets above heads directly.
      const ticketSprite = hitTicketAtEvent(event);
      if (ticketSprite) {
        setHoverFloor(null);
        setHoveredTicket(ticketSprite);
        return;
      }
      setHoveredTicket(null);
      if (floorRef.current !== "all") {
        setHoverFloor(null);
        return;
      }
      setHoverFloor(hitFloorAtEvent(event));
    };
    const onPointerLeave = () => {
      setHoveredTicket(null);
      setHoverFloor(null);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return;
      const ticketSprite = hitTicketAtEvent(event);
      if (ticketSprite) {
        const entryId = ticketSprite.userData.ticketEntryId as number | undefined;
        const entry = waitingRef.current.find((item) => item.id === entryId);
        if (entry) {
          onSelectPatientRef.current?.(entry);
          return;
        }
      }
      if (floorRef.current !== "all") return;
      const fid = hitFloorAtEvent(event);
      if (fid !== null) {
        setHoverFloor(null);
        onSelectFloorRef.current?.(fid);
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("pointerup", onPointerUp);

    setSceneVersion((v) => v + 1);

    const loader = new GLTFLoader();
    let disposed = false;
    const loadCharacter = (url: string) =>
      new Promise<THREE.Object3D | null>((resolve) => {
        loader.load(
          url,
          (gltf) => {
            const root = gltf.scene;
            root.traverse((object) => {
              const mesh = object as THREE.Mesh;
              if (mesh.isMesh) {
                mesh.castShadow = true;
                mesh.receiveShadow = true;
              }
            });
            resolve(root);
          },
          undefined,
          () => resolve(null),
        );
      });
    void Promise.all([
      loadCharacter("/models/male-doctor.glb"),
      loadCharacter("/models/female-doctor.glb"),
      loadCharacter(patientAvatarUrl("FEMALE")),
      loadCharacter(patientAvatarUrl("MALE")),
      loadCharacter(patientAvatarUrl("OTHER")),
    ]).then(([maleDoctor, femaleDoctor, patientFemale, patientMale, patientOther]) => {
      if (disposed) {
        [maleDoctor, femaleDoctor, patientFemale, patientMale, patientOther].forEach(disposeObject);
        return;
      }
      characterAssetsRef.current = {
        maleDoctor,
        femaleDoctor,
        patients: {
          FEMALE: patientFemale ? makeSeatedVariant(patientFemale) : null,
          MALE: patientMale ? makeSeatedVariant(patientMale) : null,
          OTHER: patientOther ? makeSeatedVariant(patientOther) : null,
        },
        standingPatients: {
          FEMALE: patientFemale,
          MALE: patientMale,
          OTHER: patientOther,
        },
      };
      setAssetVersion((version) => version + 1);
      onModelsLoadedRef.current?.();
    });

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let frame = 0;
    let stopped = false;
    let lastZoomPercent = -1;
    const emitZoom = () => {
      const percent = Math.round(
        distanceToZoomPercent(
          camera.position.distanceTo(controls.target),
          CAMERA_MIN_DISTANCE,
          CAMERA_MAX_DISTANCE,
        ),
      );
      if (percent === lastZoomPercent) return;
      lastZoomPercent = percent;
      onZoomChangeRef.current?.(percent);
    };

    const animate = () => {
      if (stopped) return;
      if (transitioningRef.current) {
        const target = getCameraPose(presetRef.current, floorRef.current, exteriorRef.current);
        const targetPos = new THREE.Vector3(...target.position);
        const targetLook = new THREE.Vector3(...target.target);
        if (reducedRef.current) {
          camera.position.copy(targetPos);
          controls.target.copy(targetLook);
          transitioningRef.current = false;
        } else {
          camera.position.lerp(targetPos, 0.08);
          controls.target.lerp(targetLook, 0.1);
          if (
            camera.position.distanceTo(targetPos) < 0.03 &&
            controls.target.distanceTo(targetLook) < 0.03
          ) {
            camera.position.copy(targetPos);
            controls.target.copy(targetLook);
            transitioningRef.current = false;
          }
        }
      }
      controls.update();

      const pulse = reducedRef.current ? 1 : 0.65 + 0.35 * Math.sin(performance.now() * 0.0045);

      if (cloudsRef.current && !reducedRef.current) {
        cloudsRef.current.children.forEach((cloud, i) => {
          cloud.position.x += 0.008 + (i % 3) * 0.004;
          if (cloud.position.x > 110) cloud.position.x = -110;
        });
      }

      // Animate Floor 1 live room beacons and hinged doors (open on CALLED, closed on IN_SERVICE/IDLE).
      roomRingsRef.current.forEach((ring, index) => {
        const state = roomStatesRef.current[index];
        const mat = ring.material as THREE.MeshBasicMaterial;
        if (!state?.triage) {
          mat.opacity = 0;
        } else {
          mat.color.setHex(TRIAGE_EMISSIVE[state.triage]);
          const isUrgent = state.triage === 1 || state.status === "IN_SERVICE";
          mat.opacity = isUrgent ? 0.34 + 0.44 * pulse : 0.42;
          const scale = isUrgent ? 0.98 + 0.06 * pulse : 1;
          ring.scale.set(scale, scale, 1);
        }

        const pivot = roomDoorPivotsRef.current[index];
        if (pivot) {
          const isCalled = state?.status === "CALLED";
          const targetAngle = isCalled ? -1.18 : 0;
          if (reducedRef.current) pivot.rotation.y = targetAngle;
          else pivot.rotation.y += (targetAngle - pivot.rotation.y) * 0.14;
        }
      });

      seatBacksRef.current.forEach((back, index) => {
        if (seatTriageRef.current[index] === 1) {
          const mat = back.material as THREE.MeshStandardMaterial;
          mat.emissiveIntensity = 0.12 + 0.24 * pulse;
        }
      });

      emitZoom();
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(animate);
    };
    animate();

    const onVisibility = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(frame);
      } else {
        window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(animate);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      stopped = true;
      window.cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("wheel", stopPresetTransition);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheelCapture, true);
      window.clearTimeout(scrollHintTimerRef.current);
      controls.removeEventListener("start", stopPresetTransition);
      observer.disconnect();
      controls.dispose();
      disposeObject(hoverBand);
      hoverBandRef.current = null;
      hoveredFloorRef.current = null;
      disposeObject(structureGroupRef.current);
      disposeObject(labelGroupRef.current);
      disposeObject(ticketGroupRef.current);
      const assets = characterAssetsRef.current;
      disposeObject(assets.maleDoctor);
      disposeObject(assets.femaleDoctor);
      disposeObject(assets.patients.FEMALE);
      disposeObject(assets.patients.MALE);
      disposeObject(assets.patients.OTHER);
      disposeObject(assets.standingPatients.FEMALE);
      disposeObject(assets.standingPatients.MALE);
      disposeObject(assets.standingPatients.OTHER);
      characterAssetsRef.current = EMPTY_CHARACTER_ASSETS();
      renderer.dispose();
      canvas.remove();
      sceneRef.current = null;
      structureGroupRef.current = null;
      cloudsRef.current = null;
      roomMeshesRef.current = [];
      roomCapsRef.current = [];
      roomWindowsRef.current = [];
      roomDoorPivotsRef.current = [];
      roomRingsRef.current = [];
      roomStatesRef.current = [];
      seatTriageRef.current = [];
      seatCushionsRef.current = [];
      seatBacksRef.current = [];
      labelGroupRef.current = null;
      ticketGroupRef.current = null;
      characterGroupRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [onFallback]);

  // Build / rebuild hospital structure whenever floor selection changes.
  useEffect(() => {
    const structureGroup = structureGroupRef.current;
    const scene = sceneRef.current;
    if (!structureGroup || !scene) return;

    for (const child of [...structureGroup.children]) {
      structureGroup.remove(child);
      disposeObject(child);
    }

    roomMeshesRef.current = [];
    roomCapsRef.current = [];
    roomWindowsRef.current = [];
    roomDoorPivotsRef.current = [];
    roomRingsRef.current = [];
    seatCushionsRef.current = [];
    seatBacksRef.current = [];
    cloudsRef.current = null;
    if (floor !== "all" && hoverBandRef.current) {
      hoverBandRef.current.visible = false;
      hoveredFloorRef.current = null;
    }

    const isTowerView = floor === "all";
    const showFullShell = isTowerView && exteriorMode === "building";
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.setHex(showFullShell ? 0xe4f1f8 : 0xf8f5f0);
      scene.fog.density = showFullShell ? 0.0024 : isTowerView ? 0.0028 : 0.0046;
    }

    // Virtual earth world (sky dome, drifting clouds, rolling hills, boulevard,
    // parking lot, courtyard fountain & town) ONLY on the Full Building view.
    // Clicking Cutaway or F1–F5 returns cleanly to the focused studio cutaway.
    if (showFullShell) {
      const world = buildVirtualEarthWorld();
      structureGroup.add(world.group);
      cloudsRef.current = world.clouds;
    }

    const floorsToRender = isTowerView
      ? HOSPITAL_FLOORS
      : HOSPITAL_FLOORS.filter((item) => item.id === floor);

    for (const floorSpec of floorsToRender) {
      const yOffset = isTowerView ? (floorSpec.id - 1) * FLOOR_SPACING : 0;
      const { group, liveRefs } = buildFloorGroup(floorSpec, yOffset, {
        isTowerView,
        showFloorBanners: isTowerView && !showFullShell,
      });
      structureGroup.add(group);
      if (liveRefs) {
        roomMeshesRef.current = liveRefs.roomMeshes;
        roomCapsRef.current = liveRefs.roomCaps;
        roomWindowsRef.current = liveRefs.roomWindows;
        roomDoorPivotsRef.current = liveRefs.roomDoorPivots;
        roomRingsRef.current = liveRefs.roomRings;
        seatCushionsRef.current = liveRefs.seatCushions;
        seatBacksRef.current = liveRefs.seatBacks;
      }
    }

    // Full hospital building frame, glass curtain walls, portico, helipad & rooftop sign.
    if (isTowerView) {
      const totalHeight = HOSPITAL_FLOORS.length * FLOOR_SPACING;
      const glassShaft = box(4.0, totalHeight - 0.35, 3.4, 0xbfdced, 0.24);
      glassShaft.position.set(ELEVATOR_POS.x, totalHeight / 2 - 0.15, ELEVATOR_POS.z);
      structureGroup.add(glassShaft);

      structureGroup.add(
        buildHospitalExteriorShell(HOSPITAL_FLOORS, FLOOR_SPACING, showFullShell),
      );
    }
  }, [floor, exteriorMode, sceneVersion]);

  // Apply live queue & room occupancy colors to the active floor (all 5 floors supported!).
  useEffect(() => {
    const activeSpec =
      floor === "all"
        ? FLOOR_1_SPEC
        : HOSPITAL_FLOORS.find((item) => item.id === floor) ?? FLOOR_1_SPEC;
    const isGroundActive = activeSpec.id === 1;

    if (isGroundActive) {
      const cushions = seatCushionsRef.current;
      const backs = seatBacksRef.current;
      const seatTriage: Array<1 | 2 | 3 | null> = [];
      FLOOR_1_SEATS.forEach((_, index) => {
        const entry = waiting[index];
        const level = entry ? (entry.triage_level as 1 | 2 | 3) : undefined;
        seatTriage.push(level ?? null);
        const cushion = cushions[index];
        const back = backs[index];
        const color = level ? TRIAGE_COLORS[level] : 0x475569;
        if (cushion) {
          const material = cushion.material as THREE.MeshStandardMaterial;
          const cushionColor = level
            ? new THREE.Color(color).multiplyScalar(0.55).getHex()
            : 0x475569;
          material.color.setHex(cushionColor);
          material.emissive.setHex(level ? TRIAGE_EMISSIVE[level] : 0x000000);
          material.emissiveIntensity = level ? 0.12 : 0;
          material.needsUpdate = true;
        }
        if (back) {
          const material = back.material as THREE.MeshStandardMaterial;
          const backColor = level
            ? new THREE.Color(color).lerp(new THREE.Color(0x1e293b), 0.2).getHex()
            : 0x64748b;
          material.color.setHex(backColor);
          material.emissive.setHex(level ? TRIAGE_EMISSIVE[level] : 0x000000);
          material.emissiveIntensity = level ? 0.15 : 0;
          material.needsUpdate = true;
        }
      });
      seatTriageRef.current = seatTriage;
    } else {
      seatTriageRef.current = [];
    }

    const activeByRoom = new Map<number, { triage: 1 | 2 | 3; status: string }>();
    for (const doctor of doctors) {
      if (doctor.current_entry) {
        activeByRoom.set(doctor.id, {
          triage: doctor.current_entry.triage_level as 1 | 2 | 3,
          status: doctor.current_entry.status,
        });
      }
    }

    const mappedDoctors = mapDoctorsToFloorSlots(doctors, activeSpec);
    const nextRoomStates: Array<{ triage: 1 | 2 | 3 | null; status: string | null }> = [];
    roomMeshesRef.current.forEach((room, index) => {
      const doctor = mappedDoctors[index];
      const roomId = doctor?.id;
      const active = roomId !== undefined ? activeByRoom.get(roomId) : undefined;
      const level = active?.triage;
      const inService = active?.status === "IN_SERVICE";
      const unconfigured = !doctor;
      const offDuty = doctor ? !doctor.is_active : false;
      nextRoomStates.push({ triage: level ?? null, status: active?.status ?? null });

      const material = room.material as THREE.MeshStandardMaterial;
      const baseBody = isGroundActive
        ? ROOM_BODY_COLORS[index % ROOM_BODY_COLORS.length]
        : tintFromAccent(activeSpec.accentColor, index % 2 === 0 ? 0.8 : 0.88);
      const idleBody = offDuty ? 0xd6d1c8 : baseBody;
      material.color.setHex(level ? TRIAGE_COLORS[level] : idleBody);
      material.emissive.setHex(level ? TRIAGE_EMISSIVE[level] : 0x000000);
      material.emissiveIntensity = level ? (inService ? 0.28 : 0.14) : 0;
      material.opacity = level ? 0.98 : unconfigured ? 0.88 : offDuty ? 0.72 : 0.96;
      material.needsUpdate = true;

      const cap = roomCapsRef.current[index];
      if (cap) {
        const capMaterial = cap.material as THREE.MeshStandardMaterial;
        const baseCap = isGroundActive
          ? ROOM_CAP_COLORS[index % ROOM_CAP_COLORS.length]
          : activeSpec.accentColor;
        const idleCap = offDuty ? 0xa8a29e : baseCap;
        capMaterial.color.setHex(level ? 0xfffdf9 : idleCap);
        capMaterial.emissive.setHex(level ? TRIAGE_EMISSIVE[level] : 0x000000);
        capMaterial.emissiveIntensity = level ? (inService ? 0.22 : 0.1) : 0;
        capMaterial.opacity = level ? 0.96 : unconfigured ? 0.84 : offDuty ? 0.62 : 0.9;
        capMaterial.needsUpdate = true;
      }

      const winMesh = roomWindowsRef.current[index];
      if (winMesh) {
        const winMat = winMesh.material as THREE.MeshStandardMaterial;
        winMat.color.setHex(inService && level ? 0xfff8e1 : 0xf4f8fc);
        winMat.emissive.setHex(inService && level ? TRIAGE_EMISSIVE[level] : 0x000000);
        winMat.emissiveIntensity = inService ? 0.45 : 0;
        winMat.needsUpdate = true;
      }
    });
    roomStatesRef.current = nextRoomStates;
  }, [waiting, doctors, floor, sceneVersion]);

  // Overhead 3D room labels — ALWAYS display room/department title, NEVER doctor names.
  useEffect(() => {
    const group = labelGroupRef.current;
    if (!group) return;
    for (const child of [...group.children]) {
      group.remove(child);
      disposeObject(child);
    }

    const mappedFloor1Doctors = mapDoctorsToFloor1Slots(doctors);
    // In Full Building mode, keep the exterior crisp (rooftop sign + floor banners read clearly).
    if (floor === "all" && exteriorMode === "building") return;

    const activeFloors =
      floor === "all" ? [FLOOR_1_SPEC] : HOSPITAL_FLOORS.filter((item) => item.id === floor);

    for (const floorSpec of activeFloors) {
      const accentHex = `#${floorSpec.accentColor.toString(16).padStart(6, "0")}`;
      const isGround = floorSpec.id === 1;
      const isCompact = floor === "all" || floorSpec.rooms.length > 12;

      floorSpec.rooms.forEach((slot, index) => {
        if (isGround) {
          const doctor = mappedFloor1Doctors[index];
          const active = doctor?.current_entry;
          const roomTitle = resolveLiveRoomTitle(
            doctor?.name,
            doctor?.department || slot.title,
          );
          const label = doctor
            ? makeRoomLabel(roomTitle, {
                roomCode: slot.code,
                ticketCode: active?.ticket_code,
                status: active ? active.status : doctor.is_active ? "IDLE" : "OFF DUTY",
                triage: active ? (active.triage_level as 1 | 2 | 3) : undefined,
                muted: !doctor.is_active && !active,
                accentHex,
                compact: isCompact,
              })
            : makeRoomLabel(slot.title, {
                roomCode: `${slot.code} · WING READY`,
                muted: true,
                accentHex,
                compact: isCompact,
              });
          label.position.set(slot.x, 3.28, slot.z);
          group.add(label);
        } else {
          const floorMapped = mapDoctorsToFloorSlots(doctors, floorSpec);
          const doctor = floorMapped[index];
          const active = doctor?.current_entry;
          const specWord = slot.specialistCount === 1 ? "SPECIALIST" : "SPECIALISTS";
          const label = makeRoomLabel(slot.title, {
            roomCode: doctor ? slot.code : `${slot.code} · ${slot.specialistCount} ${specWord}`,
            ticketCode: active?.ticket_code,
            status: active
              ? active.status
              : doctor
                ? doctor.is_active
                  ? "ON DUTY"
                  : "OFF DUTY"
                : "READY",
            triage: active ? (active.triage_level as 1 | 2 | 3) : undefined,
            muted: doctor ? !doctor.is_active && !active : false,
            accentHex,
            compact: isCompact,
          });
          label.position.set(slot.x, 3.28, slot.z);
          group.add(label);
        }
      });
    }
  }, [doctors, floor, exteriorMode, sceneVersion]);

  // Floating ticket pills above occupied waiting chairs on Floor 1.
  useEffect(() => {
    const group = ticketGroupRef.current;
    if (!group) return;
    for (const child of [...group.children]) {
      group.remove(child);
      disposeObject(child);
    }
    if (floor !== "all" && floor !== 1) return;
    if (floor === "all" && exteriorMode === "building") return;

    hoveredTicketRef.current = null;
    waiting.slice(0, FLOOR_1_SEATS.length).forEach((entry, index) => {
      const [x, z] = FLOOR_1_SEATS[index];
      const triage = (entry.triage_level as 1 | 2 | 3) || 3;
      const badge = makeTicketBadge(entry.ticket_code, triage);
      badge.userData.ticketEntryId = entry.id;
      badge.userData.ticketCode = entry.ticket_code;
      badge.userData.baseScale = [badge.scale.x, badge.scale.y, badge.scale.z];
      badge.position.set(x, 1.92, z);
      group.add(badge);
    });
  }, [waiting, floor, exteriorMode, sceneVersion]);

  // Standing clinicians & seated waiting patients on Floor 1 (patients hidden inside room when IN_SERVICE).
  useEffect(() => {
    const group = characterGroupRef.current;
    if (!group) return;
    for (const child of [...group.children]) group.remove(child);
    const assets = characterAssetsRef.current;

    if (floor === "all" && exteriorMode === "building") return;
    if (floor === "all" || floor === 1) {
      const mappedFloor1Doctors = mapDoctorsToFloor1Slots(doctors);
      FLOOR_1_SPEC.rooms.forEach((slot, index) => {
        const doctor = mappedFloor1Doctors[index];
        if (!doctor) return;
        const southFacing = slot.facing === "south";
        const entry = doctor.current_entry;
        const isInService = entry?.status === "IN_SERVICE";
        const isCalled = entry?.status === "CALLED";

        if (doctor.is_active && !isInService) {
          const template = doctor.id % 2 === 0 ? assets.maleDoctor : assets.femaleDoctor;
          if (template) {
            const dx = southFacing ? slot.x - 0.55 : slot.x - 2.35;
            const dz = southFacing ? slot.z + 2.25 : slot.z - 0.55;
            placeCharacter(group, template, dx, dz, 1.55, Math.atan2(0 - dx, 3.0 - dz));
          }
        }

        // Patient stands outside facing open door ONLY while CALLED.
        if (isCalled && entry) {
          const patientTemplate =
            assets.standingPatients[entry.patient_gender] ??
            assets.standingPatients.OTHER ??
            assets.standingPatients.MALE ??
            assets.standingPatients.FEMALE;
          if (patientTemplate) {
            const px = southFacing ? slot.x + 0.72 : slot.x - 2.35;
            const pz = southFacing ? slot.z + 2.15 : slot.z + 0.68;
            const doorX = southFacing ? slot.x + 0.72 : slot.x - 1.5;
            const doorZ = southFacing ? slot.z + 1.3 : slot.z + 0.68;
            placeCharacter(group, patientTemplate, px, pz, 1.5, Math.atan2(doorX - px, doorZ - pz));
          }
        }
      });

      waiting.slice(0, FLOOR_1_SEATS.length).forEach((entry, index) => {
        const [x, z] = FLOOR_1_SEATS[index];
        const template =
          assets.patients[entry.patient_gender] ??
          assets.patients.OTHER ??
          assets.patients.MALE ??
          assets.patients.FEMALE;
        if (!template) return;
        placeSeatedCharacter(group, template, x, z, 1.55);
      });
    } else {
      // Upper floors (F2–F5): place EVERY active suite doctor outside their own door + Nurse Station!
      const floorSpec = HOSPITAL_FLOORS.find((item) => item.id === floor);
      if (floorSpec) {
        const mapped = mapDoctorsToFloorSlots(doctors, floorSpec);
        floorSpec.rooms.forEach((slot, index) => {
          const doctor = mapped[index];
          const entry = doctor?.current_entry;
          const isInService = entry?.status === "IN_SERVICE";
          const isCalled = entry?.status === "CALLED";
          const isOnDuty = doctor ? doctor.is_active : false;

          // Place clinician outside their suite door whenever on duty and not inside IN_SERVICE.
          if (isOnDuty && !isInService) {
            const template =
              (doctor ? doctor.id : index) % 2 === 0 ? assets.maleDoctor : assets.femaleDoctor;
            if (template) {
              const rot = facingRotationY(slot.facing);
              const sinR = Math.sin(rot);
              const cosR = Math.cos(rot);
              const lx = -0.55;
              const lz = 2.28;
              const dx = slot.x + lx * cosR + lz * sinR;
              const dz = slot.z - lx * sinR + lz * cosR;
              placeCharacter(group, template, dx, dz, 1.52, Math.atan2(0 - dx, 3.0 - dz));
            }
          }

          // Patient faces the open doorway ONLY while CALLED.
          if (isCalled && entry) {
            const patientTemplate =
              assets.standingPatients[entry.patient_gender] ??
              assets.standingPatients.OTHER ??
              assets.standingPatients.MALE ??
              assets.standingPatients.FEMALE;
            if (patientTemplate) {
              const rot = facingRotationY(slot.facing);
              const sinR = Math.sin(rot);
              const cosR = Math.cos(rot);
              const lx = 0.72;
              const lz = 2.15;
              const px = slot.x + lx * cosR + lz * sinR;
              const pz = slot.z - lx * sinR + lz * cosR;
              placeCharacter(group, patientTemplate, px, pz, 1.48, rot + Math.PI);
            }
          }
        });
      }

      const nurseTemplate = floor % 2 === 0 ? assets.femaleDoctor : assets.maleDoctor;
      if (nurseTemplate) {
        placeCharacter(group, nurseTemplate, 0.0, -3.0, 1.55, 0);
      }
    }
  }, [doctors, waiting, floor, exteriorMode, assetVersion, sceneVersion]);

  return (
    <div
      className={`clinic-host ${interactionMode === "pan" ? "clinic-host--pan" : ""}`}
      ref={hostRef}
      data-testid="clinic-host"
    >
      {scrollHintVisible && !wheelZoom ? (
        <div className="clinic-scroll-hint" role="status" aria-live="polite">
          Page scroll active · Hold Ctrl / ⌘ + scroll to zoom 3D
        </div>
      ) : null}
    </div>
  );
});
