/**
 * PROTÓTIPO (descartável) — quatro jeitos de mostrar a bateria da Nijika, trocados por ?variant=.
 * A: kit 3D visto do banco da baterista; anéis se fecham sobre cada peça
 * B: kit visto de cima (2D); anéis se fecham sobre cada peça
 * C: pista com 4 lanes que terminam nas peças; o bumbo é uma barra que atravessa tudo
 * D: partitura de bateria rolando da direita para a esquerda
 * E: mistura escolhida — pista do C, peças redondas do B, banda do A
 * Lanes: 0 chimbal (D), 1 caixa (F), 2 tom (J), 3 prato (K), 4 bumbo (Espaço).
 */
import * as THREE from 'three';
import type { CompiledNote } from '$core/chart/types';
import type { CompiledChart } from '$core/chart/compile';
import type { JudgeEvent, Judgement } from '$core/judge/judge';
import type { GameRenderer } from '$render/types';
import { JUDGE_COLORS } from '$render/playfield';
import { toonGradient, outline } from '$render/modes/bocchi/toon';
import { KICK } from './drumChart';

export interface DrumOptions {
  scrollTimeMs: number;
  keyLabels: string[];
  band: { id: string; sprite: string }[];
}

const PIECES = [
  { name: 'CHIMBAL', color: 0xffd84d },
  { name: 'CAIXA', color: 0xff8fc4 },
  { name: 'TOM', color: 0x6cd4ff },
  { name: 'PRATO', color: 0x8cf08c },
  { name: 'BUMBO', color: 0xff9a3c },
];
const css = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const LABEL: Record<Judgement, string> = {
  kessoku: 'KESSOKU!',
  perfect: 'PERFECT',
  great: 'GREAT',
  good: 'GOOD',
  miss: 'MISS',
};

/** Base comum: canvas 2D por cima (texto e, em B/C/D, o desenho todo) + estado de acertos. */
abstract class DrumBase implements GameRenderer {
  combo = 0;
  fever = false;
  energy = 0;
  protected readonly cv = document.createElement('canvas');
  protected readonly g: CanvasRenderingContext2D;
  protected w = 1;
  protected h = 1;
  protected t = 0;
  protected lead: number;
  /** segundos desde a última batida em cada peça */
  protected hitAge = [9, 9, 9, 9, 9];
  private judge: { j: Judgement; age: number } = { j: 'miss', age: 9 };
  private first = 0;
  private last = performance.now();
  private ro: ResizeObserver;
  private wasDown = [false, false, false, false, false];

  constructor(
    protected host: HTMLElement,
    protected chart: CompiledChart,
    protected opts: DrumOptions,
  ) {
    this.lead = opts.scrollTimeMs / 1000;
    this.cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(this.cv);
    this.g = this.cv.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  protected resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.host.clientWidth || 1;
    this.h = this.host.clientHeight || 1;
    this.cv.width = this.w * dpr;
    this.cv.height = this.h * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  protected key(lane: number) {
    return lane === KICK ? 'ESPAÇO' : (this.opts.keyLabels[lane] ?? '?');
  }

  /** notas ainda não acertadas entre t-0.25 s e t+lead (misses somem depois de 0.25 s) */
  protected *visible(state: Uint8Array): Generator<CompiledNote> {
    const n = this.chart.notes;
    while (this.first < n.length && n[this.first]!.time < this.t - 0.3) this.first++;
    for (let i = this.first; i < n.length; i++) {
      const note = n[i]!;
      if (note.time > this.t + this.lead) break;
      if (state[note.id] === 1) continue; // acertada
      yield note;
    }
  }

  update(time: number, state: Uint8Array, events: JudgeEvent[], down: (l: number) => boolean) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t = time;
    for (let i = 0; i < 5; i++) {
      this.hitAge[i]! += dt;
      const d = down(i);
      if (d && !this.wasDown[i]) this.hitAge[i] = 0;
      this.wasDown[i] = d;
    }
    this.judge.age += dt;
    for (const e of events)
      if (e.type === 'judge') {
        this.judge = { j: e.judgement, age: 0 };
        if (e.judgement !== 'miss') this.hitAge[e.note.lane] = 0;
      }
    this.g.clearRect(0, 0, this.w, this.h);
    this.draw(state, dt);
    this.drawHud();
  }

  protected abstract draw(state: Uint8Array, dt: number): void;

  private drawHud() {
    const g = this.g;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (this.combo > 1) {
      g.font = '900 54px Orbitron, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.fillText(String(this.combo), this.w / 2, this.h * 0.1);
    }
    const a = 1 - this.judge.age / 0.5;
    if (a > 0) {
      g.font = `900 ${30 + 8 * a}px Orbitron, sans-serif`;
      g.lineWidth = 5;
      g.strokeStyle = `rgba(13,10,18,${a})`;
      g.fillStyle = css(JUDGE_COLORS[this.judge.j], a);
      g.strokeText(LABEL[this.judge.j], this.w / 2, this.h * 0.2);
      g.fillText(LABEL[this.judge.j], this.w / 2, this.h * 0.2);
    }
    if (this.fever) {
      g.fillStyle = 'rgba(242,214,75,0.08)';
      g.fillRect(0, 0, this.w, this.h);
    }
  }

  triggerCutin() {}

  destroy() {
    this.ro.disconnect();
    this.cv.remove();
  }
}

// ------------------------------------------------------------------ B: kit visto de cima

/** posições em unidades de "kit" (×s), raio de cada peça */
const TOP = [
  { x: -3.3, y: -0.4, r: 1.1, cym: true },
  { x: -1.4, y: 1.0, r: 1.25, cym: false },
  { x: 0.9, y: -1.5, r: 1.05, cym: false },
  { x: 3.3, y: -1.0, r: 1.5, cym: true },
  { x: 0, y: 2.9, r: 1.6, cym: false },
];

export class VariantB extends DrumBase {
  static label = 'Kit de cima (anéis)';

  protected override draw(state: Uint8Array) {
    const g = this.g;
    const s = Math.min(this.w / 10, this.h / 10);
    const cx = this.w / 2;
    const cy = this.h * 0.45;
    const P = (i: number) => {
      const p = TOP[i]!;
      return { x: cx + p.x * s, y: cy + p.y * s, r: p.r * s, cym: p.cym };
    };
    // peças (o bumbo primeiro, fica "embaixo")
    for (const i of [4, 0, 1, 2, 3]) {
      const p = P(i);
      const c = PIECES[i]!.color;
      const hit = Math.max(0, 1 - this.hitAge[i]! / 0.15);
      const r = p.r * (1 - 0.06 * hit);
      g.beginPath();
      if (i === KICK) g.roundRect(p.x - r * 1.3, p.y - r * 0.6, r * 2.6, r * 1.2, r * 0.3);
      else g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = p.cym ? `rgba(120,96,30,${0.75 + 0.25 * hit})` : `rgba(32,26,38,0.92)`;
      g.fill();
      g.lineWidth = 4 + 4 * hit;
      g.strokeStyle = css(c, 0.6 + 0.4 * hit);
      g.stroke();
      if (p.cym)
        for (let k = 1; k < 4; k++) {
          g.beginPath();
          g.arc(p.x, p.y, (r * k) / 4, 0, Math.PI * 2);
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(255,230,140,0.35)';
          g.stroke();
        }
      if (hit > 0) {
        g.beginPath();
        g.arc(p.x, p.y, r * (1 + 0.5 * (1 - hit)), 0, Math.PI * 2);
        g.fillStyle = css(c, 0.25 * hit);
        g.fill();
      }
      g.fillStyle = '#fff';
      g.font = `900 ${Math.round(r * 0.42)}px Orbitron, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(this.key(i), p.x, p.y);
      g.font = `600 ${Math.round(r * 0.2)}px Orbitron, sans-serif`;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(PIECES[i]!.name, p.x, p.y + r * 0.45);
    }
    // anéis que se fecham sobre as peças
    for (const n of this.visible(state)) {
      const p = P(n.lane);
      const u = (n.time - this.t) / this.lead; // 1 = acabou de aparecer, 0 = agora
      const missed = state[n.id] === 2;
      const k = 1 + 1.8 * Math.max(0, u);
      g.beginPath();
      if (n.lane === KICK)
        g.roundRect(
          p.x - p.r * 1.3 * k,
          p.y - p.r * 0.6 * k,
          p.r * 2.6 * k,
          p.r * 1.2 * k,
          p.r * 0.3 * k,
        );
      else g.arc(p.x, p.y, p.r * k, 0, Math.PI * 2);
      g.lineWidth = 6;
      g.strokeStyle = missed
        ? 'rgba(255,77,106,0.4)'
        : css(PIECES[n.lane]!.color, Math.min(1, (1 - u) * 2.5));
      g.stroke();
    }
  }
}

// ------------------------------------------------------------------ C: lanes que terminam nas peças

export class VariantC extends DrumBase {
  static label = 'Pista + barra de bumbo';

  protected override draw(state: Uint8Array) {
    const g = this.g;
    const lw = Math.min(this.w * 0.11, 110);
    const x0 = this.w / 2 - lw * 2;
    const hitY = this.h * 0.7;
    const top = this.h * 0.06;
    const yOf = (time: number) => hitY - ((time - this.t) / this.lead) * (hitY - top);
    const lx = (l: number) => x0 + lw * (l + 0.5);

    g.fillStyle = 'rgba(13,10,18,0.72)';
    g.fillRect(x0, 0, lw * 4, this.h);
    for (let l = 0; l < 4; l++) {
      const hit = Math.max(0, 1 - this.hitAge[l]! / 0.12);
      if (hit > 0) {
        const gr = g.createLinearGradient(0, hitY, 0, hitY - 220);
        gr.addColorStop(0, css(PIECES[l]!.color, 0.35 * hit));
        gr.addColorStop(1, css(PIECES[l]!.color, 0));
        g.fillStyle = gr;
        g.fillRect(x0 + lw * l, hitY - 220, lw, 220);
      }
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x0 + lw * l, 0, 1, this.h);
    }
    // bumbo: um tambor grande atrás da linha
    const kh = Math.max(0, 1 - this.hitAge[KICK]! / 0.15);
    g.beginPath();
    g.ellipse(
      this.w / 2,
      hitY + lw * 0.95,
      lw * 2.3 * (1 + 0.03 * kh),
      lw * 0.75,
      0,
      0,
      Math.PI * 2,
    );
    g.fillStyle = 'rgba(40,24,18,0.95)';
    g.fill();
    g.lineWidth = 5 + 5 * kh;
    g.strokeStyle = css(PIECES[KICK]!.color, 0.6 + 0.4 * kh);
    g.stroke();
    g.fillStyle = '#fff';
    g.font = '700 14px Orbitron, sans-serif';
    g.textAlign = 'center';
    g.fillText('BUMBO · ESPAÇO', this.w / 2, hitY + lw * 1.3);
    // linha de batida
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillRect(x0, hitY - 2, lw * 4, 4);
    // peças desenhadas no fim de cada lane
    for (let l = 0; l < 4; l++) this.piece(l, lx(l), hitY, lw);

    // notas: bumbo por baixo, barra atravessando as 4 lanes
    for (const n of this.visible(state)) {
      const y = yOf(n.time);
      const missed = state[n.id] === 2;
      const c = missed ? 'rgba(255,77,106,0.4)' : css(PIECES[n.lane]!.color);
      g.fillStyle = c;
      if (n.lane === KICK) {
        g.beginPath();
        g.roundRect(x0 + 4, y - 5, lw * 4 - 8, 10, 5);
        g.fill();
      } else {
        g.beginPath();
        g.roundRect(lx(n.lane) - lw * 0.4, y - 11, lw * 0.8, 22, 8);
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#0d0a12';
        g.stroke();
      }
    }
  }

  /** silhuetas simples de cada peça */
  private piece(l: number, x: number, y: number, lw: number) {
    const g = this.g;
    const c = PIECES[l]!.color;
    const hit = Math.max(0, 1 - this.hitAge[l]! / 0.15);
    const dy = 4 * hit;
    g.lineWidth = 3;
    g.strokeStyle = css(c);
    g.fillStyle = l === 0 || l === 3 ? 'rgba(190,150,50,0.9)' : 'rgba(32,26,38,0.95)';
    g.beginPath();
    if (l === 0 || l === 3) {
      // prato / chimbal: elipse fina, o prato balança
      const rot =
        l === 3 ? Math.sin(this.hitAge[l]! * 30) * 0.25 * Math.exp(-this.hitAge[l]! * 4) : 0;
      g.ellipse(x, y + 16 + dy, lw * (l === 3 ? 0.5 : 0.42), 7, rot, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (l === 0) {
        g.beginPath();
        g.ellipse(x, y + 24, lw * 0.42, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    } else {
      const ph = l === 2 ? 30 : 20;
      g.rect(x - lw * 0.4, y + 14 + dy, lw * 0.8, ph);
      g.fill();
      g.stroke();
      g.beginPath();
      g.ellipse(x, y + 14 + dy, lw * 0.4, 7, 0, 0, Math.PI * 2);
      g.fillStyle = '#e8e2d2';
      g.fill();
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.font = '900 16px Orbitron, sans-serif';
    g.textAlign = 'center';
    g.fillText(this.key(l), x, y + 64);
  }
}

// ------------------------------------------------------------------ D: partitura

/** linha da pauta (0 = linha de cima, 4 = de baixo; meios = espaços); x = cabeça em "x" */
const STAFF = [
  { pos: -1, x: true }, // chimbal: acima da pauta
  { pos: 1.5, x: false }, // caixa: 3º espaço
  { pos: 0.5, x: false }, // tom: espaço de cima
  { pos: -1.5, x: true }, // prato: com linha suplementar
  { pos: 3.5, x: false }, // bumbo: espaço de baixo
];

export class VariantD extends DrumBase {
  static label = 'Partitura';

  protected override draw(state: Uint8Array) {
    const g = this.g;
    const gap = Math.min(this.h * 0.07, 46);
    const y0 = this.h * 0.5 - gap * 2;
    const hitX = this.w * 0.2;
    const right = this.w - 30;
    const xOf = (time: number) => hitX + ((time - this.t) / this.lead) * (right - hitX);
    const yOf = (pos: number) => y0 + pos * gap;

    // papel
    g.fillStyle = 'rgba(246,240,226,0.94)';
    g.fillRect(0, y0 - gap * 3.2, this.w, gap * 9);
    g.strokeStyle = '#2b2430';
    g.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.moveTo(20, yOf(i));
      g.lineTo(this.w - 20, yOf(i));
      g.stroke();
    }
    // barras de compasso (a cada 4 beats)
    const tm = this.chart.timing;
    const off = this.chart.source.offsetMs / 1000;
    const b0 = Math.floor(tm.secToBeat(Math.max(0, this.t - off - 1)) / 4) * 4;
    for (let b = b0; ; b += 4) {
      const x = xOf(off + tm.beatToSec(b));
      if (x > right) break;
      if (x < 20) continue;
      g.beginPath();
      g.moveTo(x, yOf(0));
      g.lineTo(x, yOf(4));
      g.stroke();
    }
    // nomes/teclas à esquerda
    g.font = '700 12px Orbitron, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    STAFF.forEach((s, l) => {
      g.fillStyle = css(PIECES[l]!.color);
      g.fillRect(24, yOf(s.pos) - 8, 6, 16);
      g.fillStyle = '#2b2430';
      g.fillText(`${this.key(l)} ${PIECES[l]!.name.toLowerCase()}`, 34, yOf(s.pos));
    });
    // linha de batida: baqueta da Nijika
    g.fillStyle = 'rgba(242,214,75,0.35)';
    g.fillRect(hitX - 14, yOf(-2.5), 28, gap * 7);
    g.fillStyle = '#c99a2e';
    g.fillRect(hitX - 3, yOf(-2.5), 6, gap * 7);
    // notas
    const r = gap * 0.42;
    for (const n of this.visible(state)) {
      const s = STAFF[n.lane]!;
      const x = xOf(n.time);
      const y = yOf(s.pos);
      const missed = state[n.id] === 2;
      const ink = missed ? 'rgba(255,77,106,0.6)' : '#1a1620';
      g.strokeStyle = ink;
      g.fillStyle = ink;
      g.lineWidth = 3;
      if (s.pos < 0) {
        // linha suplementar
        g.beginPath();
        g.moveTo(x - r * 1.6, yOf(-1));
        g.lineTo(x + r * 1.6, yOf(-1));
        g.stroke();
      }
      if (s.x) {
        g.beginPath();
        g.moveTo(x - r, y - r);
        g.lineTo(x + r, y + r);
        g.moveTo(x + r, y - r);
        g.lineTo(x - r, y + r);
        g.stroke();
      } else {
        g.beginPath();
        g.ellipse(x, y, r * 1.2, r * 0.85, -0.35, 0, Math.PI * 2);
        g.fill();
      }
      // haste para cima, colorida pela peça
      g.strokeStyle = css(PIECES[n.lane]!.color);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + r * 1.1, y);
      g.lineTo(x + r * 1.1, yOf(-2.3));
      g.stroke();
    }
    // flash na baqueta ao bater
    for (let l = 0; l < 5; l++) {
      const hit = Math.max(0, 1 - this.hitAge[l]! / 0.15);
      if (hit <= 0) continue;
      g.beginPath();
      g.arc(hitX, yOf(STAFF[l]!.pos), r * (1.3 + hit), 0, Math.PI * 2);
      g.fillStyle = css(PIECES[l]!.color, 0.5 * hit);
      g.fill();
    }
  }
}

// ------------------------------------------------------------------ A: kit 3D do banco da baterista

export class VariantA extends DrumBase {
  static label = 'Kit 3D (banco da baterista)';
  private gl = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  private pieces: {
    group: THREE.Group;
    mat: THREE.MeshToonMaterial;
    rings: THREE.Mesh[];
    cym: boolean;
    r: number;
  }[] = [];
  private ringGeo = new THREE.TorusGeometry(1, 0.05, 8, 48);

  constructor(host: HTMLElement, chart: CompiledChart, opts: DrumOptions) {
    super(host, chart, opts);
    this.gl.style.cssText = this.cv.style.cssText;
    host.insertBefore(this.gl, this.cv);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.gl, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.scene.background = new THREE.Color(0x120d18);
    this.scene.fog = new THREE.Fog(0x120d18, 12, 30);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 10, 5);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.9), key);
    const toon = toonGradient();
    const mat = (c: number) => new THREE.MeshToonMaterial({ color: c, gradientMap: toon });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), mat(0x2a2030));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    // [posição, raio, prato?, inclinação]
    const layout: [THREE.Vector3, number, boolean, number][] = [
      [new THREE.Vector3(-2.7, 1.5, -0.2), 0.85, true, 0.15],
      [new THREE.Vector3(-1.1, 1.0, 0.6), 0.75, false, 0.2],
      [new THREE.Vector3(0.7, 1.55, -0.8), 0.65, false, 0.45],
      [new THREE.Vector3(2.7, 2.4, -1.2), 1.15, true, 0.35],
      [new THREE.Vector3(0, 1.15, -2.2), 1.25, false, Math.PI / 2],
    ];
    layout.forEach(([pos, r, cym, tilt], i) => {
      const group = new THREE.Group();
      group.position.copy(pos);
      group.rotation.x = tilt; // inclina a pele para a câmera
      const m = mat(cym ? 0xc9a23a : 0x2b2433);
      m.emissive = new THREE.Color(PIECES[i]!.color);
      m.emissiveIntensity = 0;
      const body = new THREE.Mesh(
        cym
          ? new THREE.CylinderGeometry(r, r * 0.95, 0.06, 40)
          : new THREE.CylinderGeometry(r, r, i === KICK ? 1.0 : 0.5, 40),
        m,
      );
      group.add(outline(body, 1.04));
      if (!cym) {
        const head = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 40), mat(0xe8e2d2));
        head.rotation.x = -Math.PI / 2;
        head.position.y = i === KICK ? 0.51 : 0.26;
        group.add(head);
      }
      // aro colorido = a cor da peça (o anel da nota se fecha nele)
      const rim = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({ color: PIECES[i]!.color }),
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = cym ? 0.05 : i === KICK ? 0.52 : 0.27;
      rim.scale.setScalar(r);
      group.add(rim);
      this.scene.add(group);
      this.pieces.push({ group, mat: m, rings: [], cym, r });
    });

    // banda em recortes, de costas para a baterista, olhando a plateia
    const loader = new THREE.TextureLoader();
    opts.band.forEach((b, k) => {
      loader.load(b.sprite, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        const h = 4.2;
        const w = (h * tex.image.width) / tex.image.height;
        const p = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1 }),
        );
        p.position.set((k - 1) * 4.2, h / 2, -10);
        this.scene.add(p);
      });
    });

    this.camera.position.set(0, 6.2, 6.8);
    this.camera.lookAt(0, 1.2, -1.8);
    this.resize();
  }

  protected override resize() {
    super.resize();
    if (!this.renderer) return; // chamado pela base antes do WebGL existir
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
  }

  protected override draw(state: Uint8Array) {
    const used = [0, 0, 0, 0, 0];
    for (const n of this.visible(state)) {
      const p = this.pieces[n.lane]!;
      let ring = p.rings[used[n.lane]!];
      if (!ring) {
        ring = new THREE.Mesh(
          this.ringGeo,
          new THREE.MeshBasicMaterial({ color: PIECES[n.lane]!.color, transparent: true }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = p.cym ? 0.06 : n.lane === KICK ? 0.53 : 0.28;
        p.group.add(ring);
        p.rings.push(ring);
      }
      used[n.lane]!++;
      const u = Math.max(0, (n.time - this.t) / this.lead);
      ring.visible = true;
      ring.scale.setScalar(p.r * (1 + 1.3 * u));
      const m = ring.material as THREE.MeshBasicMaterial;
      m.color.set(state[n.id] === 2 ? 0xff4d6a : PIECES[n.lane]!.color);
      m.opacity = Math.min(1, (1 - u) * 2.5);
    }
    this.pieces.forEach((p, i) => {
      for (let k = used[i]!; k < p.rings.length; k++) p.rings[k]!.visible = false;
      const age = this.hitAge[i]!;
      const hit = Math.max(0, 1 - age / 0.15);
      p.mat.emissiveIntensity = 0.8 * hit;
      // pratos balançam; tambores afundam um pouco
      if (p.cym) p.group.rotation.z = Math.sin(age * 28) * 0.18 * Math.exp(-age * 5);
      else p.group.scale.setScalar(1 - 0.05 * hit);
    });
    this.renderer.render(this.scene, this.camera);
  }

  override destroy() {
    super.destroy();
    this.renderer.dispose();
    this.gl.remove();
  }
}

// ------------------------------------------------------------------ E: mistura (C + peças do B + banda do A)

export class VariantE extends DrumBase {
  static label = 'Mistura: pista + kit + banda';
  private band: { img: HTMLImageElement; left: boolean; slot: number }[] = [];
  private kickPulse = 9;

  constructor(host: HTMLElement, chart: CompiledChart, opts: DrumOptions) {
    super(host, chart, opts);
    // Bocchi e Kita à esquerda, Ryo à direita (como no palco)
    let l = 0;
    for (const b of opts.band) {
      const img = new Image();
      img.src = b.sprite;
      const left = b.id !== 'ryo';
      this.band.push({ img, left, slot: left ? l++ : 0 });
    }
  }

  protected override draw(state: Uint8Array, dt: number) {
    const g = this.g;
    const lw = Math.min(this.w * 0.12, 115);
    const x0 = this.w / 2 - lw * 2;
    const hitY = this.h * 0.62;
    const yOf = (time: number) => hitY - ((time - this.t) / this.lead) * hitY;
    const lx = (l: number) => x0 + lw * (l + 0.5);
    const pr = lw * 0.42;

    this.kickPulse = this.hitAge[KICK]! < this.kickPulse ? 0 : this.kickPulse + dt;
    const kick = Math.max(0, 1 - this.hitAge[KICK]! / 0.18);

    // banda (do A): balança no bumbo
    for (const b of this.band) {
      if (!b.img.complete || !b.img.naturalWidth) continue;
      const h = this.h * 0.62;
      const w = (h * b.img.naturalWidth) / b.img.naturalHeight;
      const x = b.left ? x0 - w * (0.95 + b.slot * 0.55) : x0 + lw * 4 + w * 0.05;
      const sq = 1 - 0.04 * kick;
      g.globalAlpha = 0.9;
      g.drawImage(b.img, x, this.h * 0.96 - h * sq, w, h * sq);
      g.globalAlpha = 1;
    }

    // pista (do C)
    g.fillStyle = 'rgba(13,10,18,0.78)';
    g.fillRect(x0, 0, lw * 4, this.h);
    for (let l = 0; l < 4; l++) {
      const hit = Math.max(0, 1 - this.hitAge[l]! / 0.12);
      if (hit > 0) {
        const gr = g.createLinearGradient(0, hitY, 0, hitY - 240);
        gr.addColorStop(0, css(PIECES[l]!.color, 0.35 * hit));
        gr.addColorStop(1, css(PIECES[l]!.color, 0));
        g.fillStyle = gr;
        g.fillRect(x0 + lw * l, hitY - 240, lw, 240);
      }
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x0 + lw * l, 0, 1, this.h);
    }

    // bumbo: tambor grande de frente embaixo das peças (pele com o nome da banda)
    const kx = this.w / 2;
    const ky = hitY + lw * 1.15;
    const kr = lw * 0.9 * (1 + 0.04 * kick);
    g.beginPath();
    g.arc(kx, ky, kr, 0, Math.PI * 2);
    g.fillStyle = '#efe6d2';
    g.fill();
    g.lineWidth = 8 + 6 * kick;
    g.strokeStyle = css(PIECES[KICK]!.color, 0.7 + 0.3 * kick);
    g.stroke();
    g.fillStyle = '#2b2430';
    g.font = `400 ${Math.round(kr * 0.28)}px "Permanent Marker", cursive`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('kessoku', kx, ky - kr * 0.12);
    g.font = `700 ${Math.round(kr * 0.14)}px Orbitron, sans-serif`;
    g.fillText('ESPAÇO', kx, ky + kr * 0.3);

    // peças redondas (do B) no fim de cada lane
    for (let l = 0; l < 4; l++) {
      const x = lx(l);
      const cym = l === 0 || l === 3;
      const hit = Math.max(0, 1 - this.hitAge[l]! / 0.15);
      const r = pr * (1 - 0.08 * hit);
      g.beginPath();
      g.arc(x, hitY, r, 0, Math.PI * 2);
      g.fillStyle = cym ? `rgba(150,118,36,${0.85 + 0.15 * hit})` : '#e8e2d2';
      g.fill();
      g.lineWidth = 5 + 3 * hit;
      g.strokeStyle = css(PIECES[l]!.color);
      g.stroke();
      if (cym)
        for (let k = 1; k < 3; k++) {
          g.beginPath();
          g.arc(x, hitY, (r * k) / 3, 0, Math.PI * 2);
          g.lineWidth = 1;
          g.strokeStyle = 'rgba(255,230,140,0.5)';
          g.stroke();
        }
      if (hit > 0) {
        g.beginPath();
        g.arc(x, hitY, r * (1 + 0.6 * (1 - hit)), 0, Math.PI * 2);
        g.fillStyle = css(PIECES[l]!.color, 0.3 * hit);
        g.fill();
      }
      g.fillStyle = cym ? '#fff' : '#2b2430';
      g.font = `900 ${Math.round(r * 0.6)}px Orbitron, sans-serif`;
      g.fillText(this.key(l), x, hitY + 1);
    }

    // notas: bumbo = barra atravessando (C); outras = bolinhas que, no fim, viram anel se fechando na peça (B)
    for (const n of this.visible(state)) {
      const y = yOf(n.time);
      const missed = state[n.id] === 2;
      const col = missed ? 'rgba(255,77,106,0.45)' : css(PIECES[n.lane]!.color);
      if (n.lane === KICK) {
        g.fillStyle = col;
        g.beginPath();
        g.roundRect(x0 + 4, y - 6, lw * 4 - 8, 12, 6);
        g.fill();
        continue;
      }
      const x = lx(n.lane);
      g.beginPath();
      g.arc(x, y, pr * 0.62, 0, Math.PI * 2);
      g.fillStyle = col;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#0d0a12';
      g.stroke();
      const u = (n.time - this.t) / 0.35; // último 0,35 s: anel de aviso
      if (u > 0 && u < 1 && !missed) {
        g.beginPath();
        g.arc(x, hitY, pr * (1 + 1.2 * u), 0, Math.PI * 2);
        g.lineWidth = 4;
        g.strokeStyle = css(PIECES[n.lane]!.color, 1 - u);
        g.stroke();
      }
    }
  }
}

export const VARIANTS = { E: VariantE, A: VariantA, B: VariantB, C: VariantC, D: VariantD };
