const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function getGsap() {
  return typeof window !== "undefined" ? window.gsap : null;
}

export function animateCameraTo(camera, controls, preset, duration = 1.1) {
  const gsap = getGsap();
  if (!gsap || prefersReducedMotion()) {
    camera.position.set(...preset.pos);
    controls.target.set(...preset.target);
    controls.update();
    return;
  }
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  gsap.to(camera.position, {
    x: preset.pos[0],
    y: preset.pos[1],
    z: preset.pos[2],
    duration,
    ease: "power3.out",
  });
  gsap.to(controls.target, {
    x: preset.target[0],
    y: preset.target[1],
    z: preset.target[2],
    duration,
    ease: "power3.out",
    onUpdate: () => controls.update(),
  });
}

export function movePatient(mesh, target, duration = 0.75) {
  const gsap = getGsap();
  if (!gsap || prefersReducedMotion()) {
    mesh.position.set(target.x, 0, target.z);
    return;
  }
  gsap.killTweensOf(mesh.position);
  gsap.to(mesh.position, {
    x: target.x,
    y: 0,
    z: target.z,
    duration,
    ease: "power2.out",
    overwrite: "auto",
  });
}

export function pulseEmergency(mesh) {
  const gsap = getGsap();
  if (!gsap || prefersReducedMotion() || mesh.userData.pulsing) return;
  gsap.killTweensOf(mesh.scale);
  mesh.scale.set(1, 1, 1);
  mesh.userData.pulsing = true;
  gsap.to(mesh.scale, {
    x: 1.18,
    y: 1.18,
    z: 1.18,
    duration: 0.65,
    repeat: -1,
    yoyo: true,
    ease: "sine.inOut",
  });
}

export function fadeOutPatient(mesh, onDone, duration = 0.5) {
  const gsap = getGsap();
  const fadeGen = mesh.userData.gen ?? 0;
  if (!gsap || prefersReducedMotion()) {
    mesh.userData.pulsing = false;
    mesh.scale.set(1, 1, 1);
    if ((mesh.userData.gen ?? 0) === fadeGen && typeof onDone === "function") {
      onDone();
    }
    return;
  }
  gsap.killTweensOf(mesh.position);
  gsap.killTweensOf(mesh.scale);
  gsap.killTweensOf(mesh.userData.mat);
  mesh.userData.pulsing = false;
  mesh.scale.set(1, 1, 1);
  gsap.to(mesh.userData.mat, {
    opacity: 0,
    duration,
    ease: "power2.in",
    onComplete: () => {
      if ((mesh.userData.gen ?? 0) !== fadeGen) return;
      if (typeof onDone === "function") onDone();
    },
  });
}
