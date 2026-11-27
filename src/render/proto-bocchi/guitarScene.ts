/**
 * PROTÓTIPO (descartável) — gameplay 3D da Bocchi.
 * Pergunta: "como a guitarra 3D da Bocchi deve ser e parecer?"
 * Três variantes trocáveis por ?variant= na tela de jogo (só em dev).
 * Usa a engine real (relógio, julgamento, charts); só o desenho muda.
 */
import * as THREE from 'three';
import type { CompiledChart } from '$core/chart/compile';
import { NoteState, type JudgeEvent, type Judgement } from '$core/judge/judge';

export interface Lane {
  /** onde a nota é tocada */
  pick: THREE.Vector3;
  /** de onde a nota vem */
  far: THREE.Vector3;
  /** direção em que a corda vibra */
  normal: THREE.Vector3;
}

export interface ProtoOpts {
  scrollTimeMs: number;
  theme: number;
  /** rótulo das teclas (D F J K), mostrado nas cordas no solo */
  keyLabels?: string[];
}

const JUDGE_CSS: Record<Judgement, string> = {
  kessoku: '#ffd84d',
  perfect: '#ff8fc4',
  great: '#6cd4ff',
  good: '#8cf08c',
  miss: '#ff4d6a',
};

/** gradiente de 3 degraus: sombra chapada de anime */
function toonGradient() {
  const t = new THREE.DataTexture(
    new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]),
    3,
    1,
  );
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** palheta de guitarra: as notas da Bocchi */
function pickGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.55);
  s.quadraticCurveTo(0.55, 0.0, 0.48, 0.32);
  s.quadraticCurveTo(0.0, 0.62, -0.48, 0.32);
  s.quadraticCurveTo(-0.55, 0.0, 0, -0.55);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelSize: 0.04,
    bevelThickness: 0.03,
    bevelSegments: 2,
  });
  g.center();
  return g;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface NoteObj {
  head: THREE.Group;
  hold: THREE.Mesh | null;
}

export abstract class GuitarScene {
  combo = 0;
  fever = false;
  energy = 0;
  /** 0–1: medidor de ansiedade (vem do HP) */
  anxiety = 0;

  protected readonly renderer: THREE.WebGLRenderer;
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
  protected readonly toon = toonGradient();
  protected lanes: Lane[] = [];
  protected noteSize = 0.5;
  protected readonly keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  protected readonly ambient = new THREE.AmbientLight(0xffffff, 0.9);
  protected baseBg = new THREE.Color(0x140e12);
  protected time = 0;

  private readonly canvas: HTMLCanvasElement;
  protected readonly overlay: HTMLDivElement;
  private readonly judgeEl: HTMLDivElement;
  private readonly comboEl: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly ro: ResizeObserver;
  private readonly pickGeo = pickGeometry();
  private readonly laneMats: THREE.MeshToonMaterial[] = [];
  private readonly dimMat = new THREE.MeshToonMaterial({ color: 0x555555 });
  private readonly outlineMat = new THREE.MeshBasicMaterial({
    color: 0x0d0a12,
    side: THREE.BackSide,
  });
  private readonly live = new Map<number, NoteObj>();
  private readonly pool: NoteObj[] = [];
  private strings: THREE.Mesh[] = [];
  private stringHit: number[] = [];
  private receptors: THREE.Mesh[] = [];
  private readonly frets: THREE.Mesh[] = [];
  private readonly flashes: { s: THREE.Sprite; age: number }[] = [];
  private readonly glowTex = glowTexture();
  private camBase = new THREE.Vector3();
  private lastPerf = performance.now();
  private judgeAge = 9;

  constructor(
    host: HTMLElement,
    protected readonly chart: CompiledChart,
    protected readonly opts: ProtoOpts,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

    this.overlay = document.createElement('div');
    this.overlay.style.cssText =
      'position:absolute;inset:0;pointer-events:none;font-family:Orbitron,sans-serif';
    this.vignette = document.createElement('div');
    this.vignette.style.cssText =
      'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center, transparent 35%, rgba(40,0,30,0.95) 100%);transition:opacity .3s';
    this.judgeEl = document.createElement('div');
    this.judgeEl.style.cssText =
      'position:absolute;left:50%;top:22%;transform:translateX(-50%);font-size:34px;font-weight:900;letter-spacing:3px;-webkit-text-stroke:2px #0d0a12;opacity:0';
    this.comboEl = document.createElement('div');
    this.comboEl.style.cssText =
      'position:absolute;left:50%;top:10%;transform:translateX(-50%);font-size:56px;font-weight:900;color:#fff;opacity:.3;-webkit-text-stroke:2px #0d0a12';
    this.overlay.append(this.vignette, this.comboEl, this.judgeEl);
    host.appendChild(this.overlay);

    this.scene.add(this.ambient, this.keyLight);
    this.keyLight.position.set(4, 10, 6);
    this.scene.background = this.baseBg.clone();

    const theme = new THREE.Color(opts.theme);
    const inner = theme.clone().lerp(new THREE.Color(0xffffff), 0.55);
    for (const c of [theme, inner, inner, theme])
      this.laneMats.push(new THREE.MeshToonMaterial({ color: c, gradientMap: this.toon }));

    this.build();
    this.camBase.copy(this.camera.position);
    this.buildStrings();

    this.ro = new ResizeObserver(() => this.resize(host));
    this.ro.observe(host);
    this.resize(host);
  }

  /** cada variante monta câmera, cordas (lanes) e cenário */
  protected abstract build(): void;
  /** animação própria da variante (plateia, mão etc.) */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected onFrame(dt: number, lanesDown: (l: number) => boolean): void {}

  protected toonMat(color: number) {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.toon });
  }

  /** contorno preto de anime: casca invertida um pouco maior */
  protected outline(mesh: THREE.Mesh, scale = 1.06) {
    const o = new THREE.Mesh(mesh.geometry, this.outlineMat);
    o.scale.setScalar(scale);
    mesh.add(o);
    return mesh;
  }

  private resize(host: HTMLElement) {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private buildStrings() {
    const up = new THREE.Vector3(0, 1, 0);
    this.lanes.forEach((l, i) => {
      const dir = l.far.clone().sub(l.pick);
      const start = l.pick.clone().addScaledVector(dir.clone().normalize(), -1.2);
      const len = l.far.distanceTo(start);
      const geo = new THREE.CylinderGeometry(0.018 + i * 0.006, 0.018 + i * 0.006, len, 6);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xcfc6d6 }));
      m.position.copy(start).add(l.far).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(up, dir.normalize());
      m.userData.base = m.position.clone();
      this.scene.add(m);
      this.strings.push(m);
      this.stringHit.push(9);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(this.noteSize * 0.62, this.noteSize * 0.07, 8, 32),
        new THREE.MeshBasicMaterial({ color: this.laneMats[i]!.color }),
      );
      ring.position.copy(l.pick);
      this.scene.add(ring);
      this.receptors.push(ring);
    });
  }

  private at(lane: Lane, u: number, out = new THREE.Vector3()) {
    return out.copy(lane.pick).lerp(lane.far, u);
  }

  private acquire(isHold: boolean): NoteObj {
    let n = this.pool.pop();
    if (!n) {
      const mesh = new THREE.Mesh(this.pickGeo, this.laneMats[0]);
      this.outline(mesh, 1.12);
      const head = new THREE.Group();
      head.add(mesh);
      n = { head, hold: null };
    }
    if (isHold && !n.hold) {
      n.hold = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), this.laneMats[0]);
    }
    this.scene.add(n.head);
    if (isHold && n.hold) this.scene.add(n.hold);
    return n;
  }

  private release(id: number) {
    const n = this.live.get(id);
    if (!n) return;
    this.live.delete(id);
    n.head.removeFromParent();
    n.hold?.removeFromParent();
    this.pool.push(n);
  }

  update(
    time: number,
    state: Uint8Array,
    events: JudgeEvent[],
    lanesDown: (lane: number) => boolean,
  ) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastPerf) / 1000);
    this.lastPerf = now;
    this.time = time;
    const scroll = this.opts.scrollTimeMs / 1000;
    for (const e of events) this.onEvent(e);

    // notas
    const seen = new Set<number>();
    const up = new THREE.Vector3(0, 1, 0);
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    for (const n of this.chart.notes) {
      const u = (n.time - time) / scroll;
      if (u > 1.05) break;
      const uEnd = (n.end - time) / scroll;
      if (uEnd < -0.25) continue;
      const s = state[n.id];
      if (s === NoteState.Hit || s === NoteState.HoldDone) continue;
      const lane = this.lanes[n.lane]!;
      let obj = this.live.get(n.id);
      if (!obj) {
        obj = this.acquire(n.isHold);
        this.live.set(n.id, obj);
      }
      seen.add(n.id);
      const dim = s === NoteState.Missed || s === NoteState.HoldDropped;
      const holding = s === NoteState.Holding;
      const mat = dim ? this.dimMat : this.laneMats[n.lane]!;
      const mesh = obj.head.children[0] as THREE.Mesh;
      mesh.material = mat;
      this.at(lane, holding ? 0 : u, obj.head.position);
      obj.head.scale.setScalar(this.noteSize);
      obj.head.lookAt(this.camera.position);
      obj.head.visible = s !== NoteState.HoldDropped;
      if (obj.hold) {
        const a = this.at(lane, holding ? 0 : Math.max(u, -0.25), tmp);
        const b = this.at(lane, Math.min(uEnd, 1.05), tmp2);
        const len = a.distanceTo(b);
        obj.hold.material = mat;
        obj.hold.position.copy(a).add(b).multiplyScalar(0.5);
        obj.hold.scale.set(this.noteSize * 0.16, len, this.noteSize * 0.16);
        obj.hold.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
        obj.hold.visible = len > 0.01;
      }
    }
    for (const id of [...this.live.keys()]) if (!seen.has(id)) this.release(id);

    this.drawFrets(time, scroll);

    // cordas vibram ao tocar; receptores acendem
    this.strings.forEach((m, i) => {
      if (lanesDown(i)) this.stringHit[i] = Math.min(this.stringHit[i]!, 0.02);
      this.stringHit[i]! += dt;
      const t = this.stringHit[i]!;
      const amp = Math.exp(-t * 14) * 0.08;
      m.position
        .copy(m.userData.base)
        .addScaledVector(this.lanes[i]!.normal, Math.sin(t * 90) * amp);
      (m.material as THREE.MeshBasicMaterial).color.set(t < 0.15 ? 0xffffff : 0xcfc6d6);
      const r = this.receptors[i]!;
      r.lookAt(this.camera.position);
      r.scale.setScalar(lanesDown(i) ? 1.18 : 1);
    });

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.age += dt;
      const k = f.age / 0.28;
      if (k >= 1) {
        f.s.removeFromParent();
        this.flashes.splice(i, 1);
        continue;
      }
      f.s.scale.setScalar(this.noteSize * (1 + k * 2.4));
      f.s.material.opacity = 1 - k;
    }

    // ansiedade: vinheta e câmera tremendo; solo (Fever): luz fecha na guitarra
    this.vignette.style.opacity = String(Math.min(1, this.anxiety * 1.1));
    const shake = Math.max(0, this.anxiety - 0.5) * 0.25;
    this.camera.position
      .copy(this.camBase)
      .add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0));
    this.ambient.intensity +=
      ((this.fever ? 0.35 : 0.9) - this.ambient.intensity) * Math.min(1, dt * 4);
    (this.scene.background as THREE.Color).lerp(
      this.fever ? new THREE.Color(0x05030a) : this.baseBg,
      Math.min(1, dt * 3),
    );

    this.judgeAge += dt;
    this.judgeEl.style.opacity = String(
      this.judgeAge < 0.35 ? 1 : Math.max(0, 1 - (this.judgeAge - 0.35) * 4),
    );
    this.comboEl.textContent = this.combo >= 5 ? String(this.combo) : '';

    this.onFrame(dt, lanesDown);
    this.renderer.render(this.scene, this.camera);
  }

  private drawFrets(time: number, scroll: number) {
    // trastes = linhas de beat descendo pelo braço
    const off = this.chart.source.offsetMs / 1000;
    const tm = this.chart.timing;
    const first = this.lanes[0]!;
    const last = this.lanes[this.lanes.length - 1]!;
    let b = Math.ceil(tm.secToBeat(Math.max(0, time - off)));
    let i = 0;
    for (; i < 40; i++, b++) {
      const u = (off + tm.beatToSec(b) - time) / scroll;
      if (u > 1.05) break;
      let m = this.frets[i];
      if (!m) {
        m = new THREE.Mesh(
          new THREE.BoxGeometry(1, 1, 1),
          new THREE.MeshBasicMaterial({ color: 0xb9a37a }),
        );
        this.scene.add(m);
        this.frets.push(m);
      }
      const a = this.at(first, u);
      const c = this.at(last, u);
      const span = c.clone().sub(a);
      const w = span.length() + this.noteSize * 1.6;
      m.position.copy(a).add(c).multiplyScalar(0.5).addScaledVector(first.normal, -0.05);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), span.normalize());
      m.scale.set(w, 0.03, 0.06);
      (m.material as THREE.MeshBasicMaterial).color.set(b % 4 === 0 ? 0xe8d6a8 : 0x6f6250);
      m.visible = true;
    }
    for (; i < this.frets.length; i++) this.frets[i]!.visible = false;
  }

  private onEvent(e: JudgeEvent) {
    if (e.type !== 'judge') return;
    if (e.part === 'head' || e.judgement === 'miss') {
      this.judgeEl.textContent = e.judgement === 'kessoku' ? 'KESSOKU!' : e.judgement.toUpperCase();
      this.judgeEl.style.color = JUDGE_CSS[e.judgement];
      this.judgeAge = 0;
    }
    if (e.judgement !== 'miss' && e.part === 'head') {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: JUDGE_CSS[e.judgement],
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      s.position.copy(this.lanes[e.note.lane]!.pick);
      this.scene.add(s);
      this.flashes.push({ s, age: 0 });
      this.stringHit[e.note.lane] = 0;
    }
  }

  // compatibilidade com a interface do Playfield usada pelo GameView
  triggerCutin() {}

  destroy() {
    this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.renderer.dispose();
    this.canvas.remove();
    this.overlay.remove();
  }
}

/** lanes paralelas: `origin` é a corda do meio na palheta, `dir` vai para longe, `across` separa as cordas */
export function parallelLanes(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  across: THREE.Vector3,
  spacing: number,
  normal: THREE.Vector3,
  count = 4,
): Lane[] {
  return Array.from({ length: count }, (_, i) => {
    const off = across.clone().multiplyScalar((i - (count - 1) / 2) * spacing);
    const pick = origin.clone().add(off);
    return {
      pick,
      far: pick.clone().addScaledVector(dir.clone().normalize(), length),
      normal: normal.clone(),
    };
  });
}
