import * as THREE from "three";
import { FIN, beam, box, contact, cyl, mat, ownMat, projector, rbox, screen } from "./kit";
import { INK } from "./robots";

export const CABLE = 0xc7cfd9;
export const TRIMS = [0x2bb3a3, 0x3b82f6, 0x22a06b, 0xe0a020, 0xef6c4a, 0x5b7cfa];
export const ROUTE = 0x2f8bff;

/** The light a route is drawn with: a dash and a gap, scrolled along the path. */
let dashTex: THREE.CanvasTexture | null = null;
function dashes() {
  if (dashTex) return dashTex;
  const c = document.createElement("canvas");
  c.width = 128; c.height = 32;
  const x = c.getContext("2d")!;
  const grad = x.createLinearGradient(0, 0, 70, 0);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.75, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,1)");
  x.fillStyle = grad;
  x.beginPath(); x.roundRect(4, 9, 66, 14, 7); x.fill();
  dashTex = new THREE.CanvasTexture(c);
  dashTex.wrapS = THREE.RepeatWrapping;
  dashTex.colorSpace = THREE.SRGBColorSpace;
  return dashTex;
}

let haloTex: THREE.CanvasTexture | null = null;
function halo() {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = 4; c.height = 64;
  const x = c.getContext("2d")!;
  const grad = x.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.5, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = grad; x.fillRect(0, 0, 4, 64);
  haloTex = new THREE.CanvasTexture(c);
  return haloTex;
}

/** A flat strip along a curve, its texture running the length of it. */
function ribbon(curve: THREE.Curve<THREE.Vector3>, width: number, y: number, perUnit: number) {
  const n = 96, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const len = curve.getLength();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = curve.getPointAt(t), d = curve.getTangentAt(t);
    const side = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(width / 2);
    pos.push(p.x + side.x, y, p.z + side.z, p.x - side.x, y, p.z - side.z);
    uv.push(t * len * perUnit, 0, t * len * perUnit, 1);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Every route's moving parts, so one tick runs them all. */
const routes = new Set<{ dash: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial; active: boolean; ok: boolean }>();

/**
 * A route between two points: not a cable but a path of light on the floor,
 * the way a robot shows where it is going — dashes flowing from the core out,
 * faint at rest, bright and quick while work is on it.
 */
export function cable(a: THREE.Vector3, b: THREE.Vector3, seed: number) {
  const mid = a.clone().lerp(b, 0.5);
  const side = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar((seed - 0.5) * 3);
  mid.add(side);
  const curve = new THREE.CatmullRomCurve3([a.clone().setY(0.1), mid.setY(0.1), b.clone().setY(0.1)]);
  const tex = dashes().clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  const dash = new THREE.MeshBasicMaterial({ map: tex, color: ROUTE, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const glow = new THREE.MeshBasicMaterial({ map: halo(), color: ROUTE, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const tube = new THREE.Group();
  const under = new THREE.Mesh(ribbon(curve, 1.4, 0.05, 0.08), glow);
  const line = new THREE.Mesh(ribbon(curve, 0.32, 0.07, 0.55), dash);
  under.renderOrder = 1; line.renderOrder = 2;
  tube.add(under, line);
  const r = { dash, glow, active: false, ok: true };
  routes.add(r);
  tube.userData.dispose = () => routes.delete(r);
  return {
    tube, curve,
    setActive(on: boolean) { r.active = on; },
    setOk(ok: boolean) { r.ok = ok; dash.color.set(ok ? ROUTE : 0xb8c0cc); glow.color.set(ok ? ROUTE : 0xb8c0cc); },
  };
}

/** Runs the light along every route. */
export function flowRoutes(dt: number, t: number, reduced: boolean) {
  for (const r of routes) {
    const speed = !r.ok ? 0 : r.active ? 1.6 : 0.35;
    if (!reduced) (r.dash.map as THREE.Texture).offset.x -= dt * speed;
    const target = !r.ok ? 0.3 : r.active ? 0.95 : 0.5;
    r.dash.opacity += (target - r.dash.opacity) * Math.min(1, dt * 4);
    r.glow.opacity += ((r.active ? 0.32 + 0.08 * Math.sin(t * 5) : 0.1) - r.glow.opacity) * Math.min(1, dt * 4);
  }
}

export type Screen = ReturnType<typeof screen>;

// At night a hologram is pale light over the dark floor, so every screen is
// painted again whenever day turns to night or back.
let holoNight = false;
export function isHoloNight() { return holoNight; }
export function setHoloNight(root: THREE.Object3D, on: boolean) {
  holoNight = on;
  root.traverse((o) => { if (o.userData.holo) o.userData.repaint?.(); });
}

/** Paints a computer's screen: who it is, what it is doing, the last lines
 *  of the work, and a cursor while it is busy. */
export function paint(s: Screen, title: string, status: string, lines: string[], busy: boolean, _blink = true) {
  // Dark glass with white type and one blue, as the phone draws it: the
  // name and a blue prompt, what it is doing, a hairline, the last lines of
  // the work with a blue chevron each. The cursor is the screen's own quad,
  // so blinking it never repaints this. On a hologram everything is blue
  // light: deep enough to read against the white world, with a soft halo
  // round each letter.
  s.mesh.userData.repaint = () => paint(s, title, status, lines, busy, _blink);
  const holo = !!s.mesh.userData.holo;
  const night = holo && holoNight;
  let caret: { x: number; y: number; w: number; h: number; color: string } | null = null;
  s.draw((c, w, h) => {
    const k = w / 768; // laid out on the phone's 768-wide screen
    const blue = night ? "#8fb0ff" : holo ? "#2f6bff" : "#5b8dff";
    const ink = night ? "#eef3ff" : holo ? "#1d4ed8" : "rgba(255,255,255,0.95)";
    const text = night ? "rgba(222,232,255,0.94)" : holo ? "rgba(31,63,153,0.92)" : "rgba(255,255,255,0.86)";
    const dim = night ? "rgba(178,200,255,0.82)" : holo ? "rgba(47,107,255,0.62)" : "rgba(255,255,255,0.5)";
    const rule = night ? "rgba(143,176,255,0.32)" : holo ? "rgba(47,107,255,0.28)" : "rgba(255,255,255,0.09)";
    const idle = night ? "rgba(143,176,255,0.32)" : holo ? "rgba(47,107,255,0.25)" : "rgba(255,255,255,0.22)";
    const pad = 36 * k, lineH = 46 * k, top = 150 * k;
    const bg = c.createLinearGradient(0, 0, 0, h);
    if (holo) {
      // The pane: brightest where the beam comes in at the bottom, thinning
      // upward, with fine scan lines.
      // At night the pane is deep blue glass, so its pale type reads over
      // the lit floor as well as the dark.
      if (night) { bg.addColorStop(0, "rgba(10,24,66,0.62)"); bg.addColorStop(1, "rgba(24,52,130,0.72)"); }
      else { bg.addColorStop(0, "rgba(91,141,255,0.05)"); bg.addColorStop(1, "rgba(91,141,255,0.17)"); }
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
      c.fillStyle = "rgba(47,107,255,0.05)";
      for (let y = 0; y < h; y += 6 * k) c.fillRect(0, y, w, 2 * k);
      c.shadowColor = night ? "rgba(70,120,255,0.9)" : "rgba(91,141,255,0.75)";
      c.shadowBlur = 14 * k;
    } else {
      bg.addColorStop(0, "#17212c"); bg.addColorStop(1, "#0c131b");
      c.fillStyle = bg; c.fillRect(0, 0, w, h);
    }
    c.textBaseline = "top";
    const mono = (px: number, weight: number) => `${weight} ${px * k}px 'Geist Mono', 'SF Mono', Menlo, 'PingFang SC', monospace`;
    c.font = mono(38, 600);
    c.fillStyle = ink;
    c.fillText(title, pad, 30 * k);
    c.fillStyle = blue;
    c.fillText(" ~$", pad + c.measureText(title).width, 30 * k);
    c.font = mono(26, 400);
    c.fillStyle = dim;
    c.fillText(status, pad, 84 * k);
    // What it is on: a dot, blue while busy.
    c.fillStyle = busy ? blue : idle;
    c.beginPath(); c.arc(w - pad - 9 * k, 53 * k, 9 * k, 0, Math.PI * 2); c.fill();
    c.fillStyle = rule;
    c.fillRect(pad, 130 * k, w - pad * 2, 2 * k);
    c.font = mono(29, holo ? 500 : 400);
    const maxW = w - pad * 2 - 34 * k;
    const rows: [string, boolean, "tool" | "err" | "prompt" | "text"][] = [];
    const maxRows = 5;
    for (const l of lines) {
      const kind: "tool" | "err" | "prompt" | "text" =
        l.startsWith("▸") ? "tool" : l.startsWith("✗") ? "err" : l.startsWith("$ ") ? "prompt" : "text";
      const body = kind === "tool" ? l.slice(1).trimStart() : kind === "prompt" ? l.slice(2) : l;
      let row = "", first = true;
      for (const ch of body) {
        if (c.measureText(row + ch).width > maxW) {
          rows.push([row, first, kind]);
          first = false;
          row = ch;
        } else {
          row += ch;
        }
      }
      if (row) rows.push([row, first, kind]);
    }
    const shown = rows.slice(-maxRows);
    const errCol = night ? "#ff8e99" : "#c02a38";
    const promptCol = night ? "#c8d9ff" : holo ? "#1d4ed8" : "#9ec0ff";
    shown.forEach(([line, first, kind], i) => {
      const y = top + i * lineH;
      if (first) {
        c.fillStyle = kind === "err" ? errCol : blue;
        c.fillText(kind === "tool" ? "▸" : kind === "prompt" ? "$" : "›", pad, y);
      }
      c.fillStyle = kind === "err" ? errCol : kind === "tool" ? blue : kind === "prompt" ? promptCol : text;
      c.fillText(line, pad + 34 * k, y);
    });
    if (busy) {
      if (shown.length < maxRows) {
        caret = { x: pad + 34 * k, y: top + shown.length * lineH + 6 * k, w: 16 * k, h: 30 * k, color: blue };
      } else {
        const lastLine = shown[shown.length - 1][0];
        const cx = Math.min(w - pad - 18 * k, pad + 34 * k + c.measureText(lastLine).width + 6 * k);
        caret = { x: cx, y: top + (shown.length - 1) * lineH + 6 * k, w: 14 * k, h: 28 * k, color: blue };
      }
    }
    if (holo) return;
    // A sheen across the glass from the top left; no raster, no glow.
    const sheen = c.createLinearGradient(0, 0, w * 0.6, h);
    sheen.addColorStop(0, "rgba(255,255,255,0.06)"); sheen.addColorStop(0.45, "rgba(255,255,255,0.012)"); sheen.addColorStop(0.46, "rgba(255,255,255,0)");
    c.fillStyle = sheen; c.fillRect(0, 0, w, h);
  });
  s.cursor(caret);
}

/** What a desk's light along its front edge says its computer is doing. */
export type DeskLight = "idle" | "busy" | "lost";
export const LIGHT: Record<DeskLight, number> = { idle: 0xd8dee6, busy: 0xf2b416, lost: 0xe2553f };
export function setLight(station: THREE.Object3D, s: DeskLight) {
  ((station.userData.strip as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(LIGHT[s]);
}

/** A robot's own desk: a slim keyboard at its hands and a holographic screen
 *  projected from the far edge saying what it is doing. Part of the robot, so
 *  it goes where the robot goes. */
export function ownDesk(r: THREE.Group) {
  const d = new THREE.Group();
  d.userData.isDesk = true;
  const top = 0.6;
  const desk = rbox(1.25, 0.06, 0.62, FIN.satin(), 0.03);
  desk.position.y = top - 0.03;
  d.add(desk);
  for (const x of [-0.54, 0.54]) {
    const leg = cyl(0.025, 0.025, top - 0.06, 10, FIN.alu(), true);
    leg.position.set(x, 0, 0);
    d.add(leg);
  }
  // Slim keyboard only — the hologram above replaces any physical display.
  const keys = rbox(0.76, 0.026, 0.26, FIN.alu(), 0.014, false);
  keys.position.set(0, top + 0.013, -0.05);
  const keyPad = rbox(0.66, 0.008, 0.18, FIN.aluDark(), 0.004, false);
  keyPad.position.set(0, top + 0.027, -0.05);
  d.add(keys, keyPad);
  // The hologram over the desk, lit from a slit on the desk's far edge.
  const sw = 1.3, sh = 0.76, mid = 1.78;
  const sc = screen(sw, sh, 960, true);
  sc.mesh.position.set(0, mid, 0.22);
  sc.mesh.rotation.y = Math.PI;
  const proj = projector(0.62, 0.12);
  proj.position.set(0, top, 0.22);
  const ray = beam(top + 0.06, mid - sh / 2, 0.5, sw);
  ray.position.z = 0.22;
  ray.rotation.y = Math.PI;
  d.add(proj, ray, sc.mesh);
  d.add(contact(1.6, 1.0, 0.08));
  d.position.z = 0.78;
  r.add(d);
  r.userData.desk = true;
  r.userData.ownScreen = sc;
}

/** A computer at a desk, monitor (or laptop) facing the room. Its screens and
 *  the light along its front edge are in userData; `spots` are where its
 *  robots stand, beside the desk, turned to the screen. */
export function workstation(kind: "desktop" | "laptop" | "console") {
  const g = new THREE.Group();
  const wide = kind === "console" ? 10 : 6.2;
  // The surface: at a robot's hands where one types (a worker's shoulder is
  // about 1.57 up), higher at the queen's console, which she stands before.
  const surface = kind === "console" ? 1.75 : 1.15;
  const top = rbox(wide, 0.16, 3, FIN.satin(), 0.07);
  top.position.y = surface - 0.2;
  g.add(top);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    // Slim aluminium legs, as a good desk has.
    const leg = cyl(0.06, 0.06, surface - 0.16, 16, FIN.alu(), true);
    leg.position.set(x * (wide / 2 - 0.35), 0, z * 1.2);
    g.add(leg);
  }
  const screens: Screen[] = [];
  // A monitor is a hologram: a slim projector on the desk, a faint beam, and
  // the screen hanging in the air above it with no glass and no frame.
  const monitor = (x: number, tilt = 0) => {
    const m = new THREE.Group();
    const sw = 3.05, sh = 1.8, mid = 0.75 + 1.025;
    const sc = screen(sw, sh, 1024, true);
    sc.mesh.position.set(0, mid, 0);
    m.add(projector(1.3), beam(0.08, mid - sh / 2, 1.1, sw), sc.mesh);
    m.position.set(x, surface, -0.6);
    m.rotation.y = tilt;
    screens.push(sc);
    g.add(m);
  };
  if (kind === "laptop") {
    const base = rbox(3, 0.1, 2.1, FIN.alu(), 0.05);
    base.position.set(0, surface, 0.1);
    const lid = new THREE.Group();
    lid.position.set(0, surface + 0.12, -0.95);
    const back = rbox(3, 2, 0.07, FIN.alu(), 0.05);
    const glassL = rbox(2.92, 1.92, 0.02, FIN.glass(), 0.04, false);
    glassL.position.set(0, 0.04, 0.04);
    lid.add(glassL);
    const sc = screen(2.75, 1.7, 1024);
    sc.mesh.position.set(0, 1, 0.068);
    lid.add(back, sc.mesh);
    lid.rotation.x = -0.18;
    screens.push(sc);
    g.add(base, lid);
  } else if (kind === "console") {
    monitor(-3.3, 0.25); monitor(0); monitor(3.3, -0.25);
  } else {
    monitor(0);
    const keys = rbox(2.4, 0.05, 0.8, FIN.alu(), 0.025, false);
    keys.position.set(0, surface, 0.65);
    g.add(keys);
  }
  // No computer case: what it is doing shows in a line of light along the
  // desk's front edge, just under the top.
  const strip = box(wide - 0.8, 0.035, 0.03, new THREE.MeshBasicMaterial({ color: LIGHT.idle, toneMapped: false }));
  strip.position.set(0, surface - 0.1375, 1.5);
  strip.receiveShadow = false;
  g.add(strip);
  // The soft dark where the desk meets the floor.
  g.add(contact(wide + 1.6, 4.2, 0.13));
  g.userData.screens = screens;
  g.userData.strip = strip;
  // Against the desk's front edge, close enough for the hands to reach the
  // keys, facing the screen.
  g.userData.spots = [new THREE.Vector3(0, 0, 1.95), new THREE.Vector3(-1.7, 0, 1.95), new THREE.Vector3(1.7, 0, 1.95)];
  return g;
}

/** A wrench, the icon of a skill: a handle and an open jaw. */
export function wrench(color: number, size = 1) {
  const g = new THREE.Group();
  const m = mat(color, { rough: 0.25, metal: 0.55 });
  const handle = rbox(0.34, 2.1, 0.2, m, 0.09);
  handle.position.y = -1.05;
  const jaw = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.17, 12, 28, Math.PI * 1.55), m);
  jaw.rotation.z = Math.PI / 2 + Math.PI * 0.225;
  jaw.position.y = 0.32;
  jaw.castShadow = true;
  g.add(handle, jaw);
  g.rotation.z = -0.6;
  g.scale.setScalar(size);
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

/** A plug, the icon of an MCP server: a body, two prongs, a bit of lead. */
export function plug(color: number, size = 1) {
  const g = new THREE.Group();
  const m = mat(color, { rough: 0.3, metal: 0.2 });
  const body = rbox(1, 1.15, 0.75, m, 0.2);
  body.position.y = -0.6;
  const metal = mat(0xc9ced6, { rough: 0.2, metal: 0.9 });
  for (const x of [-0.22, 0.22]) {
    const prong = rbox(0.12, 0.55, 0.08, metal, 0.03);
    prong.position.set(x, 0.55, 0);
    g.add(prong);
  }
  const lead = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.09, 8, 24, Math.PI), mat(INK, { rough: 0.5 }));
  lead.position.set(0.5, -0.6, 0);
  lead.rotation.z = Math.PI;
  g.add(body, lead);
  g.scale.setScalar(size);
  const holder = new THREE.Group();
  holder.add(g);
  return holder;
}

/** A low round stand an icon floats over. */
export function pedestal(r = 1.2) {
  const g = new THREE.Group();
  const p = cyl(r, r * 1.1, 0.5, 64, FIN.satin());
  // A single fine ring of light round its top edge.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.035, 8, 96), ownMat(0xd8e4ff, { emissive: ROUTE, glow: 0.9 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.5;
  g.add(p, ring, contact(r * 3.2, r * 3.2, 0.16));
  return g;
}
