/**
 * Modo da Bocchi: guitarra 3D num palco de live house.
 * - Visão normal: braço da guitarra até o palco (holofotes, amplificadores, plateia),
 *   câmera levemente de lado.
 * - Solo: a câmera gira e mostra as cordas de cima; a lane da esquerda vira a corda
 *   de cima, então as teclas continuam no mesmo lugar.
 * - Ansiedade (0–1): vinheta, plateia se aproximando e, no fim, tudo tremendo.
 * Só desenha: julgamento, relógio e score são os mesmos de qualquer modo.
 */
import * as THREE from 'three';
import type { CompiledChart } from '$core/chart/compile';
import { soloWindows, type TimeWindow } from '$core/chart/sections';
import { NoteState, type Judgement, type JudgeEvent } from '$core/judge/judge';
import type { CompiledNote } from '$core/chart/types';
import type { GameRenderer } from '../../types';
import {
  glowTexture,
  guitarBodyGeometry,
  outline,
  pickGeometry,
  textSprite,
  toonGradient,
} from './toon';

export interface BocchiStageOptions {
  scrollTimeMs: number;
  theme: number;
  keyLabels: string[];
  /** colegas de banda que aparecem no palco como recortes (sem a personagem jogável) */
  band: { id: string; sprite: string }[];
}

const UP = new THREE.Vector3(0, 1, 0);
const PICK_Z = 4;
const NECK_LEN = 24;
const SPACING = 0.7;
const NOTE = 0.6;
const PARTICLES = 320;
/** chão do palco (a guitarra fica em y=0, na cintura), plateia mais baixa, parede do fundo */
const FLOOR_Y = -3;
const CROWD_Y = -4.4;
const STAGE_EDGE = -22;
const WALL_Z = -42;

/** câmera: palco (normal) e solo (de cima, girada 90°: esquerda vira cima) */
const POSE = {
  normal: { pos: new THREE.Vector3(2.4, 3.9, 9.8), at: new THREE.Vector3(-0.3, 0, -7), up: UP },
  solo: {
    pos: new THREE.Vector3(0, 11.5, 0.6),
    at: new THREE.Vector3(0, 0, 0.6),
    up: new THREE.Vector3(-1, 0, 0),
  },
};

const JUDGE_CSS: Record<Judgement, string> = {
  kessoku: '#ffd84d',
  perfect: '#ff8fc4',
  great: '#6cd4ff',
  good: '#8cf08c',
  miss: '#ff4d6a',
};

interface NoteObj {
  head: THREE.Mesh;
  hold: THREE.Mesh | null;
  /** seta do bend */
  mark: THREE.Mesh | null;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class BocchiStage implements GameRenderer {
  combo = 0;
  fever = false;
  energy = 0;
  anxiety = 0;

  private readonly chart: CompiledChart;
  private readonly opts: BocchiStageOptions;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
  private readonly toon = toonGradient();
  private readonly glow = glowTexture();
  private readonly ambient = new THREE.AmbientLight(0xffffff, 0.9);
  private readonly bg = new THREE.Color(0x0e0a14);
  private readonly solos: TimeWindow[];

  // guitarra
  private readonly lanes: { pick: THREE.Vector3; far: THREE.Vector3 }[] = [];
  private readonly laneMats: THREE.MeshBasicMaterial[] = [];
  private readonly dimMat: THREE.MeshBasicMaterial;
  private readonly pickGeo = pickGeometry();
  private readonly holdGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly strings: THREE.Mesh[] = [];
  private readonly stringAge: number[] = [];
  private readonly receptors: THREE.Mesh[] = [];
  private readonly frets: THREE.Mesh[] = [];
  private readonly live = new Map<number, NoteObj>();
  private readonly pool: NoteObj[] = [];
  private readonly chordBars: THREE.Mesh[] = [];
  /** lanes de destino de slides em andamento (o anel pulsa) */
  private readonly slideTargets = new Set<number>();
  /** notas cujo bend já foi acertado (a seta some) */
  private readonly bentIds = new Set<number>();
  /** quanto cada corda está esticada pelo bend (0–1) */
  private readonly stringBend: number[] = [0, 0, 0, 0];
  private lo = 0;

  // palco
  private readonly cones: THREE.Mesh[] = [];
  private crowd!: THREE.InstancedMesh;
  private sticks!: THREE.InstancedMesh;
  private heads!: THREE.InstancedMesh;
  private readonly band: { group: THREE.Group; baseY: number; phase: number }[] = [];
  private disposed = false;
  private readonly crowdPos: THREE.Vector3[] = [];
  private readonly m4 = new THREE.Matrix4();

  // solo
  private hand!: THREE.Mesh;
  private readonly labels: THREE.Sprite[] = [];
  private soloBlend = 0;

  // efeitos
  private readonly flashes: { s: THREE.Sprite; age: number }[] = [];
  private readonly pPos = new Float32Array(PARTICLES * 3);
  private readonly pCol = new Float32Array(PARTICLES * 3);
  private readonly pVel = new Float32Array(PARTICLES * 3);
  private readonly pLife = new Float32Array(PARTICLES);
  private pNext = 0;
  private points!: THREE.Points;

  // DOM por cima (julgamento, combo, vinheta, "SOLO!")
  private readonly canvas: HTMLCanvasElement;
  private readonly overlay: HTMLDivElement;
  private readonly judgeEl: HTMLDivElement;
  private readonly comboEl: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly soloEl: HTMLDivElement;
  /** bilhete com a dica da primeira vez que aparece um slide ou um bend */
  private readonly tipEl: HTMLDivElement;
  private readonly tipsShown = new Set<'slide' | 'bend'>();
  private tipUntil = 0;
  private readonly tipQueue: string[] = [];
  private readonly ro: ResizeObserver;

  private time = 0;
  private clock = 0;
  private lastPerf = performance.now();
  private judgeAge = 9;

  constructor(host: HTMLElement, chart: CompiledChart, opts: BocchiStageOptions) {
    this.chart = chart;
    this.opts = opts;
    this.solos = soloWindows(chart);

    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

    const div = (css: string, text = '') => {
      const d = document.createElement('div');
      d.style.cssText = css;
      d.textContent = text;
      return d;
    };
    this.overlay = div(
      'position:absolute;inset:0;pointer-events:none;font-family:Orbitron,sans-serif',
    );
    this.vignette = div(
      'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center, transparent 30%, rgba(46,0,38,0.96) 100%)',
    );
    this.comboEl = div(
      'position:absolute;left:50%;top:9%;transform:translateX(-50%) rotate(-3deg);font-size:58px;font-weight:900;color:#fff;opacity:.32;-webkit-text-stroke:2px #0d0a12',
    );
    this.judgeEl = div(
      'position:absolute;left:50%;top:21%;font-size:34px;font-weight:900;letter-spacing:3px;-webkit-text-stroke:2px #0d0a12;opacity:0',
    );
    this.soloEl = div(
      'position:absolute;left:6%;top:12%;font:400 64px "Permanent Marker",cursive;color:#ffd84d;-webkit-text-stroke:2px #0d0a12;transform:rotate(-8deg);opacity:0',
      'SOLO!',
    );
    this.tipEl = div(
      'position:absolute;left:50%;top:30%;transform:translateX(-50%) rotate(-1.5deg);max-width:min(90vw,520px);padding:10px 16px;background:#f6dd6a;color:#3a2f0b;font:600 22px/1.15 Caveat,cursive;box-shadow:5px 6px 0 rgba(0,0,0,.45);opacity:0;transition:opacity .25s',
    );
    this.overlay.append(this.vignette, this.comboEl, this.judgeEl, this.soloEl, this.tipEl);
    host.appendChild(this.overlay);

    this.scene.background = this.bg.clone();
    this.scene.fog = new THREE.Fog(0x0e0a14, 24, 60);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 10, 6);
    this.scene.add(this.ambient, key);

    // notas sem sombreamento (cor cheia) e as do meio só um pouco mais claras: contraste máximo
    const theme = new THREE.Color(opts.theme);
    const inner = theme.clone().lerp(new THREE.Color(0xffffff), 0.3);
    for (const c of [theme, inner, inner, theme])
      this.laneMats.push(new THREE.MeshBasicMaterial({ color: c }));
    this.dimMat = new THREE.MeshBasicMaterial({ color: 0x4a4550 });

    for (let i = 0; i < chart.lanes; i++) {
      const pick = new THREE.Vector3((i - (chart.lanes - 1) / 2) * SPACING, 0, PICK_Z);
      this.lanes.push({ pick, far: pick.clone().add(new THREE.Vector3(0, 0, -NECK_LEN)) });
    }

    this.buildGuitar();
    this.buildStage();
    this.buildBand();
    this.buildSoloBits();
    this.buildParticles();
    this.setPose(0);

    this.ro = new ResizeObserver(() => this.resize(host));
    this.ro.observe(host);
    this.resize(host);
  }

  private mat(color: number) {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.toon });
  }

  private resize(host: HTMLElement) {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- construção

  private buildGuitar() {
    const s = this.scene;
    // Les Paul Custom preta da Bocchi, em versão limpa: o braço é o "fundo" das notas,
    // então fica quase preto e liso (sem filetes nem marcações competindo com elas)
    const gold = this.mat(0xd9b24a);
    const cream = this.mat(0xeee4cc);
    const neckLen = NECK_LEN - 1.5; // do encaixe no corpo (z=2,4) até a cabeça
    const neckZ = PICK_Z - 1.6 - neckLen / 2;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, neckLen), this.mat(0x110c0b));
    neck.position.set(0, -0.2, neckZ);
    s.add(outline(neck, 1.005));
    // cabeça (open book) com tarraxas, no fim do braço
    const headZ = PICK_Z - NECK_LEN - 1.4;
    const head = outline(
      new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.22, 2.6), this.mat(0x17161c)),
      1.03,
    );
    head.position.set(0, -0.2, headZ);
    s.add(head);
    for (const side of [-1, 1])
      for (const k of [0, 1, 2]) {
        const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 10), gold);
        peg.rotation.z = Math.PI / 2;
        peg.position.set(side * 2.15, -0.2, headZ + 0.8 - k * 0.8);
        s.add(peg);
      }

    // corpo com filete creme (casca um pouco maior, por baixo)
    const bodyGeo = guitarBodyGeometry();
    const rim = new THREE.Mesh(bodyGeo, cream);
    rim.scale.set(1.035, 1, 1.03);
    rim.position.set(0, -0.28, PICK_Z - 1.62);
    s.add(outline(rim, 1.01));
    const body = new THREE.Mesh(bodyGeo, this.mat(0x17161c));
    body.position.set(0, -0.25, PICK_Z - 1.6);
    s.add(body);

    // captadores pretos (dourado só no contorno) e ponte/cordal dourados, longe da zona de toque
    for (const z of [PICK_Z + 1.5, PICK_Z + 2.4]) {
      const pu = outline(
        new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.18, 0.7), this.mat(0x1c1a20)),
        1.05,
      );
      pu.position.set(0, -0.12, z);
      s.add(pu);
    }
    for (const [z, w] of [
      [PICK_Z + 3.2, 2.2],
      [PICK_Z + 3.9, 2.6],
    ] as const) {
      const part = outline(new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, 0.26), gold), 1.05);
      part.position.set(0, -0.1, z);
      s.add(part);
    }

    // cordas (mais grossas nas graves) e receptores em forma de anel
    this.lanes.forEach((l, i) => {
      const start = l.pick.clone().add(new THREE.Vector3(0, 0, 3.0)); // começa na ponte
      const len = start.distanceTo(l.far);
      const r = 0.018 + (this.lanes.length - 1 - i) * 0.006;
      const str = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, len, 6),
        new THREE.MeshBasicMaterial({ color: 0x8f879c }),
      );
      str.position.copy(start).add(l.far).multiplyScalar(0.5);
      str.quaternion.setFromUnitVectors(UP, l.far.clone().sub(start).normalize());
      str.userData.base = str.position.clone();
      s.add(str);
      this.strings.push(str);
      this.stringAge.push(9);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(NOTE * 0.62, NOTE * 0.07, 8, 32),
        new THREE.MeshBasicMaterial({ color: this.laneMats[i]!.color }),
      );
      ring.position.copy(l.pick);
      s.add(ring);
      this.receptors.push(ring);
    });
  }

  /**
   * A Starry vista de cima do palco: a Bocchi (câmera) toca de frente para a plateia.
   * Chão do palco bem abaixo da guitarra (ela segura na cintura), borda do palco,
   * a plateia num nível mais baixo e a parede do fundo com pôsteres e letreiro.
   */
  private buildStage() {
    const s = this.scene;
    const add = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => {
      o.position.set(x, y, z);
      s.add(o);
      return o;
    };
    const box = (w: number, h: number, d: number, color: number, line = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
      return line ? outline(m, 1.02) : m;
    };
    const cyl = (r: number, h: number, color: number, seg = 16) =>
      outline(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), this.mat(color)), 1.04);

    // chão de tábuas do palco + borda
    const plank = document.createElement('canvas');
    plank.width = 64;
    plank.height = 256;
    const pc = plank.getContext('2d')!;
    pc.fillStyle = '#2a1d18';
    pc.fillRect(0, 0, 64, 256);
    pc.fillStyle = '#1d1410';
    for (let y = 0; y < 256; y += 64) pc.fillRect(0, y, 64, 3);
    pc.fillRect(0, 0, 2, 256);
    const plankTex = new THREE.CanvasTexture(plank);
    plankTex.wrapS = plankTex.wrapT = THREE.RepeatWrapping;
    plankTex.repeat.set(14, 8);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshToonMaterial({ map: plankTex, gradientMap: this.toon }),
    );
    floor.rotation.x = -Math.PI / 2;
    add(floor, 0, FLOOR_Y, STAGE_EDGE + 17);
    add(box(34, 1.4, 1.2, 0x1a1418), 0, FLOOR_Y - 0.7, STAGE_EDGE - 0.6);
    // monitores de retorno na borda
    for (const x of [-4.5, 4.5]) {
      const wedge = add(box(2.4, 1.1, 1.4, 0x141214), x, FLOOR_Y + 0.55, STAGE_EDGE + 1.6);
      wedge.rotation.x = -0.35;
    }

    // Nijika: bateria atrás, à esquerda (bumbo com pele amarela, caixa, tons, pratos)
    const dx = -9.5;
    const dz = -5;
    const kick = add(cyl(1.0, 1.0, 0xf2d64b, 24), dx, FLOOR_Y + 1.0, dz);
    kick.rotation.x = Math.PI / 2;
    add(cyl(0.5, 0.35, 0xe8e2d2), dx + 1.4, FLOOR_Y + 1.7, dz - 0.6);
    for (const [ox, oz] of [
      [-0.5, -0.4],
      [0.5, -0.4],
    ] as const)
      add(cyl(0.42, 0.45, 0xf2d64b), dx + ox, FLOOR_Y + 2.3, dz + oz);
    for (const [ox, oz, y] of [
      [-1.6, -0.2, 3.3],
      [1.9, -0.8, 3.0],
      [0.2, -1.4, 3.6],
    ] as const) {
      add(cyl(0.05, y, 0x777777, 6), dx + ox, FLOOR_Y + y / 2, dz + oz);
      const cym = add(cyl(0.85, 0.04, 0xd9b24a, 24), dx + ox, FLOOR_Y + y, dz + oz);
      cym.rotation.z = 0.25;
    }

    // Ryo: amplificador de baixo à direita
    add(box(2.8, 3.8, 1.8, 0x1a1818), 7.4, FLOOR_Y + 1.9, -9);
    add(box(2.3, 2.3, 0.05, 0x3b3536, false), 7.4, FLOOR_Y + 1.6, -8.08);
    // Kita: pedestal de microfone na frente, à esquerda
    add(cyl(0.05, 4.4, 0x777777, 6), -4.6, FLOOR_Y + 2.2, -15.2);
    add(cyl(0.5, 0.08, 0x333333), -4.6, FLOOR_Y + 0.04, -15.2);
    const mic = add(cyl(0.12, 0.5, 0x222222, 8), -4.6, FLOOR_Y + 4.5, -15.0);
    mic.rotation.x = 0.6;

    // parede do fundo com pôsteres colados tortos e o letreiro
    add(box(60, 20, 0.5, 0x15101a, false), 0, FLOOR_Y + 8, WALL_Z);
    const posterColors = [0xe86ca6, 0x3a8fd9, 0xf2d64b, 0xe63e3e, 0xf4eef7, 0x8cf08c];
    for (let i = 0; i < 9; i++) {
      const p = add(
        box(2.4, 3.2, 0.05, posterColors[i % posterColors.length]!, false),
        -15 + i * 3.8,
        FLOOR_Y + 9 + ((i * 7) % 3) * 0.7,
        WALL_Z + 0.3,
      );
      p.rotation.z = (((i * 37) % 9) / 8 - 0.5) * 0.3;
    }
    const sign = textSprite('STARRY', '#ffd84d', 48);
    sign.scale.set(14, 7, 1);
    add(sign, 0, FLOOR_Y + 13, WALL_Z + 1);

    // holofotes do teto
    for (const x of [-7, 0, 7]) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.8, 16, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: this.opts.theme,
          transparent: true,
          opacity: 0.08,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      add(cone, x, FLOOR_Y + 8, STAGE_EDGE + 2);
      this.cones.push(cone);
    }

    // plateia: corpo + cabeça + lightstick, em instancing (uma chamada de desenho cada)
    const n = 100;
    const crowdMat = this.mat(0x3a2f45);
    this.crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.5, 1.1, 4, 8), crowdMat, n);
    this.heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 12, 10), crowdMat, n);
    this.sticks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.8, 6),
      new THREE.MeshBasicMaterial({ color: this.opts.theme }),
      n,
    );
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 20);
      this.crowdPos.push(
        new THREE.Vector3(
          ((i % 20) - 9.5) * 1.45 + (row % 2) * 0.6,
          CROWD_Y + 1.05,
          STAGE_EDGE - 3 - row * 1.7,
        ),
      );
    }
    s.add(this.crowd, this.heads, this.sticks);
  }

  /**
   * A banda como recortes de papel em pé no palco (as artes 2D, com borda branca):
   * combina com a colagem dos menus e evita modelos 3D de anime "estranhos".
   */
  private buildBand() {
    const spots: Record<string, [number, number]> = {
      nijika: [-9.5, -6.7],
      ryo: [5.6, -9.6],
      kita: [-4.6, -16.2],
      bocchi: [5.6, -9.6],
    };
    const loader = new THREE.ImageLoader();
    this.opts.band.forEach((m, i) => {
      const [x, z] = spots[m.id] ?? [-6 + i * 6, -12];
      loader.load(m.sprite, (img) => {
        if (this.disposed) return;
        const h = 5.6;
        const w = (h * img.width) / img.height;
        const art = new THREE.Texture(img);
        art.colorSpace = THREE.SRGBColorSpace;
        art.needsUpdate = true;
        // silhueta branca = a mesma arte pintada de branco (borda do recorte)
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        const group = new THREE.Group();
        const border = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 1.06, h * 1.03),
          new THREE.MeshBasicMaterial({
            map: new THREE.CanvasTexture(c),
            alphaTest: 0.5,
            side: THREE.DoubleSide,
          }),
        );
        const face = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({
            map: art,
            alphaTest: 0.5,
            side: THREE.DoubleSide,
            color: 0xd8d0dc,
          }),
        );
        border.position.z = -0.02;
        group.add(border, face);
        group.position.set(x, FLOOR_Y + h / 2, z);
        group.rotation.y = -x * 0.04; // levemente virados para o centro
        this.scene.add(group);
        this.band.push({ group, baseY: group.position.y, phase: i * 1.7 });
      });
    });
  }

  private buildSoloBits() {
    // palheta na mão (aparece no solo) e o nome da tecla em cada corda
    this.hand = outline(
      new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 3), this.mat(this.opts.theme)),
      1.12,
    );
    this.hand.rotation.set(-Math.PI / 2, 0, 0);
    this.hand.visible = false;
    this.scene.add(this.hand);
    this.lanes.forEach((l, i) => {
      const s = textSprite(this.opts.keyLabels[i] ?? String(i + 1));
      s.scale.set(1.6, 0.8, 1);
      s.position.copy(l.pick).add(new THREE.Vector3(0, 0.3, 2.3));
      s.material.opacity = 0;
      this.scene.add(s);
      this.labels.push(s);
    });
  }

  private buildParticles() {
    this.pPos.fill(-100);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        size: 0.22,
        map: this.glow,
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  // ---------------------------------------------------------------- por frame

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
    this.clock += dt;
    for (const e of events) this.onEvent(e);

    this.drawNotes(time, state);
    this.drawFrets(time);
    this.animateStrings(dt, lanesDown);
    this.animateFx(dt);
    this.animateStage();
    this.animateCamera(dt, lanesDown);

    this.judgeAge += dt;
    this.showNextTip(time);
    this.tipEl.style.opacity = time < this.tipUntil ? '1' : '0';
    this.judgeEl.style.opacity = String(
      this.judgeAge < 0.35 ? 1 : Math.max(0, 1 - (this.judgeAge - 0.35) * 4),
    );
    this.comboEl.textContent = this.combo >= 5 ? String(this.combo) : '';
    this.renderer.render(this.scene, this.camera);
  }

  private at(lane: number, u: number, out = new THREE.Vector3()) {
    const l = this.lanes[lane]!;
    return out.copy(l.pick).lerp(l.far, u);
  }

  /**
   * Ponto da nota no instante `tau` (s): a profundidade vem do tempo; num slide a
   * posição lateral desliza da lane de origem para a de destino ao longo do hold.
   */
  private pathAt(n: CompiledNote, tau: number, time: number, out: THREE.Vector3) {
    const u = (tau - time) / (this.opts.scrollTimeMs / 1000);
    this.at(n.lane, u, out);
    if (n.slideTo !== null && n.end > n.time) {
      const p = Math.min(1, Math.max(0, (tau - n.time) / (n.end - n.time)));
      out.x += (this.lanes[n.slideTo]!.pick.x - out.x) * p;
    }
    return out;
  }

  private drawNotes(time: number, state: Uint8Array) {
    const scroll = this.opts.scrollTimeMs / 1000;
    const notes = this.chart.notes;
    // pula notas que já passaram e foram resolvidas
    while (this.lo < notes.length) {
      const n = notes[this.lo]!;
      const s = state[n.id];
      if ((n.end - time) / scroll > -0.3 || s === NoteState.Pending || s === NoteState.Holding)
        break;
      this.lo++;
    }
    const seen = new Set<number>();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const chords = new Map<number, number[]>(); // instante → x das cabeças ainda por tocar
    this.slideTargets.clear();
    for (let i = this.lo; i < notes.length; i++) {
      const n = notes[i]!;
      const u = (n.time - time) / scroll;
      if (u > 1.05) break;
      const uEnd = (n.end - time) / scroll;
      const s = state[n.id];
      if (uEnd < -0.25 || s === NoteState.Hit || s === NoteState.HoldDone) continue;
      let o = this.live.get(n.id);
      if (!o) {
        o = this.acquire(n);
        this.live.set(n.id, o);
      }
      seen.add(n.id);
      const dim = s === NoteState.Missed || s === NoteState.HoldDropped;
      const holding = s === NoteState.Holding;
      const mat = dim ? this.dimMat : this.laneMats[n.lane]!;
      o.head.material = mat;
      this.pathAt(n, holding ? time : n.time, time, o.head.position);
      o.head.lookAt(this.camera.position);
      o.head.visible = s !== NoteState.HoldDropped;
      if (s === NoteState.Pending) {
        const k = Math.round(n.time * 1000);
        (chords.get(k) ?? chords.set(k, []).get(k)!).push(o.head.position.x);
      }
      if (holding && n.slideTo !== null) this.slideTargets.add(n.slideTo);
      if (u < 0.8 && s === NoteState.Pending) {
        if (n.slideTo !== null) this.tip('slide', time, n);
        if (n.bendTime !== null) this.tip('bend', time, n);
      }

      if (o.hold) {
        const t0 = holding ? time : Math.max(n.time, time - 0.25 * scroll);
        const t1 = Math.min(n.end, time + 1.05 * scroll);
        this.pathAt(n, t0, time, a);
        this.pathAt(n, t1, time, b);
        const len = a.distanceTo(b);
        o.hold.material = mat;
        o.hold.position.copy(a).add(b).multiplyScalar(0.5);
        // slide mais grosso: a "estrada" diagonal precisa ser lida de longe
        const w = NOTE * (n.slideTo !== null ? 0.26 : 0.16);
        o.hold.scale.set(w, len, w);
        if (len > 0.001) o.hold.quaternion.setFromUnitVectors(UP, b.sub(a).normalize());
        o.hold.visible = len > 0.01;
      }
      if (o.mark && n.bendTime !== null) {
        // marca do bend: seta apontando para a corda vizinha que deve ser apertada
        const pending = !this.bentIds.has(n.id) && time < n.bendTime + 0.1 && !dim;
        o.mark.visible = pending && n.bendTime < time + 1.05 * scroll;
        if (o.mark.visible) {
          this.pathAt(n, n.bendTime, time, o.mark.position);
          o.mark.position.y += 0.15;
          const toRight = n.lane + 1 < this.lanes.length;
          o.mark.rotation.set(0, 0, toRight ? -Math.PI / 2 : Math.PI / 2);
        }
      }
    }
    for (const id of [...this.live.keys()]) if (!seen.has(id)) this.release(id);

    // acordes: barra dourada ligando as cabeças que caem juntas
    let bi = 0;
    for (const [k, xs] of chords) {
      if (xs.length < 2) continue;
      let bar = this.chordBars[bi];
      if (!bar) {
        bar = outline(
          new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshBasicMaterial({ color: 0xffd84d }),
          ),
          1.1,
        );
        this.scene.add(bar);
        this.chordBars.push(bar);
      }
      const z = PICK_Z - ((k / 1000 - time) / scroll) * NECK_LEN;
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      bar.position.set((x0 + x1) / 2, -0.02, z);
      bar.scale.set(x1 - x0, 0.06, 0.12);
      bar.visible = true;
      bi++;
    }
    for (; bi < this.chordBars.length; bi++) this.chordBars[bi]!.visible = false;
  }

  /** dica com as teclas desta nota, na primeira vez que o tipo aparece na partida */
  private tip(kind: 'slide' | 'bend', time: number, n: CompiledNote) {
    if (this.tipsShown.has(kind)) return;
    this.tipsShown.add(kind);
    const k = (l: number) => this.opts.keyLabels[l] ?? String(l + 1);
    const neighbor = n.lane + 1 < this.lanes.length ? n.lane + 1 : n.lane - 1;
    this.tipQueue.push(
      kind === 'slide'
        ? `SLIDE ➜ segure ${k(n.lane)} e, antes do fim, aperte ${k(n.slideTo!)} (o anel que pulsa)`
        : `BEND ▲ segurando ${k(n.lane)}, aperte ${k(neighbor)} quando a setinha dourada chegar`,
    );
    this.showNextTip(time);
  }

  /** uma dica por vez: a próxima espera a anterior sumir */
  private showNextTip(time: number) {
    if (time < this.tipUntil || this.tipQueue.length === 0) return;
    this.tipEl.textContent = this.tipQueue.shift()!;
    this.tipUntil = time + 3.5;
  }

  private acquire(n: CompiledNote): NoteObj {
    let o = this.pool.pop();
    if (!o) {
      const head = outline(new THREE.Mesh(this.pickGeo, this.laneMats[0]), 1.12);
      head.scale.setScalar(NOTE);
      o = { head, hold: null, mark: null };
    }
    if (n.isHold && !o.hold) o.hold = new THREE.Mesh(this.holdGeo, this.laneMats[0]);
    if (n.bendTime !== null && !o.mark) {
      o.mark = outline(
        new THREE.Mesh(
          new THREE.ConeGeometry(0.22, 0.45, 3),
          new THREE.MeshBasicMaterial({ color: 0xffd84d }),
        ),
        1.15,
      );
    }
    this.scene.add(o.head);
    if (n.isHold && o.hold) this.scene.add(o.hold);
    if (n.bendTime !== null && o.mark) this.scene.add(o.mark);
    return o;
  }

  private release(id: number) {
    const o = this.live.get(id);
    if (!o) return;
    this.live.delete(id);
    o.head.removeFromParent();
    o.hold?.removeFromParent();
    o.mark?.removeFromParent();
    this.pool.push(o);
  }

  /** trastes = linhas de beat descendo pelo braço (compasso mais claro) */
  private drawFrets(time: number) {
    const scroll = this.opts.scrollTimeMs / 1000;
    const off = this.chart.source.offsetMs / 1000;
    const tm = this.chart.timing;
    const last = this.lanes.length - 1;
    let beat = Math.ceil(tm.secToBeat(Math.max(0, time - off)));
    let i = 0;
    for (; i < 40; i++, beat++) {
      const u = (off + tm.beatToSec(beat) - time) / scroll;
      if (u > 1.05) break;
      let m = this.frets[i];
      if (!m) {
        m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
        this.scene.add(m);
        this.frets.push(m);
      }
      const a = this.at(0, u);
      const c = this.at(last, u);
      m.position
        .copy(a)
        .add(c)
        .multiplyScalar(0.5)
        .add(new THREE.Vector3(0, -0.05, 0));
      m.scale.set(a.distanceTo(c) + NOTE * 1.6, 0.03, 0.06);
      (m.material as THREE.MeshBasicMaterial).color.set(beat % 4 === 0 ? 0x6a5642 : 0x2c241e);
      m.visible = true;
    }
    for (; i < this.frets.length; i++) this.frets[i]!.visible = false;
  }

  private animateStrings(dt: number, lanesDown: (l: number) => boolean) {
    // ansiedade alta: as cordas tremem sozinhas
    const nervous = smooth(0.75, 1, this.anxiety) * 0.03;
    this.strings.forEach((m, i) => {
      if (lanesDown(i)) this.stringAge[i] = Math.min(this.stringAge[i]!, 0.02);
      this.stringAge[i]! += dt;
      const t = this.stringAge[i]!;
      const amp = Math.exp(-t * 14) * 0.08 + nervous;
      // bend: a corda é empurrada para o lado e volta devagar
      this.stringBend[i] = Math.max(0, (this.stringBend[i] ?? 0) - dt * 1.5);
      // vibra de lado: aparece na vista do palco e na de cima
      const sideways = Math.sin(t * 90 + i) * amp + (this.stringBend[i] ?? 0) * 0.3;
      m.position.copy(m.userData.base).add(new THREE.Vector3(sideways, 0, 0));
      (m.material as THREE.MeshBasicMaterial).color.set(t < 0.15 ? 0xffffff : 0x8f879c);
      const r = this.receptors[i]!;
      r.lookAt(this.camera.position);
      // destino de slide: o anel pulsa chamando a tecla
      const callSlide = this.slideTargets.has(i) ? 1.1 + Math.sin(this.clock * 18) * 0.12 : 1;
      r.scale.setScalar(lanesDown(i) ? 1.18 : callSlide);
    });
  }

  private onEvent(e: JudgeEvent) {
    if (e.type !== 'judge') return;
    const j = e.judgement;
    if (e.part === 'bend' && j !== 'miss') {
      this.bentIds.add(e.note.id);
      this.stringBend[e.note.lane] = 1;
      this.judgeEl.textContent = 'BEND!';
      this.judgeEl.style.color = JUDGE_CSS[j];
      this.judgeAge = 0;
      this.spark(this.lanes[e.note.lane]!.pick, new THREE.Color(0xffd84d), 10);
      return;
    }
    if (e.part === 'head' || j === 'miss') {
      this.judgeEl.textContent = j === 'kessoku' ? 'KESSOKU!' : j.toUpperCase();
      this.judgeEl.style.color = JUDGE_CSS[j];
      // cada julgamento cai num ângulo diferente, como adesivo
      this.judgeEl.style.transform = `translateX(-50%) rotate(${(Math.random() - 0.5) * 8}deg)`;
      this.judgeAge = 0;
    }
    if (j === 'miss' || e.part !== 'head') return;
    const pick = this.lanes[e.note.lane]!.pick;
    const flash = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glow,
        color: JUDGE_CSS[j],
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    flash.position.copy(pick);
    this.scene.add(flash);
    this.flashes.push({ s: flash, age: 0 });
    this.stringAge[e.note.lane] = 0;
    this.spark(pick, new THREE.Color(JUDGE_CSS[j]), j === 'kessoku' ? 14 : 8);
  }

  private spark(at: THREE.Vector3, color: THREE.Color, count: number) {
    for (let k = 0; k < count; k++) {
      const i = this.pNext;
      this.pNext = (this.pNext + 1) % PARTICLES;
      this.pPos.set([at.x, at.y + 0.1, at.z], i * 3);
      const ang = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 2.5;
      this.pVel.set([Math.cos(ang) * sp, 3 + Math.random() * 4, Math.sin(ang) * sp], i * 3);
      const c = k % 3 ? color : new THREE.Color(0xffffff);
      this.pCol.set([c.r, c.g, c.b], i * 3);
      this.pLife[i] = 0.35 + Math.random() * 0.25;
    }
  }

  private animateFx(dt: number) {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.age += dt;
      const k = f.age / 0.28;
      if (k >= 1) {
        f.s.removeFromParent();
        f.s.material.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      f.s.scale.setScalar(NOTE * (1 + k * 2.4));
      f.s.material.opacity = 1 - k;
    }
    for (let i = 0; i < PARTICLES; i++) {
      if (this.pLife[i]! <= 0) continue;
      this.pLife[i]! -= dt;
      const p = i * 3;
      if (this.pLife[i]! <= 0) {
        this.pPos[p + 1] = -100;
        continue;
      }
      this.pVel[p + 1]! -= 14 * dt;
      this.pPos[p]! += this.pVel[p]! * dt;
      this.pPos[p + 1]! += this.pVel[p + 1]! * dt;
      this.pPos[p + 2]! += this.pVel[p + 2]! * dt;
    }
    this.points.geometry.attributes.position!.needsUpdate = true;
    this.points.geometry.attributes.color!.needsUpdate = true;
  }

  private animateStage() {
    // plateia pula com o grave; com ansiedade ela se espreme contra o palco e encara
    const loom = smooth(0.4, 1, this.anxiety) * 2.6;
    this.crowdPos.forEach((p, i) => {
      const bob = Math.abs(Math.sin(this.clock * 6 + i)) * (0.15 + this.energy * 0.6);
      this.m4.makeTranslation(p.x, p.y + bob, p.z + loom);
      this.crowd.setMatrixAt(i, this.m4);
      this.m4.makeTranslation(p.x, p.y + 1.25 + bob, p.z + loom);
      this.heads.setMatrixAt(i, this.m4);
      const up = this.fever || i % 3 === 0; // no Fever todo mundo levanta o lightstick
      this.m4.makeTranslation(p.x + 0.4, up ? p.y + 1.7 + bob : -50, p.z + loom);
      this.sticks.setMatrixAt(i, this.m4);
    });
    this.crowd.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    this.sticks.instanceMatrix.needsUpdate = true;

    // recortes da banda balançam no ritmo (e pulam no Fever)
    for (const b of this.band) {
      const beat = this.clock * 6 + b.phase;
      b.group.position.y =
        b.baseY + Math.abs(Math.sin(beat)) * (this.fever ? 0.5 : 0.12 + this.energy * 0.25);
      b.group.rotation.z = Math.sin(beat * 0.5) * 0.04;
    }

    // holofotes: varrem o palco no Fever; somem no solo
    this.cones.forEach((c, i) => {
      c.rotation.z = this.fever ? Math.sin(this.clock * 2 + i * 2) * 0.35 : 0;
      (c.material as THREE.MeshBasicMaterial).opacity =
        (this.fever ? 0.14 : 0.08) * (1 - this.soloBlend);
    });

    // vinheta de ansiedade; no último terço ela pulsa
    const a = this.anxiety;
    const pulse = a > 0.75 ? 0.08 * Math.sin(this.clock * 9) : 0;
    this.vignette.style.opacity = String(Math.min(1, smooth(0.2, 1, a) * 0.95 + pulse));
  }

  private inSolo(t: number) {
    // entra 0,8 s antes, para a câmera terminar de girar no começo do solo
    return this.solos.some((w) => t >= w.start - 0.8 && t < w.end);
  }

  private setPose(k: number) {
    const { normal: a, solo: b } = POSE;
    this.camera.position.copy(a.pos).lerp(b.pos, k);
    this.camera.up.copy(a.up).lerp(b.up, k).normalize();
    this.camera.lookAt(a.at.clone().lerp(b.at, k));
  }

  private animateCamera(dt: number, lanesDown: (l: number) => boolean) {
    this.soloBlend += ((this.inSolo(this.time) ? 1 : 0) - this.soloBlend) * Math.min(1, dt * 2.5);
    const k = this.soloBlend * this.soloBlend * (3 - 2 * this.soloBlend);
    this.setPose(k);
    // tremor só no fim da ansiedade, fraco (enjoo) e nunca no solo
    const shake = smooth(0.75, 1, this.anxiety) * 0.06 * (1 - k);
    this.camera.position.x += (Math.random() - 0.5) * shake;
    this.camera.position.y += (Math.random() - 0.5) * shake;

    // solo: a luz fecha na guitarra
    const target = this.fever || k > 0.5 ? 0.45 : 0.9;
    this.ambient.intensity += (target - this.ambient.intensity) * Math.min(1, dt * 4);
    (this.scene.background as THREE.Color).lerp(
      k > 0.5 ? new THREE.Color(0x05030a) : this.bg,
      Math.min(1, dt * 3),
    );
    this.labels.forEach((s) => (s.material.opacity = k));
    this.soloEl.style.opacity = String(k);

    // palheta vai até a corda tocada e dá um tranco
    this.hand.visible = k > 0.5;
    let x = this.hand.position.x;
    let strike = false;
    this.lanes.forEach((l, i) => {
      if (lanesDown(i)) {
        x = l.pick.x;
        strike = true;
      }
    });
    this.hand.position.set(
      this.hand.position.x + (x - this.hand.position.x) * Math.min(1, dt * 30),
      0.5,
      PICK_Z + (strike ? 0.6 : 0.95),
    );
  }

  /** a Bocchi não usa o cut-in da Kita: o Fever dela é o palco reagindo */
  triggerCutin() {}

  destroy() {
    this.disposed = true; // recortes ainda carregando não entram mais na cena
    this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    for (const o of this.pool) o.head.geometry.dispose();
    this.glow.dispose();
    this.toon.dispose();
    this.renderer.dispose();
    this.canvas.remove();
    this.overlay.remove();
  }
}
