import * as THREE from "three";
import { CLINIC_ZONES } from "/static/js/scene.js";
import { movePatient, pulseEmergency, fadeOutPatient } from "/static/js/animation.js";
import { getSpeedConfig } from "/static/js/sim_state.js";

const MAX_PATIENTS = 200;
const TRIAGE_COLORS = {
  1: 0xef4444,
  2: 0xf59e0b,
  3: 0x22c55e,
};

function killMeshTweens(mesh) {
  const gsap = typeof window !== "undefined" ? window.gsap : null;
  if (!gsap) return;
  gsap.killTweensOf(mesh.position);
  gsap.killTweensOf(mesh.scale);
  gsap.killTweensOf(mesh.userData.mat);
}

function createFigureMesh() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    roughness: 0.4,
    metalness: 0.2,
    transparent: true,
    opacity: 1,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.85, 12), mat);
  body.position.y = 0.45;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 12), mat);
  head.position.y = 1.05;
  group.add(body, head);
  group.userData.mat = mat;
  group.userData.gen = 0;
  group.userData.inUse = false;
  group.userData.pulsing = false;
  group.visible = false;
  return group;
}

export class PatientPool {
  constructor(scene) {
    this.pool = [];
    this.active = new Map();
    for (let i = 0; i < MAX_PATIENTS; i += 1) {
      const mesh = createFigureMesh();
      scene.add(mesh);
      this.pool.push(mesh);
    }
  }

  _acquire(ticketCode, triageLevel) {
    let mesh = this.active.get(ticketCode);
    if (!mesh) {
      mesh = this.pool.find((m) => !m.visible && !m.userData.inUse);
      if (!mesh) return null;
      mesh.userData.gen = (mesh.userData.gen || 0) + 1;
      killMeshTweens(mesh);
      mesh.userData.pulsing = false;
      mesh.scale.set(1, 1, 1);
      mesh.userData.inUse = true;
      mesh.userData.mat.opacity = 1;
      mesh.position.copy(CLINIC_ZONES.entrance);
      mesh.visible = true;
      this.active.set(ticketCode, mesh);
    } else if (triageLevel !== 1 && mesh.userData.pulsing) {
      killMeshTweens(mesh);
      mesh.userData.pulsing = false;
      mesh.scale.set(1, 1, 1);
    }
    const color = TRIAGE_COLORS[triageLevel] ?? TRIAGE_COLORS[3];
    mesh.userData.mat.color.setHex(color);
    mesh.userData.triage = triageLevel;
    if (triageLevel === 1) {
      pulseEmergency(mesh);
    }
    return mesh;
  }

  reset() {
    this.active.clear();
    for (const mesh of this.pool) {
      mesh.userData.gen = (mesh.userData.gen || 0) + 1;
      killMeshTweens(mesh);
      mesh.userData.pulsing = false;
      mesh.userData.inUse = false;
      mesh.scale.set(1, 1, 1);
      mesh.userData.mat.opacity = 1;
      mesh.visible = false;
    }
  }

  sync(waitingList, doctorsList, options = {}) {
    const speedCfg = getSpeedConfig(options.speedMultiplier ?? 1);
    const moveDuration =
      typeof options.moveDuration === "number"
        ? options.moveDuration
        : speedCfg.moveDuration;
    const fadeDuration =
      typeof options.fadeDuration === "number"
        ? options.fadeDuration
        : speedCfg.fadeDuration;

    const seen = new Set();

    waitingList.forEach((entry, index) => {
      const code = entry.ticket_code;
      seen.add(code);
      const mesh = this._acquire(code, entry.triage_level);
      if (!mesh) return;
      const seat = CLINIC_ZONES.seats[index % CLINIC_ZONES.seats.length];
      movePatient(mesh, seat, moveDuration);
    });

    doctorsList.forEach((doc, index) => {
      const entry = doc.current_entry;
      if (!entry) return;
      const code = entry.ticket_code;
      seen.add(code);
      const mesh = this._acquire(code, entry.triage_level);
      if (!mesh) return;
      const room = CLINIC_ZONES.rooms[index % CLINIC_ZONES.rooms.length];
      movePatient(mesh, room, moveDuration);
    });

    for (const [code, mesh] of this.active.entries()) {
      if (!seen.has(code)) {
        this.active.delete(code);
        fadeOutPatient(
          mesh,
          () => {
            mesh.visible = false;
            mesh.userData.inUse = false;
            mesh.userData.pulsing = false;
            mesh.scale.set(1, 1, 1);
            mesh.userData.mat.opacity = 1;
          },
          fadeDuration
        );
      }
    }
  }
}
