import {
  Application,
  Container,
  Graphics,
  PerspectiveMesh,
  RenderTexture,
  Sprite,
  Text,
  Texture,
  TilingSprite,
} from 'pixi.js';
import type { CompiledChart } from '$core/chart/compile';
import type { CompiledNote } from '$core/chart/types';
import { NoteState, type Judgement, type JudgeEvent } from '$core/judge/judge';

export const JUDGE_COLORS: Record<Judgement, number> = {
  kessoku: 0xffd84d,
  perfect: 0xff8fc4,
  great: 0x6cd4ff,
  good: 0x8cf08c,
  miss: 0xff4d6a,
};
const JUDGE_LABEL: Record<Judgement, string> = {
  kessoku: 'KESSOKU!',
  perfect: 'PERFECT',
  great: 'GREAT',
  good: 'GOOD',
  miss: 'MISS',
};

export interface PlayfieldOptions {
  scrollTimeMs: number;
  /** janela "good" (s), para a escala da barra de erro */
  goodWindow: number;
  laneColors?: number[];
  theme?: number;
  /** imagem do cut-in do Fever (já carregada) */
  cutin?: Texture;
  /** rótulo das teclas sob os receptores */
  keyLabels?: string[];
  /** pista inclinada (estrada de palco) em vez de reta */
  perspective?: boolean;
}

/** mistura duas cores 0xRRGGBB */
const mix = (a: number, b: number, t: number) => {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return ch(16) | ch(8) | ch(0);
};

const NOTE_H = 20;
const PAD = 48; // margem da pista (para o brilho das bordas)

interface NoteGfx {
  head: Container;
  glow: Sprite;
  body: Sprite | null;
  core: Sprite | null;
  /** marca do bend */
  mark?: Sprite;
}

interface Particle {
  s: Sprite;
  vx: number;
  vy: number;
  age: number;
  life: number;
  ring: boolean;
}

/**
 * Desenha a pista no clima de show (neon, brilho aditivo) com toques de colagem
 * (retícula, julgamento como adesivo). Só lê o estado — não julga nada.
 * Os brilhos são texturas pré-renderizadas: nenhum filtro roda por frame.
 */
export class Playfield {
  readonly root = new Container();
  private readonly app: Application;
  private chart: CompiledChart;
  private readonly opts: Required<Omit<PlayfieldOptions, 'cutin'>> & { cutin?: Texture };

  /** tudo que fica "no chão" da pista (entra na perspectiva) */
  private readonly track = new Container();
  private readonly bg = new Graphics();
  private halftone: TilingSprite | null = null;
  private readonly edges = new Graphics();
  private readonly beatLines = new Graphics();
  private readonly beamLayer = new Container();
  private readonly holdLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly receptors = new Graphics();
  private readonly hitLine = new Graphics();
  private readonly fxLayer = new Container();
  private readonly keyTexts: Text[] = [];

  // sobreposições planas
  private readonly judgeText: Text;
  private readonly detailText: Text;
  private readonly comboText: Text;
  private readonly errorBar = new Graphics();
  private readonly errorTicks = new Graphics();
  private readonly feverGlow = new Graphics();
  private readonly cutin: Sprite | null;
  private cutinStart = -Infinity;

  // perspectiva
  private rt: RenderTexture | null = null;
  private mesh: PerspectiveMesh | null = null;

  // texturas geradas no layout (dependem da largura da lane)
  private tex: Record<'head' | 'glow' | 'beam' | 'ring' | 'spark' | 'dot', Texture> = {
    head: Texture.WHITE,
    glow: Texture.WHITE,
    beam: Texture.WHITE,
    ring: Texture.WHITE,
    spark: Texture.WHITE,
    dot: Texture.WHITE,
  };
  private laneW = 80;
  private x0 = 0;
  private receptorY = 600;
  private height = 800;

  private readonly live = new Map<number, NoteGfx>();
  private readonly notePool: NoteGfx[] = [];
  private readonly holdPool: { body: Sprite; core: Sprite }[] = [];
  private readonly beams: Sprite[] = [];
  private readonly particles: Particle[] = [];
  private readonly particlePool: Sprite[] = [];
  private lo = 0;
  private readonly laneFlash: number[];
  private judgeAge = 9;
  private comboAge = 9;
  private readonly ticks: { x: number; color: number; age: number }[] = [];
  private lastTime = 0;

  /** combo atual, vindo do placar (as regras podem perdoar misses) */
  combo = 0;
  /** Fever ativo (lido a cada frame) */
  fever = false;
  /** energia dos graves da música (0–1): faz as bordas pulsarem */
  energy = 0;

  constructor(app: Application, chart: CompiledChart, opts: PlayfieldOptions) {
    this.app = app;
    this.chart = chart;
    const theme = opts.theme ?? 0xe86ca6;
    const inner = mix(theme, 0xffffff, 0.6);
    this.opts = {
      laneColors: [theme, inner, inner, theme],
      keyLabels: [],
      perspective: false,
      ...opts,
      theme,
    };
    this.laneFlash = new Array(chart.lanes).fill(0);

    const font = 'Orbitron, system-ui, sans-serif';
    const ink = 0x0d0a12;
    this.judgeText = new Text({
      text: '',
      style: {
        fontFamily: font,
        fontSize: 36,
        fontWeight: '900',
        fill: 0xffffff,
        letterSpacing: 3,
        stroke: { color: ink, width: 8, join: 'round' },
      },
    });
    this.detailText = new Text({
      text: '',
      style: {
        fontFamily: font,
        fontSize: 14,
        fontWeight: '700',
        fill: 0xffffff,
        letterSpacing: 2,
        stroke: { color: ink, width: 4, join: 'round' },
      },
    });
    this.comboText = new Text({
      text: '',
      style: {
        fontFamily: font,
        fontSize: 76,
        fontWeight: '900',
        fill: 0xffffff,
        stroke: { color: ink, width: 6, join: 'round' },
      },
    });
    for (const t of [this.judgeText, this.detailText, this.comboText]) t.anchor.set(0.5);
    this.comboText.rotation = -0.04; // leve torto: cara de recorte colado

    this.feverGlow.alpha = 0;
    this.feverGlow.blendMode = 'add';
    this.cutin = opts.cutin ? new Sprite(opts.cutin) : null;
    if (this.cutin) {
      this.cutin.anchor.set(0, 1);
      this.cutin.alpha = 0;
    }

    this.edges.blendMode = 'add';
    this.hitLine.blendMode = 'add';
    this.beamLayer.blendMode = 'add';
    this.fxLayer.blendMode = 'add';
    for (let i = 0; i < chart.lanes; i++) {
      const b = new Sprite(Texture.WHITE);
      b.anchor.set(0, 1);
      b.alpha = 0;
      this.beams.push(b);
      this.beamLayer.addChild(b);
      const k = new Text({
        text: this.opts.keyLabels[i] ?? '',
        style: { fontFamily: font, fontSize: 13, fontWeight: '700', fill: 0xffffff },
      });
      k.anchor.set(0.5);
      k.alpha = 0.45;
      this.keyTexts.push(k);
    }

    this.track.addChild(
      this.bg,
      this.edges,
      this.beatLines,
      this.beamLayer,
      this.holdLayer,
      this.noteLayer,
      this.receptors,
      this.hitLine,
      ...this.keyTexts,
      this.fxLayer,
    );
    this.root.addChild(
      this.feverGlow,
      ...(this.cutin ? [this.cutin] : []),
      this.comboText,
      this.track,
      this.judgeText,
      this.detailText,
      this.errorBar,
      this.errorTicks,
    );
    app.stage.addChild(this.root);
    this.layout();
    app.renderer.on('resize', this.layout);
  }

  get pxPerSec(): number {
    return this.receptorY / (this.opts.scrollTimeMs / 1000);
  }

  private bake(g: Graphics): Texture {
    const t = this.app.renderer.generateTexture({ target: g, resolution: 2 });
    g.destroy();
    return t;
  }

  /** Gera as texturas para o tamanho atual. Brilho = camadas sobrepostas, sem filtro. */
  private bakeTextures() {
    const nw = this.laneW - 12;
    const r = NOTE_H / 2;
    const head = new Graphics()
      .roundRect(0, 0, nw, NOTE_H, r)
      .fill(0xb0b0b0)
      .roundRect(2, 2, nw - 4, NOTE_H - 4, r - 2)
      .fill(0xe6e6e6)
      .roundRect(6, 4, nw - 12, 4, 2)
      .fill(0xffffff);
    const glow = new Graphics();
    for (let i = 7; i >= 1; i--) {
      const e = i * 3;
      glow
        .roundRect(-e, -e, nw + 2 * e, NOTE_H + 2 * e, r + e)
        .fill({ color: 0xffffff, alpha: 0.05 });
    }
    // feixe vertical: forte embaixo, some em cima
    const beam = new Graphics();
    for (let i = 0; i < 40; i++)
      beam.rect(0, i * 8, 4, 8).fill({ color: 0xffffff, alpha: ((i + 1) / 40) ** 2.2 });
    const ring = new Graphics().circle(0, 0, 40).stroke({ color: 0xffffff, width: 5 });
    const spark = new Graphics()
      .circle(0, 0, 6)
      .fill({ color: 0xffffff, alpha: 0.25 })
      .circle(0, 0, 2.5)
      .fill(0xffffff);
    // retícula de mangá
    const dot = new Graphics()
      .rect(0, 0, 9, 9)
      .fill({ color: 0, alpha: 0 })
      .circle(4.5, 4.5, 1.3)
      .fill(0xffffff);

    const old = Object.values(this.tex);
    this.tex = {
      head: this.bake(head),
      glow: this.bake(glow),
      beam: this.bake(beam),
      ring: this.bake(ring),
      spark: this.bake(spark),
      dot: this.bake(dot),
    };
    for (const t of old) if (t !== Texture.WHITE) t.destroy(true);
    for (const g of [...this.notePool, ...this.live.values()]) {
      (g.head.children[1] as Sprite).texture = this.tex.head;
      g.glow.texture = this.tex.glow;
    }
    for (const b of this.beams) b.texture = this.tex.beam;
  }

  private layout = () => {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const lanes = this.chart.lanes;
    this.height = h;
    this.laneW = Math.round(Math.max(56, Math.min(110, (w * 0.5) / lanes)));
    this.x0 = Math.round((w - this.laneW * lanes) / 2);
    // na perspectiva a linha de acerto fica bem embaixo (perto do jogador)
    this.receptorY = this.opts.perspective
      ? Math.round(h - Math.max(56, h * 0.07))
      : Math.round(h - Math.max(110, h * 0.16));
    const fw = this.laneW * lanes;
    const theme = this.opts.theme;
    this.bakeTextures();

    this.bg.clear();
    this.bg.rect(this.x0, 0, fw, h).fill({ color: 0x07050b, alpha: 0.72 });
    for (let i = 1; i < lanes; i++)
      this.bg.rect(this.x0 + i * this.laneW, 0, 1, h).fill({ color: 0xffffff, alpha: 0.06 });

    this.halftone?.destroy();
    this.halftone = new TilingSprite({ texture: this.tex.dot, width: fw, height: h });
    this.halftone.position.set(this.x0, 0);
    this.halftone.alpha = 0.07;
    this.track.addChildAt(this.halftone, 1);

    // bordas neon: camadas largas e fracas + núcleo fino
    this.edges.clear();
    for (const x of [this.x0, this.x0 + fw]) {
      this.edges.rect(x - 9, 0, 18, h).fill({ color: theme, alpha: 0.05 });
      this.edges.rect(x - 4, 0, 8, h).fill({ color: theme, alpha: 0.12 });
      this.edges.rect(x - 1, 0, 2, h).fill({ color: mix(theme, 0xffffff, 0.5), alpha: 0.9 });
    }

    const y = this.receptorY;
    this.hitLine.clear();
    this.hitLine.rect(this.x0, y - 6, fw, 12).fill({ color: theme, alpha: 0.12 });
    this.hitLine
      .rect(this.x0, y - 1.5, fw, 3)
      .fill({ color: mix(theme, 0xffffff, 0.4), alpha: 0.95 });

    for (let i = 0; i < lanes; i++) {
      const b = this.beams[i]!;
      b.position.set(this.x0 + i * this.laneW, y);
      b.width = this.laneW;
      b.height = h * 0.45;
      b.tint = this.opts.laneColors[i] ?? 0xffa95e; // 5ª lane = bumbo
      this.keyTexts[i]!.position.set(this.x0 + (i + 0.5) * this.laneW, y + 26);
    }

    this.feverGlow.clear();
    this.feverGlow.rect(0, 0, w, h).fill({ color: theme, alpha: 0.1 });
    this.feverGlow.rect(this.x0 - 30, 0, fw + 60, h).fill({ color: theme, alpha: 0.12 });
    if (this.cutin) {
      this.cutin.height = h * 0.7;
      this.cutin.scale.x = this.cutin.scale.y;
      this.cutin.y = h;
    }

    this.setupPerspective(w, h, fw);

    this.judgeText.position.set(this.x0 + fw / 2, this.receptorY * 0.42);
    this.detailText.position.set(this.x0 + fw / 2, this.receptorY * 0.42 + 32);
    this.comboText.position.set(this.x0 + fw / 2, this.receptorY * 0.28);
    this.drawErrorBar();
  };

  /**
   * Perspectiva: a pista é desenhada numa textura e projetada num trapézio
   * (PerspectiveMesh). Notas e textos de HUD continuam no mesmo motor.
   */
  private setupPerspective(w: number, h: number, fw: number) {
    if (!this.opts.perspective) return;
    const tw = fw + 2 * PAD;
    this.rt?.destroy(true);
    this.rt = RenderTexture.create({
      width: tw,
      height: h,
      resolution: this.app.renderer.resolution,
    });
    this.track.x = -(this.x0 - PAD);
    if (this.track.parent) this.track.removeFromParent();
    if (!this.mesh) {
      this.mesh = new PerspectiveMesh({ texture: this.rt, verticesX: 12, verticesY: 12 });
      this.root.addChildAt(this.mesh, this.root.getChildIndex(this.comboText) + 1);
    } else this.mesh.texture = this.rt;
    const cx = w / 2;
    // base mais larga que a pista reta, topo não tão estreito: encaixa melhor na tela
    const halfBottom = Math.min(w / 2, (tw / 2) * 1.45);
    const halfTop = halfBottom * 0.5;
    const top = h * 0.06;
    this.mesh.setCorners(
      cx - halfTop,
      top,
      cx + halfTop,
      top,
      cx + halfBottom,
      h,
      cx - halfBottom,
      h,
    );
  }

  /** barra de erro: abaixo da linha de acerto, sem sair da tela */
  private get errorBarY() {
    return Math.min(this.receptorY + 52, this.height - 12);
  }

  private laneX(lane: number) {
    return this.x0 + lane * this.laneW;
  }

  private yAt(noteTime: number, time: number) {
    return this.receptorY - (noteTime - time) * this.pxPerSec;
  }

  /** Troca o chart (editor). Os ids mudam, então solta todos os sprites. */
  setChart(chart: CompiledChart) {
    for (const id of [...this.live.keys()]) this.release(id);
    this.chart = chart;
    this.lo = 0;
  }

  /** Lane e tempo (s) sob um ponto da tela (pista reta), no tempo do último update. */
  pick(x: number, y: number): { lane: number; time: number } | null {
    const lane = Math.floor((x - this.x0) / this.laneW);
    if (lane < 0 || lane >= this.chart.lanes) return null;
    return { lane, time: this.lastTime + (this.receptorY - y) / this.pxPerSec };
  }

  update(
    time: number,
    state: Uint8Array,
    events: JudgeEvent[],
    lanesDown: (lane: number) => boolean,
  ) {
    const dt = Math.max(0, Math.min(0.1, this.app.ticker.deltaMS / 1000));
    this.lastTime = time;
    for (const e of events) this.onEvent(e);
    this.drawBeatLines(time);
    this.drawNotes(time, state);
    this.drawReceptors(lanesDown, dt);
    this.animateFx(dt);
    if (this.rt) this.app.renderer.render({ container: this.track, target: this.rt, clear: true });
  }

  private drawBeatLines(time: number) {
    const g = this.beatLines;
    g.clear();
    const off = this.chart.source.offsetMs / 1000;
    const tm = this.chart.timing;
    const top = time + this.receptorY / this.pxPerSec;
    let b = Math.ceil(tm.secToBeat(Math.max(0, time - 0.3 - off)));
    const fw = this.laneW * this.chart.lanes;
    for (let i = 0; i < 64; i++, b++) {
      const t = off + tm.beatToSec(b);
      if (t > top) break;
      const y = this.yAt(t, time);
      if (y > this.height) continue;
      const measure = b % 4 === 0;
      g.rect(this.x0, y - (measure ? 1 : 0.5), fw, measure ? 2 : 1).fill({
        color: measure ? this.opts.theme : 0xffffff,
        alpha: measure ? 0.22 : 0.05,
      });
    }
  }

  private drawNotes(time: number, state: Uint8Array) {
    const notes = this.chart.notes;
    const below = (this.height - this.receptorY) / this.pxPerSec + 0.15;
    const ahead = this.receptorY / this.pxPerSec + 0.1;

    // avança o início da janela visível
    while (this.lo < notes.length) {
      const n = notes[this.lo]!;
      const s = state[n.id];
      const gone = n.end < time - below && s !== NoteState.Pending && s !== NoteState.Holding;
      if (!gone) break;
      this.release(n.id);
      this.lo++;
    }

    const seen = new Set<number>();
    for (let i = this.lo; i < notes.length; i++) {
      const n = notes[i]!;
      if (n.time > time + ahead) break;
      const s = state[n.id] as NoteState;
      if (s === NoteState.Hit || s === NoteState.HoldDone) continue;
      if (n.end < time - below) continue;
      seen.add(n.id);
      this.place(n, s, time);
    }
    for (const id of this.live.keys()) if (!seen.has(id)) this.release(id);
  }

  private acquire(isHold: boolean): NoteGfx {
    let g = this.notePool.pop();
    if (!g) {
      const glow = new Sprite(this.tex.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      const headSprite = new Sprite(this.tex.head);
      headSprite.anchor.set(0.5);
      const head = new Container();
      head.addChild(glow, headSprite);
      g = { head, glow, body: null, core: null };
    }
    this.noteLayer.addChild(g.head);
    if (isHold) {
      const h = this.holdPool.pop() ?? {
        body: new Sprite(Texture.WHITE),
        core: new Sprite(Texture.WHITE),
      };
      h.core.blendMode = 'add';
      this.holdLayer.addChild(h.body, h.core);
      g.body = h.body;
      g.core = h.core;
    }
    return g;
  }

  private place(n: CompiledNote, s: NoteState, time: number) {
    let gfx = this.live.get(n.id);
    if (!gfx) {
      gfx = this.acquire(n.isHold);
      this.live.set(n.id, gfx);
    }
    const color = this.opts.laneColors[n.lane] ?? 0xffffff;
    const dim = s === NoteState.Missed || s === NoteState.HoldDropped;
    const holding = s === NoteState.Holding;
    // x ao longo da nota: num slide desliza da lane de origem até a de destino
    const xAt = (tau: number) => {
      const xa = this.laneX(n.lane) + this.laneW / 2;
      if (n.slideTo === null || n.end <= n.time) return xa;
      const p = Math.min(1, Math.max(0, (tau - n.time) / (n.end - n.time)));
      return xa + (this.laneX(n.slideTo) + this.laneW / 2 - xa) * p;
    };
    const headTau = holding ? time : n.time;
    const cx = xAt(headTau);
    const headY = holding ? this.receptorY : this.yAt(n.time, time);

    gfx.head.position.set(cx, headY);
    (gfx.head.children[1] as Sprite).tint = dim ? 0x555555 : color;
    gfx.glow.tint = color;
    gfx.glow.alpha = dim ? 0 : holding ? 1 : 0.75;
    gfx.head.alpha = dim ? 0.45 : 1;
    gfx.head.visible = s !== NoteState.HoldDropped;

    if (gfx.body && gfx.core) {
      // corpo como faixa saindo da cabeça até o fim (girada nos slides)
      const endX = xAt(n.end);
      const endY = this.yAt(n.end, time);
      const dx = endX - cx;
      const dy = endY - headY;
      const len = Math.hypot(dx, dy);
      const rot = Math.atan2(dx, -dy);
      const bw = (this.laneW - 12) * (n.slideTo !== null ? 0.75 : 0.6);
      for (const [sp, w] of [
        [gfx.body, bw],
        [gfx.core, 4],
      ] as const) {
        sp.anchor.set(0.5, 1);
        sp.position.set(cx, headY);
        sp.rotation = rot;
        sp.width = w;
        sp.height = len;
      }
      gfx.body.tint = dim ? 0x444444 : color;
      gfx.body.alpha = dim ? 0.25 : holding ? 0.55 : 0.32;
      gfx.core.tint = color;
      // segurando: o núcleo pulsa
      gfx.core.alpha = dim ? 0 : holding ? 0.75 + 0.25 * Math.sin(time * 30) : 0.55;
    }

    if (n.bendTime !== null) {
      // marca do bend: losango dourado no ponto em que se aperta a lane vizinha
      if (!gfx.mark) gfx.mark = new Sprite(Texture.WHITE);
      if (!gfx.mark.parent) this.noteLayer.addChild(gfx.mark);
      const m = gfx.mark;
      m.anchor.set(0.5);
      m.rotation = Math.PI / 4;
      m.width = m.height = this.laneW * 0.22;
      m.tint = 0xffd84d;
      m.position.set(xAt(n.bendTime), this.yAt(n.bendTime, time));
      m.visible = !dim && time < n.bendTime + 0.1;
    }
  }

  private release(id: number) {
    const gfx = this.live.get(id);
    if (!gfx) return;
    this.live.delete(id);
    gfx.head.removeFromParent();
    gfx.mark?.removeFromParent();
    if (gfx.body && gfx.core) {
      gfx.body.removeFromParent();
      gfx.core.removeFromParent();
      this.holdPool.push({ body: gfx.body, core: gfx.core });
      gfx.body = gfx.core = null;
    }
    this.notePool.push(gfx);
  }

  private drawReceptors(down: (lane: number) => boolean, dt: number) {
    const r = this.receptors;
    r.clear();
    const y = this.receptorY;
    for (let lane = 0; lane < this.chart.lanes; lane++) {
      const pressed = down(lane);
      if (pressed) this.laneFlash[lane] = 1;
      else this.laneFlash[lane] = Math.max(0, this.laneFlash[lane]! - dt * 5);
      const f = this.laneFlash[lane]!;
      const x = this.laneX(lane);
      const c = this.opts.laneColors[lane] ?? 0xffa95e;
      r.roundRect(x + 5, y - NOTE_H / 2 - 2, this.laneW - 10, NOTE_H + 4, NOTE_H / 2 + 2)
        .fill({ color: c, alpha: 0.06 + 0.3 * f })
        .stroke({ color: pressed ? 0xffffff : c, width: 2, alpha: 0.4 + 0.6 * f });
      const beam = this.beams[lane]!;
      beam.alpha = 0.55 * f;
      this.keyTexts[lane]!.alpha = 0.35 + 0.65 * f;
    }
  }

  private onEvent(e: JudgeEvent) {
    if (e.type !== 'judge') return;
    const j = e.judgement;
    if (e.part === 'head' || j === 'miss') {
      this.judgeText.text = JUDGE_LABEL[j];
      this.judgeText.style.fill = JUDGE_COLORS[j];
      // cada julgamento cai num ângulo diferente, como adesivo colado à mão
      this.judgeText.rotation = (Math.random() - 0.5) * 0.14;
      this.judgeAge = 0;
      if (e.offset !== null && j !== 'kessoku') {
        this.detailText.text = `${e.offset < 0 ? 'EARLY' : 'LATE'} ${Math.round(Math.abs(e.offset) * 1000)}ms`;
        this.detailText.style.fill = e.offset < 0 ? 0x6cb8ff : 0xff9a5c;
      } else this.detailText.text = '';
    }
    if (j !== 'miss') {
      this.comboAge = 0;
      if (e.part === 'head') this.spawnHit(e.note.lane, JUDGE_COLORS[j], j === 'kessoku' ? 7 : 4);
    }
    if (e.offset !== null) this.addTick(e.offset, JUDGE_COLORS[j]);
  }

  private particle(
    tex: Texture,
    ring: boolean,
    x: number,
    y: number,
    color: number,
    vx: number,
    vy: number,
    life: number,
  ) {
    const s = this.particlePool.pop() ?? new Sprite(tex);
    s.texture = tex;
    s.anchor.set(0.5);
    s.tint = color;
    s.position.set(x, y);
    s.alpha = 1;
    s.scale.set(ring ? 0.5 : 1);
    this.fxLayer.addChild(s);
    this.particles.push({ s, vx, vy, age: 0, life, ring });
  }

  private spawnHit(lane: number, color: number, sparks: number) {
    const x = this.laneX(lane) + this.laneW / 2;
    const y = this.receptorY;
    this.particle(this.tex.ring, true, x, y, color, 0, 0, 0.28);
    for (let i = 0; i < sparks; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = 220 + Math.random() * 380;
      this.particle(
        this.tex.spark,
        false,
        x,
        y,
        i % 3 ? color : 0xffffff,
        Math.cos(a) * v,
        Math.sin(a) * v,
        0.2 + Math.random() * 0.15,
      );
    }
  }

  private addTick(offsetSec: number, color: number) {
    const x = Math.max(-1, Math.min(1, offsetSec / this.opts.goodWindow));
    this.ticks.push({ x, color, age: 0 });
    if (this.ticks.length > 48) this.ticks.shift();
  }

  private drawErrorBar() {
    const g = this.errorBar;
    g.clear();
    const w = Math.min(260, this.laneW * this.chart.lanes);
    const cx = this.x0 + (this.laneW * this.chart.lanes) / 2;
    const y = this.errorBarY;
    const good = this.opts.goodWindow;
    const zones: [number, number][] = [
      [0.13, JUDGE_COLORS.good],
      [0.09, JUDGE_COLORS.great],
      [0.05, JUDGE_COLORS.perfect],
      [0.025, JUDGE_COLORS.kessoku],
    ];
    for (const [win, color] of zones) {
      const half = (win / good) * (w / 2);
      g.rect(cx - half, y - 2, half * 2, 4).fill({ color, alpha: 0.35 });
    }
    g.rect(cx - 1, y - 9, 2, 18).fill({ color: 0xffffff, alpha: 0.9 });
  }

  /** Mostra o cut-in do Fever (1,4 s). */
  triggerCutin() {
    this.cutinStart = this.lastTime;
  }

  private animateFx(dt: number) {
    const target = this.fever ? 1 : 0;
    this.feverGlow.alpha += (target - this.feverGlow.alpha) * Math.min(1, dt * 6);
    this.edges.alpha = 0.45 + 0.55 * Math.min(1, this.energy * 1.4) + (this.fever ? 0.3 : 0);
    if (this.halftone) this.halftone.tilePosition.y = this.lastTime * 30; // retícula desliza com a música

    if (this.cutin) {
      // pelo tempo da música: congela na pausa e não depende do fps
      const p = Math.max(0, this.lastTime - this.cutinStart) / 1.4;
      const w = this.app.screen.width;
      // entra deslizando (0–15%), fica (até 75%), sai deslizando e some
      const ease = (x: number) => 1 - (1 - x) ** 3;
      const inP = Math.min(1, p / 0.15);
      const outP = Math.max(0, (p - 0.75) / 0.25);
      this.cutin.alpha = p >= 1 ? 0 : p < 0.15 ? inP : 1 - outP;
      this.cutin.x = w * 0.04 - this.cutin.width * (0.6 * (1 - ease(inP)) + 0.2 * outP);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.s.removeFromParent();
        this.particlePool.push(p.s);
        this.particles.splice(i, 1);
        continue;
      }
      if (p.ring) {
        // raio de 20% → 48% da lane (textura tem raio 40): não invade a vizinha
        p.s.scale.set(((0.2 + 0.28 * k) * this.laneW) / 40);
      } else {
        p.vy += 1400 * dt;
        p.s.x += p.vx * dt;
        p.s.y += p.vy * dt;
      }
      p.s.alpha = 1 - k * k;
    }

    this.judgeAge += dt;
    const ja = this.judgeAge;
    const pop = ja < 0.08 ? 1.22 - (ja / 0.08) * 0.22 : 1;
    this.judgeText.scale.set(pop);
    this.judgeText.alpha = ja < 0.35 ? 1 : Math.max(0, 1 - (ja - 0.35) / 0.25);
    this.detailText.alpha = this.judgeText.alpha;

    this.comboAge += dt;
    this.comboText.text = this.combo >= 5 ? String(this.combo) : '';
    this.comboText.alpha = 0.28;
    this.comboText.scale.set(this.comboAge < 0.06 ? 1.08 : 1);

    const g = this.errorTicks;
    g.clear();
    const w = Math.min(260, this.laneW * this.chart.lanes);
    const cx = this.x0 + (this.laneW * this.chart.lanes) / 2;
    const y = this.errorBarY;
    for (let i = this.ticks.length - 1; i >= 0; i--) {
      const t = this.ticks[i]!;
      t.age += dt;
      if (t.age > 4) {
        this.ticks.splice(i, 1);
        continue;
      }
      g.rect(cx + t.x * (w / 2) - 1, y - 7, 2, 14).fill({ color: t.color, alpha: 1 - t.age / 4 });
    }
  }

  /** tempo do último update (s) */
  get time(): number {
    return this.lastTime;
  }

  destroy() {
    this.app.renderer.off('resize', this.layout);
    this.track.destroy({ children: true });
    this.root.destroy({ children: true });
    for (const g of this.notePool) {
      g.head.destroy({ children: true });
      g.mark?.destroy();
    }
    for (const h of this.holdPool) {
      h.body.destroy();
      h.core.destroy();
    }
    for (const s of this.particlePool) s.destroy();
    for (const t of Object.values(this.tex)) if (t !== Texture.WHITE) t.destroy(true);
    this.rt?.destroy(true);
  }
}
