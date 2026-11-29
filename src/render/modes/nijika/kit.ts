/**
 * Modo da Nijika: bateria vista de frente, limpa (validado no protótipo `prototype/nijika-drums`, variante H).
 * - 4 peças em arco (chimbal, caixa, tom, prato) + bumbo como uma linha por baixo (Espaço).
 * - Notas caem sem pista até a peça; um anel fino se fecha no último 0,3 s.
 * - Duas baquetas descem na peça a cada batida; pele afunda, prato balança, bumbo dá um tranco.
 * - Virada: o trecho de solo do chart (ou o mais denso) acende o palco.
 */
import { soloWindows, type TimeWindow } from '$core/chart/sections';
import type { CompiledChart } from '$core/chart/compile';
import type { JudgeEvent, Judgement } from '$core/judge/judge';
import { JUDGE_COLORS } from '$render/playfield';
import type { GameRenderer } from '$render/types';

export interface NijikaKitOptions {
  scrollTimeMs: number;
  /** cor de tema (amarelo da Nijika) */
  theme: number;
  /** rótulo de cada lane (D F J K ESPAÇO) */
  keyLabels: string[];
  /** tecla do Fever (mostrada na dica) */
  feverKey: string;
}

export const KICK = 4;
/** cores suaves por peça: chimbal, caixa, tom, prato, bumbo */
const COLORS = [0xffd866, 0xff9ec7, 0x7fd3ff, 0x9be59b, 0xffa95e];
const CYMBAL = [true, false, false, true];
const LABEL: Record<Judgement, string> = {
  kessoku: 'KESSOKU!',
  perfect: 'PERFECT',
  great: 'GREAT',
  good: 'GOOD',
  miss: 'MISS',
};
const TIP_KEY = 'kessoku-beat:tip:nijika';

const rgba = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

export class NijikaKit implements GameRenderer {
  combo = 0;
  fever = false;
  energy = 0;

  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly ro: ResizeObserver;
  private readonly lead: number;
  private readonly solos: TimeWindow[];
  private w = 1;
  private h = 1;
  private t = 0;
  private last = performance.now();
  /** primeira nota ainda visível (as notas vêm ordenadas por tempo) */
  private first = 0;
  /** segundos desde a última batida em cada peça */
  private readonly hitAge = [9, 9, 9, 9, 9];
  private readonly wasDown = [false, false, false, false, false];
  /** julgamento da última batida de cada peça (cor da onda) */
  private readonly hitColor = [0xffffff, 0xffffff, 0xffffff, 0xffffff, 0xffffff];
  /** baquetas: esquerda (chimbal/caixa) e direita (tom/prato) */
  private readonly sticks = [
    { lane: 1, age: 9 },
    { lane: 2, age: 9 },
  ];
  private judge: { j: Judgement; age: number } = { j: 'miss', age: 9 };
  private cutinAge = 9;
  private soloAge = 9;
  private inSolo = false;
  private tipAge = 0;
  private readonly showTip: boolean;

  constructor(
    host: HTMLElement,
    private readonly chart: CompiledChart,
    private readonly opts: NijikaKitOptions,
  ) {
    this.lead = opts.scrollTimeMs / 1000;
    this.solos = soloWindows(chart);
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize(host));
    this.ro.observe(host);
    this.resize(host);
    let seen = false;
    try {
      seen = localStorage.getItem(TIP_KEY) === '1';
      localStorage.setItem(TIP_KEY, '1');
    } catch {
      // sem storage: mostra a dica toda vez
    }
    this.showTip = !seen;
  }

  private resize(host: HTMLElement) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = host.clientWidth || 1;
    this.h = host.clientHeight || 1;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  update(time: number, state: Uint8Array, events: JudgeEvent[], down: (l: number) => boolean) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t = time;

    for (let l = 0; l < 5; l++) {
      this.hitAge[l]! += dt;
      const d = down(l);
      if (d && !this.wasDown[l]) this.strike(l, 0xffffff);
      this.wasDown[l] = d;
    }
    for (const s of this.sticks) s.age += dt;
    this.judge.age += dt;
    this.cutinAge += dt;
    this.tipAge += dt;
    for (const e of events) {
      if (e.type !== 'judge') continue;
      this.judge = { j: e.judgement, age: 0 };
      // acerto também anima a peça (no autoplay não há tecla apertada)
      if (e.judgement !== 'miss') this.strike(e.note.lane, JUDGE_COLORS[e.judgement]);
    }
    const solo = this.solos.some((s) => time >= s.start && time < s.end);
    if (solo !== this.inSolo) {
      this.inSolo = solo;
      this.soloAge = 0;
    } else this.soloAge += dt;

    this.draw(state);
  }

  /** batida numa peça: reinicia a animação e manda a baqueta daquele lado */
  private strike(lane: number, color: number) {
    this.hitAge[lane] = 0;
    this.hitColor[lane] = color;
    if (lane === KICK) return;
    const s = this.sticks[lane < 2 ? 0 : 1]!;
    s.lane = lane;
    s.age = 0;
  }

  triggerCutin() {
    this.cutinAge = 0;
  }

  // ------------------------------------------------------------------ desenho

  private draw(state: Uint8Array) {
    const { g, w, h } = this;
    const kick = Math.max(0, 1 - this.hitAge[KICK]! / 0.12);
    const solo = this.inSolo
      ? Math.min(1, this.soloAge / 0.4)
      : Math.max(0, 1 - this.soloAge / 0.6);

    // fundo liso com um brilho quente embaixo (pulsa com os graves e com o bumbo)
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#120f1a');
    bg.addColorStop(1, '#1e1824');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const glowA = 0.08 + 0.1 * this.energy + 0.08 * kick + 0.1 * solo + (this.fever ? 0.12 : 0);
    const glow = g.createRadialGradient(w / 2, h * 0.85, 0, w / 2, h * 0.85, h * 0.7);
    glow.addColorStop(0, rgba(this.opts.theme, glowA));
    glow.addColorStop(1, rgba(this.opts.theme, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    // geometria do kit (o bumbo dá um tranco de alguns pixels)
    const gap = Math.min(w * 0.12, 130);
    const r = gap * 0.36;
    const base = h * 0.74 + 4 * kick;
    const pads = [0, 1, 2, 3].map((l) => ({
      x: w / 2 + (l - 1.5) * gap,
      y: base - (Math.abs(l - 1.5) - 0.5) * r * 0.9, // pratos (pontas) mais altos
    }));
    const kickY = base + r * 1.9;
    const kx0 = pads[0]!.x - r * 1.3;
    const kx1 = pads[3]!.x + r * 1.3;
    const top = h * 0.04;
    const fall = (time: number, y: number) => y - ((time - this.t) / this.lead) * (y - top);

    // guias: um fio por peça (acende na virada)
    g.lineWidth = 1;
    for (let l = 0; l < 4; l++) {
      g.strokeStyle = rgba(COLORS[l]!, 0.1 + 0.2 * solo);
      g.beginPath();
      g.moveTo(pads[l]!.x, top);
      g.lineTo(pads[l]!.x, pads[l]!.y - r);
      g.stroke();
    }

    // bumbo
    g.lineCap = 'round';
    g.lineWidth = 4 + 6 * kick;
    g.strokeStyle = rgba(COLORS[KICK]!, 0.45 + 0.55 * kick);
    g.beginPath();
    g.moveTo(kx0, kickY);
    g.lineTo(kx1, kickY);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.font = '600 11px Orbitron, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText(this.opts.keyLabels[KICK] ?? '', w / 2, kickY + 10);

    for (let l = 0; l < 4; l++) this.drawPad(l, pads[l]!.x, pads[l]!.y, r);

    // notas
    const notes = this.chart.notes;
    while (this.first < notes.length && notes[this.first]!.time < this.t - 0.4) this.first++;
    for (let i = this.first; i < notes.length; i++) {
      const n = notes[i]!;
      if (n.time > this.t + this.lead) break;
      const st = state[n.id];
      if (st === 1) continue; // acertada
      const missed = st === 2;
      const c = COLORS[n.lane]!;
      // nota perdida continua caindo e some
      const fade = missed ? Math.max(0, 1 - (this.t - n.time) / 0.3) * 0.6 : 1;
      if (n.lane === KICK) {
        g.lineWidth = 5;
        g.strokeStyle = missed ? `rgba(255,77,106,${fade})` : rgba(c, 0.95);
        const y = fall(n.time, kickY);
        g.beginPath();
        g.moveTo(kx0, y);
        g.lineTo(kx1, y);
        g.stroke();
        continue;
      }
      const p = pads[n.lane]!;
      g.beginPath();
      g.arc(p.x, fall(n.time, p.y), r * 0.42, 0, Math.PI * 2);
      g.fillStyle = missed ? `rgba(255,77,106,${fade})` : rgba(c);
      g.fill();
      const u = (n.time - this.t) / 0.3;
      if (!missed && u > 0 && u < 1) {
        g.beginPath();
        g.arc(p.x, p.y, r * (1 + 0.8 * u), 0, Math.PI * 2);
        g.lineWidth = 2;
        g.strokeStyle = rgba(c, 1 - u);
        g.stroke();
      }
    }

    this.drawSticks(pads, r);
    this.drawText(solo);
  }

  private drawPad(l: number, x: number, y: number, r: number) {
    const { g } = this;
    const age = this.hitAge[l]!;
    const hit = Math.max(0, 1 - age / 0.15);
    const c = COLORS[l]!;
    // onda na cor do julgamento
    const k = Math.min(1, age / 0.3);
    if (k < 1) {
      g.beginPath();
      g.arc(x, y, r * (1 + 0.7 * k), 0, Math.PI * 2);
      g.lineWidth = 3;
      g.strokeStyle = rgba(this.hitColor[l]!, 0.8 * (1 - k));
      g.stroke();
    }
    g.save();
    g.translate(x, y);
    if (CYMBAL[l]) {
      // prato balança: achata e inclina, amortecendo
      const wob = Math.sin(age * 30) * Math.exp(-age * 6);
      g.rotate(0.12 * wob);
      g.scale(1, 1 - 0.18 * Math.abs(wob));
    } else g.scale(1 - 0.06 * hit, 1 - 0.1 * hit); // pele afunda
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = rgba(c, 0.1 + 0.3 * hit);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = rgba(c, 0.9);
    g.stroke();
    if (CYMBAL[l]) {
      g.beginPath();
      g.arc(0, 0, r * 0.55, 0, Math.PI * 2);
      g.lineWidth = 1;
      g.strokeStyle = rgba(c, 0.35);
      g.stroke();
    }
    g.fillStyle = rgba(c, 0.95);
    g.font = `700 ${Math.round(r * 0.55)}px Orbitron, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(this.opts.keyLabels[l] ?? '', 0, 1);
    g.restore();
  }

  /** baquetas saindo dos cantos de baixo; a ponta desce na peça e volta */
  private drawSticks(pads: { x: number; y: number }[], r: number) {
    const { g, w, h } = this;
    this.sticks.forEach((s, side) => {
      const pivot = { x: w / 2 + (side ? 1 : -1) * r * 6.5, y: h + r * 2 };
      const p = pads[s.lane]!;
      const rest = { x: p.x + (side ? 1 : -1) * r * 0.4, y: p.y - r * 2.2 };
      // golpe: ~40 ms descendo até a pele, ~160 ms voltando
      const a = s.age;
      const k = a < 0.04 ? 1 - a / 0.04 : Math.max(0, 1 - (a - 0.04) / 0.16);
      const tip = {
        x: rest.x + (p.x - rest.x) * k,
        y: rest.y + (p.y - r * 0.2 - rest.y) * k,
      };
      g.lineCap = 'round';
      g.lineWidth = 7;
      g.strokeStyle = 'rgba(226,192,141,0.92)';
      // só o pedaço da baqueta perto da ponta (a mão fica fora da tela, sem cruzar o kit)
      const dx = pivot.x - tip.x;
      const dy = pivot.y - tip.y;
      const len = Math.hypot(dx, dy) || 1;
      g.beginPath();
      g.moveTo(tip.x + (dx / len) * r * 4, tip.y + (dy / len) * r * 4);
      g.lineTo(tip.x, tip.y);
      g.stroke();
      g.beginPath();
      g.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
      g.fillStyle = '#f3dcb2';
      g.fill();
    });
  }

  private drawText(solo: number) {
    const { g, w, h } = this;
    const stroke = (text: string, x: number, y: number, color: string) => {
      g.lineWidth = 5;
      g.strokeStyle = '#0d0a12';
      g.strokeText(text, x, y);
      g.fillStyle = color;
      g.fillText(text, x, y);
    };
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (this.combo > 1) {
      g.font = '900 56px Orbitron, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillText(String(this.combo), w / 2, h * 0.11);
    }
    const ja = 1 - this.judge.age / 0.5;
    if (ja > 0) {
      g.font = `900 ${Math.round(30 + 8 * ja)}px Orbitron, sans-serif`;
      g.globalAlpha = ja;
      stroke(LABEL[this.judge.j], w / 2, h * 0.21, rgba(JUDGE_COLORS[this.judge.j]));
      g.globalAlpha = 1;
    }
    if (solo > 0) {
      g.save();
      g.globalAlpha = solo;
      g.translate(w * 0.12, h * 0.16);
      g.rotate(-0.14);
      g.font = '400 60px "Permanent Marker", cursive';
      stroke('VIRADA!', 0, 0, rgba(this.opts.theme));
      g.restore();
    }
    const ca = 1 - this.cutinAge / 0.9;
    if (ca > 0) {
      g.globalAlpha = Math.min(1, ca * 2);
      g.font = `400 ${Math.round(72 + 30 * (1 - ca))}px "Permanent Marker", cursive`;
      stroke('FEVER!', w / 2, h * 0.38, rgba(this.opts.theme));
      g.globalAlpha = 1;
    }
    // dica da primeira vez: bilhete amarelo
    if (this.showTip && this.tipAge < 6) {
      const a = Math.min(1, this.tipAge / 0.3, (6 - this.tipAge) / 0.5);
      g.save();
      g.globalAlpha = a;
      g.translate(w / 2, h * 0.32);
      g.rotate(-0.025);
      const text = `${this.opts.keyLabels.slice(0, 4).join(' ')} = peças  ·  ${this.opts.keyLabels[KICK]} = bumbo  ·  ${this.opts.feverKey} = Fever`;
      g.font = '600 24px Caveat, cursive';
      const tw = g.measureText(text).width + 36;
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(-tw / 2 + 5, -22 + 6, tw, 44);
      g.fillStyle = '#f6dd6a';
      g.fillRect(-tw / 2, -22, tw, 44);
      g.fillStyle = '#3a2f0b';
      g.fillText(text, 0, 1);
      g.restore();
    }
  }

  destroy() {
    this.ro.disconnect();
    this.canvas.remove();
  }
}
