// The triage core (DESIGN.md §3D): a turning glass prism over five priority rails.
// Packets fly in, refract, and drop into the rail of their priority; answers fly back out.
// Budget: one scene per page, < 60 meshes, DPR ≤ 2, paused when hidden; SVG fallback without WebGL.
import gsap from 'gsap';
import * as THREE from 'three';
import type { Priority } from './types';
import { PC, PRIS, reducedMotion } from './util';

export interface Core {
  packetIn(): void;
  drop(p: Priority): void;
  packetOut(p: Priority): void;
  flash(p: Priority): void;
  dispose(): void;
}

const NOOP: Core = { packetIn() {}, drop() {}, packetOut() {}, flash() {}, dispose() {} };

function fallback(host: HTMLElement): Core {
  host.innerHTML = `<svg class="core-fallback" viewBox="0 0 300 160" role="img" aria-label="Triage core: a prism above five priority rails">
    <path d="M150 20 190 70 150 120 110 70Z" fill="none" stroke="#ff4d2e" stroke-width="2"/>
    ${PRIS.map((p, i) => `<rect x="${55 + i * 40}" y="135" width="30" height="6" rx="3" fill="${PC[p]}"/>`).join('')}</svg>`;
  return NOOP;
}

export function createCore(host: HTMLElement, { hero = false } = {}): Core {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  let R: THREE.WebGLRenderer;
  try {
    R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    canvas.remove();
    return fallback(host);
  }
  const RM = reducedMotion();
  R.setPixelRatio(Math.min(2, devicePixelRatio));
  const S = new THREE.Scene();
  const C = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  C.position.set(0, 1.4, 8.2);
  C.lookAt(0, -0.3, 0);
  S.add(new THREE.AmbientLight(0xffffff, 1.6));
  const dl = new THREE.DirectionalLight(0xffffff, 2.2);
  dl.position.set(3, 5, 4);
  S.add(dl);
  const pl = new THREE.PointLight(0xff4d2e, 6, 10);
  pl.position.set(0, 0, 1.5);
  S.add(pl);

  const g = new THREE.OctahedronGeometry(1, 0);
  const prism = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.28 }));
  prism.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xff4d2e })));
  prism.position.y = 0.35;
  S.add(prism);
  const innerMat = new THREE.MeshStandardMaterial({ color: 0xff4d2e, emissive: 0xff4d2e, emissiveIntensity: 0.4 });
  prism.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), innerMat));

  const rails = PRIS.map((p, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 3.2),
      new THREE.MeshStandardMaterial({ color: PC[p], emissive: PC[p], emissiveIntensity: 0.08, roughness: 0.5 }));
    m.position.set((i - 2) * 1.05, -1.35, -0.4);
    S.add(m);
    return m;
  });
  S.fog = new THREE.Fog(hero ? 0x0e0f12 : 0x15161a, 7, 15);      // the floor fades out: no hard edge
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.4;
  S.add(floor);

  const makePacket = () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 }));
    m.visible = false;
    S.add(m);
    return m;
  };
  const packet = makePacket();
  const drifters = hero ? Array.from({ length: 6 }, makePacket) : [];

  let spin = 0.004;
  let raf = 0;
  let px = 0;
  let py = 0;
  const size = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    R.setSize(w, h, false);
    C.aspect = w / h;
    C.fov = w < 420 ? 50 : hero ? 34 : 38;
    C.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(size);
  ro.observe(canvas);
  size();
  const onMove = (e: PointerEvent) => { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; };
  if (hero && !RM) addEventListener('pointermove', onMove);
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (document.hidden || !canvas.clientWidth) return;
    if (!RM) prism.rotation.y += spin;
    if (hero && !RM) {
      C.position.x += (px * 1.6 - C.position.x) * 0.04;
      C.position.y += (1.4 - py * 0.8 - C.position.y) * 0.04;
      C.lookAt(0, -0.3, 0);
    }
    R.render(S, C);
  };
  loop();

  const color = (m: THREE.Mesh, c: THREE.ColorRepresentation) => {
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.color.set(c);
    mat.emissive.set(c);
  };
  const pulse = () => {
    spin = 0.06;
    gsap.to(innerMat, { emissiveIntensity: 1.4, duration: 0.35, yoyo: true, repeat: 3, onComplete: () => { spin = 0.004; } });
  };
  const glow = (p: Priority, from = 0.9, dur = 2.2) => {
    const mat = rails[PRIS.indexOf(p)].material as THREE.MeshStandardMaterial;
    gsap.fromTo(mat, { emissiveIntensity: from }, { emissiveIntensity: 0.08, duration: dur });
  };

  function fly(m: THREE.Mesh, p: Priority, delay = 0) {
    const r = rails[PRIS.indexOf(p)];
    m.visible = true;
    color(m, 0xffffff);
    m.position.set(-4.2 - Math.random(), 1.4 + Math.random() * 0.6, 0.4);
    return gsap.timeline({ delay })
      .to(m.position, { x: 0, y: 0.35, z: 0, duration: 1.1, ease: 'power2.in' })
      .call(() => { color(m, PC[p]); pulse(); })
      .to(m.position, { x: r.position.x, y: -1.2, z: 0.9, duration: 0.8, ease: 'power2.in', delay: 0.3 })
      .call(() => glow(p))
      .to(m.position, { z: -2, duration: 0.9, ease: 'power1.inOut' })
      .set(m, { visible: false });
  }

  // Landing: an endless, gentle stream of complaints being sorted
  let stream: gsap.core.Timeline | null = null;
  if (hero && !RM) {
    stream = gsap.timeline({ repeat: -1 });
    const order: Priority[] = ['P1', 'P0', 'P2', 'P4', 'P3', 'P2'];
    drifters.forEach((m, i) => stream!.add(fly(m, order[i]), i * 1.6));
  }

  return {
    packetIn() {
      if (RM) return;
      gsap.killTweensOf(packet.position);
      packet.visible = true;
      packet.position.set(-4.2, 1.6, 0.4);
      color(packet, 0xffffff);
      gsap.to(packet.position, { x: 0, y: 0.35, z: 0, duration: 1.1, ease: 'power2.in', onComplete: pulse });
    },
    drop(p) {
      if (RM) return glow(p);
      const r = rails[PRIS.indexOf(p)];
      color(packet, PC[p]);
      gsap.timeline().to(packet.position, { x: r.position.x, y: -1.2, z: 0.9, duration: 0.8, ease: 'power2.in' })
        .to(packet.position, { z: -2, duration: 0.9, ease: 'power1.inOut' }).set(packet, { visible: false });
      glow(p);
    },
    packetOut(p) {
      glow(p, 0.9, 1.6);
      if (RM) return;
      const r = rails[PRIS.indexOf(p)];
      gsap.killTweensOf(packet.position);
      packet.visible = true;
      color(packet, PC[p]);
      packet.position.set(r.position.x, -1.2, -2);
      gsap.timeline().to(packet.position, { z: 0.6, duration: 0.7, ease: 'power1.inOut' })
        .to(packet.position, { x: 0, y: 0.35, z: 0, duration: 0.6, ease: 'power2.out', onComplete: pulse })
        .call(() => color(packet, 0x5fe0a0))
        .to(packet.position, { x: -4.4, y: 1.7, z: 0.4, duration: 1, ease: 'power2.in', delay: 0.5 })
        .set(packet, { visible: false });
    },
    flash(p) { glow(p, 1.4, 3); if (!RM) pulse(); },
    dispose() {
      cancelAnimationFrame(raf);
      stream?.kill();
      ro.disconnect();
      removeEventListener('pointermove', onMove);
      R.dispose();
    },
  };
}
