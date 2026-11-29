/**
 * Modo da Ryo: baixo (validado no protótipo `prototype/ryo-bass`, variante E5).
 * - 4 cordas em pé (Mi Lá Ré Sol = D F J K, da mais grossa à mais fina); vibram no acerto.
 * - As notas SOBEM até a linha de acerto no alto. Slap = duas notas ligadas por uma barra rosa.
 * - Groove: desvio padrão dos últimos 16 acertos. Errar sempre igual ainda é groove;
 *   a linha de acerto brilha mais com groove alto.
 * - Groove Zone (o trecho de solo do chart, ou o mais denso): as cordas se abrem, ondas de
 *   osciloscópio correm no tempo e aparecem ghost notes (×), opcionais, que só dão bônus.
 */
import { soloWindows, type TimeWindow } from '$core/chart/sections';
import type { CompiledChart } from '$core/chart/compile';
import type { GhostNote } from '$core/chart/ghosts';
import type { CompiledNote } from '$core/chart/types';
import { NoteState, type JudgeEvent, type Judgement } from '$core/judge/judge';
import { JUDGE_COLORS } from '$render/playfield';
import type { GameRenderer } from '$render/types';

export interface RyoBassOptions {
  scrollTimeMs: number;
  /** cor de tema (azul da Ryo) */
  theme: number;
  /** rótulo de cada lane (D F J K) */
  keyLabels: string[];
  /** tecla do Fever (mostrada na dica) */
  feverKey: string;
  /** ghost notes do Groove Zone (as mesmas que a sessão pontua) */
  ghosts: GhostNote[];
}

/** cores por corda: Mi, Lá, Ré, Sol */
const COLORS = [0x6fa8ff, 0x9d8cff, 0x5fd8c8, 0xbfe07a];
const SLAP = 0xff7aa8;
const GHOST = 0xc8e1ff;
const STRING = ['MI', 'LÁ', 'RÉ', 'SOL'];
const LABEL: Record<Judgement, string> = {
  kessoku: 'KESSOKU!',
  perfect: 'PERFECT',
  great: 'GREAT',
  good: 'GOOD',
  miss: 'MISS',
};
const TIP_KEY = 'kessoku-beat:tip:ryo';
/** acertos usados no groove */
const GROOVE_N = 16;

const rgba = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export class RyoBass implements GameRenderer {
  combo = 0;
  fever = false;
  energy = 0;

  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly ro: ResizeObserver;
  private readonly lead: number;
  private readonly solos: TimeWindow[];
  /** notas que são metade de um slap (mesmo tempo que outra) */
  private readonly slap = new Set<number>();
  /** tempo do áudio em que cada ghost note foi acertada */
  private readonly ghostHitAt: (number | null)[];
  private ghostHits = 0;
  private w = 1;
  private h = 1;
  private t = 0;
  private last = performance.now();
  private first = 0;
  private readonly hitAge = [9, 9, 9, 9];
  private readonly wasDown = [false, false, false, false];
  private judge: { j: Judgement; age: number } = { j: 'miss', age: 9 };
  private slapAge = 9;
  private cutinAge = 9;
  private tipAge = 0;
  private readonly showTip: boolean;
  // groove
  private readonly offsets: number[] = [];
  private groove = 0;
  // Groove Zone
  private zone = 0;
  /** tempo da música em que entrou/saiu do Groove Zone (textos contam daqui, não do quadro) */
  private zoneAt = -Infinity;
  private inZone = false;
  private zoneGroove = { sum: 0, n: 0 };
  private summary = { value: 0, at: -Infinity };

  constructor(
    host: HTMLElement,
    private readonly chart: CompiledChart,
    private readonly opts: RyoBassOptions,
  ) {
    this.lead = opts.scrollTimeMs / 1000;
    this.solos = soloWindows(chart);
    this.ghostHitAt = opts.ghosts.map(() => null);
    const n = chart.notes;
    for (let i = 1; i < n.length; i++)
      if (Math.abs(n[i]!.time - n[i - 1]!.time) < 0.001) {
        this.slap.add(n[i]!.id);
        this.slap.add(n[i - 1]!.id);
      }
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
    for (let l = 0; l < 4; l++) {
      this.hitAge[l]! += dt;
      const d = down(l);
      if (d && !this.wasDown[l]) this.hitAge[l] = 0;
      this.wasDown[l] = d;
    }
    this.judge.age += dt;
    this.slapAge += dt;
    this.cutinAge += dt;
    this.tipAge += dt;
    for (const e of events) {
      if (e.type === 'ghost' && e.ghostNote !== undefined) {
        this.ghostHitAt[e.ghostNote] = e.time;
        this.ghostHits++;
      }
      if (e.type !== 'judge') continue;
      this.judge = { j: e.judgement, age: 0 };
      if (e.judgement === 'miss' || e.part !== 'head') continue;
      this.hitAge[e.note.lane] = 0; // no autoplay não há tecla apertada
      if (this.slap.has(e.note.id) && e.note.lane % 2 === 1) this.slapAge = 0;
      if (e.offset !== null) {
        this.offsets.push(e.offset * 1000);
        if (this.offsets.length > GROOVE_N) this.offsets.shift();
      }
    }
    if (this.offsets.length >= 4) {
      const m = this.offsets.reduce((a, b) => a + b, 0) / this.offsets.length;
      const v = this.offsets.reduce((a, b) => a + (b - m) ** 2, 0) / this.offsets.length;
      // ±8 ms ou menos = groove cheio; ±38 ms ou mais = sem groove
      this.groove = clamp01(1 - (Math.sqrt(v) - 8) / 30);
    }

    // Groove Zone: entra 0,8 s antes, para as cordas já estarem abertas no começo
    const zone = this.solos.some((s) => time >= s.start - 0.8 && time < s.end);
    if (zone) {
      this.zoneGroove.sum += this.groove;
      this.zoneGroove.n++;
    } else if (this.inZone && this.zoneGroove.n) {
      this.summary = { value: this.zoneGroove.sum / this.zoneGroove.n, at: time };
      this.zoneGroove = { sum: 0, n: 0 };
    }
    if (zone !== this.inZone) this.zoneAt = time;
    this.inZone = zone;
    this.zone += ((zone ? 1 : 0) - this.zone) * Math.min(1, dt * 2.5);

    this.draw(state);
  }

  triggerCutin() {
    this.cutinAge = 0;
  }

  // ------------------------------------------------------------------ desenho

  private draw(state: Uint8Array) {
    const { g, w, h } = this;
    const k = this.zone * this.zone * (3 - 2 * this.zone);
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0c1020');
    bg.addColorStop(1, '#141a2e');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    const gap = Math.min(w * 0.11, 110, (w - 40) / 5.5) * (1 + 0.4 * k);
    const lx = (l: number) => w / 2 + (l - 1.5) * gap;
    const hitY = h * 0.2;
    const yOf = (time: number) => hitY + ((time - this.t) / this.lead) * (h + 20 - hitY);
    const beat = this.chart.timing.secToBeat(this.t - this.chart.source.offsetMs / 1000);

    if (k > 0.001) this.drawWaves(k, beat);
    this.drawStrings(lx, gap, hitY);
    this.drawNotes(state, lx, gap, hitY, yOf);
    if (k > 0.001) this.drawGhosts(k, lx, gap, hitY, yOf);
    if (this.fever) {
      g.fillStyle = rgba(this.opts.theme, 0.07);
      g.fillRect(0, 0, w, h);
    }
    this.drawText();
  }

  /** ondas de osciloscópio do Groove Zone: batem no tempo e acendem com groove alto */
  private drawWaves(k: number, beat: number) {
    const { g, w, h } = this;
    const kick = (1 - (((beat % 1) + 1) % 1)) ** 2;
    g.lineWidth = 2;
    g.strokeStyle = rgba(this.opts.theme, (0.15 + 0.25 * this.groove) * k);
    for (let i = 0; i < 3; i++) {
      const y0 = h * (0.35 + 0.2 * i);
      const amp = (14 + 30 * kick) * (1 - i * 0.25);
      g.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const y = y0 + Math.sin(x * 0.012 * (i + 1) + beat * Math.PI) * amp;
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }

  private drawStrings(lx: (l: number) => number, gap: number, hitY: number) {
    const { g, h } = this;
    for (let l = 0; l < 4; l++) {
      const vib = Math.max(0, 1 - this.hitAge[l]! / 0.4);
      g.beginPath();
      for (let y = 0; y <= h; y += 8) {
        const x = lx(l) + Math.sin(y * 0.09 + this.t * 70) * 5 * vib * Math.sin((y / h) * Math.PI);
        if (y === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.lineWidth = 4.5 - l * 0.9; // Mi mais grossa
      g.strokeStyle = vib > 0 ? rgba(COLORS[l]!, 0.5 + 0.5 * vib) : 'rgba(190,200,225,0.35)';
      g.stroke();
    }
    // linha de acerto: mais forte com groove alto
    g.lineWidth = 2 + 4 * this.groove;
    g.strokeStyle = `rgba(120,170,255,${0.35 + 0.5 * this.groove})`;
    g.beginPath();
    g.moveTo(lx(0) - gap * 0.7, hitY);
    g.lineTo(lx(3) + gap * 0.7, hitY);
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let l = 0; l < 4; l++) {
      const hit = Math.max(0, 1 - this.hitAge[l]! / 0.15);
      g.beginPath();
      g.arc(lx(l), hitY, gap * 0.3, 0, Math.PI * 2);
      g.fillStyle = rgba(COLORS[l]!, 0.12 + 0.4 * hit);
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = rgba(COLORS[l]!, 0.9);
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `700 ${Math.round(gap * 0.26)}px Orbitron, sans-serif`;
      g.fillText(this.opts.keyLabels[l] ?? '?', lx(l), hitY + 1);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.font = '600 10px Orbitron, sans-serif';
      g.fillText(STRING[l]!, lx(l), hitY - gap * 0.48);
    }
  }

  /** pendentes, perdidas (por 0,3 s) e holds em andamento, na ordem do tempo */
  private *visible(state: Uint8Array): Generator<CompiledNote> {
    const n = this.chart.notes;
    while (this.first < n.length && n[this.first]!.end < this.t - 0.3) this.first++;
    for (let i = this.first; i < n.length; i++) {
      const note = n[i]!;
      if (note.time > this.t + this.lead) break;
      const s = state[note.id];
      if (s === NoteState.Pending || s === NoteState.Holding) {
        if (note.end >= this.t - 0.3) yield note;
      } else if (s === NoteState.Missed && note.time > this.t - 0.3) yield note;
    }
  }

  private drawNotes(
    state: Uint8Array,
    lx: (l: number) => number,
    gap: number,
    hitY: number,
    yOf: (t: number) => number,
  ) {
    const g = this.g;
    const s = gap * 0.44;
    let prev: CompiledNote | null = null;
    for (const n of this.visible(state)) {
      const missed = state[n.id] === NoteState.Missed;
      const c = this.slap.has(n.id) ? SLAP : COLORS[n.lane]!;
      const x = lx(n.lane);
      const y = state[n.id] === NoteState.Holding ? hitY : yOf(n.time);
      if (n.isHold) {
        g.lineCap = 'round';
        g.lineWidth = gap * 0.22;
        g.strokeStyle = rgba(c, missed ? 0.15 : 0.4);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, yOf(n.end));
        g.stroke();
      }
      if (prev && this.slap.has(n.id) && Math.abs(prev.time - n.time) < 0.001) {
        g.lineWidth = 6;
        g.strokeStyle = rgba(SLAP, missed ? 0.3 : 0.9);
        g.beginPath();
        g.moveTo(lx(prev.lane), y);
        g.lineTo(x, y);
        g.stroke();
      }
      g.beginPath();
      g.roundRect(x - s / 2, y - s / 2, s, s, gap * 0.12);
      g.fillStyle = missed ? 'rgba(255,77,106,0.4)' : rgba(c);
      g.fill();
      prev = n;
    }
  }

  /** ghost notes: caixa tracejada com ×; acertar estoura com "+", deixar passar só some */
  private drawGhosts(
    k: number,
    lx: (l: number) => number,
    gap: number,
    hitY: number,
    yOf: (t: number) => number,
  ) {
    const g = this.g;
    const s = gap * 0.36;
    let passed = 0;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    this.opts.ghosts.forEach((gh, i) => {
      if (gh.time < this.t) passed++;
      const dt = gh.time - this.t;
      if (dt > this.lead || dt < -0.4) return;
      const x = lx(gh.lane);
      const hitAt = this.ghostHitAt[i];
      if (hitAt != null) {
        const p = (this.t - hitAt) / 0.4;
        if (p > 1) return;
        g.strokeStyle = rgba(GHOST, 1 - p);
        g.lineWidth = 2;
        g.strokeRect(x - s * (0.5 + p), hitY - s * (0.5 + p), s * (1 + 2 * p), s * (1 + 2 * p));
        g.fillStyle = rgba(GHOST, 1 - p);
        g.font = '900 16px Orbitron, sans-serif';
        g.fillText('+', x, hitY - gap * 0.6 - 20 * p);
        return;
      }
      const y = yOf(gh.time);
      g.strokeStyle = rgba(GHOST, k * (dt < 0 ? Math.max(0, 1 + dt / 0.3) : 1));
      g.lineWidth = 3;
      g.setLineDash([4, 3]);
      g.strokeRect(x - s / 2, y - s / 2, s, s);
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(x - s * 0.22, y - s * 0.22);
      g.lineTo(x + s * 0.22, y + s * 0.22);
      g.moveTo(x + s * 0.22, y - s * 0.22);
      g.lineTo(x - s * 0.22, y + s * 0.22);
      g.stroke();
    });
    if (passed > 0 && this.inZone) {
      g.font = '700 13px Orbitron, sans-serif';
      g.fillStyle = rgba(GHOST, 0.8 * k);
      g.fillText(`GHOST ${this.ghostHits}/${passed}`, lx(1.5), hitY - gap * 0.9);
    }
  }

  private drawText() {
    const { g, w, h } = this;
    const stroke = (text: string, x: number, y: number, color: string) => {
      g.lineWidth = 5;
      g.strokeStyle = '#0a0c16';
      g.strokeText(text, x, y);
      g.fillStyle = color;
      g.fillText(text, x, y);
    };
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const y = h * 0.45;
    if (this.combo > 1) {
      g.font = '900 44px Orbitron, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillText(String(this.combo), w / 2, y + 52);
    }
    const ja = 1 - this.judge.age / 0.5;
    if (ja > 0) {
      g.font = `900 ${Math.round(26 + 6 * ja)}px Orbitron, sans-serif`;
      g.globalAlpha = ja;
      stroke(LABEL[this.judge.j], w / 2, y, rgba(JUDGE_COLORS[this.judge.j]));
      g.globalAlpha = 1;
    }
    const sa = 1 - this.slapAge / 0.6;
    if (sa > 0) {
      g.font = `900 ${Math.round(34 + 14 * sa)}px Orbitron, sans-serif`;
      g.fillStyle = rgba(SLAP, sa);
      g.fillText('SLAP!', w / 2, y - 44);
    }
    // entrada e saída do Groove Zone
    const zAge = this.t - this.zoneAt;
    const za = Math.min(1, zAge / 0.3) * Math.max(0, 1 - (zAge - 1.8) / 0.5);
    if (this.inZone && za > 0) {
      g.font = '900 42px Orbitron, sans-serif';
      g.fillStyle = `rgba(255,255,255,${za})`;
      g.fillText('GROOVE ZONE', w / 2, h * 0.62);
    }
    const sAge = this.t - this.summary.at;
    const ra = Math.min(1, sAge / 0.3) * Math.max(0, 1 - (sAge - 2.5) / 0.5);
    if (ra > 0) {
      g.font = '900 30px Orbitron, sans-serif';
      g.fillStyle = `rgba(150,195,255,${ra})`;
      g.fillText(`GROOVE DO TRECHO ${Math.round(this.summary.value * 100)}%`, w / 2, h * 0.62);
    }
    // groove sempre à vista, no canto
    g.textAlign = 'left';
    g.font = '600 12px Orbitron, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText(`GROOVE ${Math.round(this.groove * 100)}%`, 16, h - 20);
    g.textAlign = 'center';
    const ca = 1 - this.cutinAge / 0.9;
    if (ca > 0) {
      g.globalAlpha = Math.min(1, ca * 2);
      g.font = `400 ${Math.round(72 + 30 * (1 - ca))}px "Permanent Marker", cursive`;
      stroke('FEVER!', w / 2, h * 0.38, rgba(this.opts.theme));
      g.globalAlpha = 1;
    }
    // dica da primeira vez: bilhete azul
    if (this.showTip && this.tipAge < 7) {
      const a = Math.min(1, this.tipAge / 0.3, (7 - this.tipAge) / 0.5);
      g.save();
      g.globalAlpha = a;
      g.translate(w / 2, h * 0.72);
      g.rotate(-0.025);
      const text = `${this.opts.keyLabels.slice(0, 4).join(' ')} = cordas · rosa = slap (2 teclas) · × = ghost (opcional) · ${this.opts.feverKey} = Fever`;
      g.font = '600 24px Caveat, cursive';
      const tw = g.measureText(text).width + 36;
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(-tw / 2 + 5, -22 + 6, tw, 44);
      g.fillStyle = '#a9cdf2';
      g.fillRect(-tw / 2, -22, tw, 44);
      g.fillStyle = '#0f2740';
      g.fillText(text, 0, 1);
      g.restore();
    }
  }

  destroy() {
    this.ro.disconnect();
    this.canvas.remove();
  }
}
