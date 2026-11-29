import type { AudioEngine, MusicHandle } from '../audio/engine';
import type { SynthSfx } from '../audio/synth';
import type { CompiledChart } from '../chart/compile';
import type { GhostNote } from '../chart/ghosts';
import type { LaneInput } from '../input/keyboard';
import { Judge, type JudgeEvent } from '../judge/judge';
import { OffsetStats, ScoreTracker } from '../judge/score';
import type { Settings } from '../settings';
import { GameRules, NO_BUFFS, type Buffs } from './rules';
import { SongClock, audioContextSource } from '../time/clock';

const RESUME_DELAY = 3;

export type SessionState = 'ready' | 'playing' | 'paused' | 'finished' | 'failed';

export interface FrameInfo {
  /** posição da música como ouvida (s), já com offset de áudio */
  time: number;
  events: JudgeEvent[];
}

export interface SessionResult {
  /** score de accuracy (máx. 1.000.000) */
  score: number;
  /** bônus de Fever/personagem, somado por fora */
  bonus: number;
  accuracy: number;
  rank: string;
  maxCombo: number;
  counts: ScoreTracker['counts'];
  fullCombo: boolean;
  allPerfect: boolean;
  meanOffsetMs: number;
  unstableRate: number;
  autoplay: boolean;
}

/**
 * Uma partida: junta relógio, áudio, input e julgamento. Não desenha nada —
 * quem chama `frame()` a cada quadro recebe o tempo e os eventos para renderizar.
 */
export class GameSession {
  readonly chart: CompiledChart;
  readonly judge: Judge;
  readonly score: ScoreTracker;
  readonly offsets = new OffsetStats();
  readonly clock: SongClock;
  readonly rules: GameRules;
  state: SessionState = 'ready';

  private readonly audio: AudioEngine;
  private readonly music: AudioBuffer;
  private readonly sfx: SynthSfx;
  private readonly settings: Settings;
  private handle: MusicHandle | null = null;
  private pausedAt = 0;
  private resumeAt = -Infinity;
  private readonly startPos: number;
  private readonly endTime: number;

  // autoplay: próximo índice de nota e solturas pendentes
  private autoIdx = 0;
  private readonly autoKeys: { lane: number; time: number; down: boolean }[] = [];
  // assist tick: próximo índice agendado
  private tickIdx = 0;

  private readonly laneSfx: AudioBuffer[] | undefined;
  /** ghost notes da Ryo e quais já foram acertadas */
  readonly ghosts: GhostNote[];
  private readonly ghostHit: Uint8Array;

  onFinish: ((r: SessionResult) => void) | null = null;
  onFail: ((reason: string) => void) | null = null;
  private lastT = 0;

  constructor(opts: {
    chart: CompiledChart;
    audio: AudioEngine;
    music: AudioBuffer;
    sfx: SynthSfx;
    settings: Settings;
    buffs?: Buffs;
    /** som próprio de cada lane (bateria da Nijika); sem isso, o "toc" padrão */
    laneSfx?: AudioBuffer[];
    /** ghost notes (modo da Ryo): apertar a lane perto delas dá bônus */
    ghosts?: GhostNote[];
  }) {
    this.laneSfx = opts.laneSfx;
    this.ghosts = opts.ghosts ?? [];
    this.ghostHit = new Uint8Array(this.ghosts.length);
    this.chart = opts.chart;
    this.audio = opts.audio;
    this.music = opts.music;
    this.sfx = opts.sfx;
    this.settings = opts.settings;
    this.judge = new Judge(this.chart.notes, this.chart.lanes);
    this.score = new ScoreTracker(this.chart.judgeCount);
    this.rules = new GameRules(this.chart.judgeCount, opts.buffs ?? NO_BUFFS, {
      suddenDeath: this.settings.suddenDeath,
      noFail: this.settings.autoplay,
    });
    this.clock = new SongClock(audioContextSource(this.audio.ctx));

    // o autoplay também toca as ghost notes
    if (this.settings.autoplay)
      for (const g of this.ghosts)
        this.autoKeys.push(
          { lane: g.lane, time: g.time, down: true },
          { lane: g.lane, time: g.time + 0.04, down: false },
        );

    const leadIn = this.settings.scrollTimeMs / 1000 + 1.2;
    this.startPos = Math.min(0, this.chart.firstTime - leadIn);
    this.endTime = Math.min(this.chart.lastTime + 1.5, this.music.duration + 0.5);
  }

  get audioOffset(): number {
    return this.settings.audioOffsetMs / 1000;
  }

  get inputOffset(): number {
    return this.settings.inputOffsetMs / 1000;
  }

  /** Posição ouvida (s) em um instante do performance.now(). */
  heardAt(perfMs: number): number {
    return this.clock.timeAt(perfMs) - this.audioOffset;
  }

  start(): void {
    if (this.state !== 'ready') return;
    this.playFrom(this.startPos);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    // pausar durante a contagem mantém o ponto de retomada original
    this.pausedAt = Math.max(this.clock.now(), this.resumeAt);
    this.clock.pause();
    this.handle?.stop();
    this.handle = null;
    this.state = 'paused';
  }

  /** Retoma com contagem: o relógio volta RESUME_DELAY s e as notas descem até o ponto da pausa. */
  resume(): void {
    if (this.state !== 'paused') return;
    this.resumeAt = this.pausedAt;
    this.playFrom(this.pausedAt, RESUME_DELAY);
  }

  /** Segundos até a música voltar depois de um resume (0 se não há contagem). */
  get countdown(): number {
    return this.state === 'playing' ? Math.max(0, this.resumeAt - this.clock.now()) : 0;
  }

  stop(): void {
    this.handle?.stop();
    this.handle = null;
    this.clock.pause();
    if (this.state === 'playing') this.state = 'paused';
  }

  private playFrom(pos: number, delay = 0.08): void {
    const atCtx = this.audio.ctx.currentTime + delay;
    this.handle = this.audio.playMusic(this.music, pos, atCtx);
    this.clock.start(this.handle.zeroAtCtx);
    // reagenda ticks a partir daqui
    this.tickIdx = this.chart.notes.findIndex((n) => n.time >= pos);
    if (this.tickIdx < 0) this.tickIdx = this.chart.notes.length;
    this.state = 'playing';
  }

  /** Processa inputs e avança o julgamento. Chame uma vez por quadro. */
  frame(perfNow: number, inputs: LaneInput[]): FrameInfo {
    if (this.state !== 'playing') {
      return {
        time: this.state === 'ready' ? this.startPos : this.pausedAt - this.audioOffset,
        events: [],
      };
    }
    this.clock.sample();
    const t = this.heardAt(perfNow);

    if (this.settings.autoplay) this.runAutoplay(t);
    else
      for (const e of inputs) {
        const jt = Math.min(t, this.heardAt(e.perfMs) - this.inputOffset);
        if (e.down) {
          this.judge.press(e.lane, jt);
          if (this.settings.hitSound) this.audio.playSfx(this.hitSfx(e.lane));
        } else this.judge.release(e.lane, jt);
      }

    this.judge.advance(t - this.inputOffset);
    const events = this.judge.drain();
    for (const ev of events) {
      if (ev.type === 'ghost') this.matchGhost(ev);
      if (ev.type !== 'judge') continue;
      const { keepCombo } = this.rules.judge(ev.judgement, ev.time);
      this.score.add(ev.judgement, keepCombo);
      if (ev.offset !== null) this.offsets.add(ev.offset);
      if (ev.part === 'bend' && ev.judgement !== 'miss' && this.settings.hitSound)
        this.audio.playSfx(this.sfx.bend, 0, 0.8);
    }

    if (this.settings.assistTick) this.scheduleTicks();
    if (this.settings.autoplay && this.rules.feverReady) this.rules.activateFever(t);
    this.lastT = t;
    if (this.rules.failed) {
      this.fail(this.rules.failed);
      return { time: t, events };
    }

    if (t >= this.endTime && this.judge.done) this.finish();
    return { time: t, events };
  }

  /** aperto sem nota: se cair numa ghost note (±0,1 s, mesma lane), vale bônus */
  private matchGhost(ev: Extract<JudgeEvent, { type: 'ghost' }>) {
    const i = this.ghosts.findIndex(
      (g, k) => !this.ghostHit[k] && g.lane === ev.lane && Math.abs(g.time - ev.time) <= 0.1,
    );
    if (i < 0) return;
    this.ghostHit[i] = 1;
    ev.ghostNote = i;
    this.rules.ghostHit(this.ghosts.length);
  }

  private hitSfx(lane: number): AudioBuffer {
    return this.laneSfx?.[lane] ?? this.sfx.hit;
  }

  /** Liga o Fever (Espaço; Enter quando o Espaço é uma lane, como o bumbo). */
  activateFever(): boolean {
    return this.state === 'playing' && this.rules.activateFever(this.lastT);
  }

  private fail(reason: string) {
    this.pausedAt = this.clock.now();
    this.handle?.stop();
    this.handle = null;
    this.clock.pause();
    this.state = 'failed';
    this.onFail?.(reason);
  }

  /** Toca como um jogador perfeito, na ordem do tempo (inclusive slides e bends). */
  private runAutoplay(t: number) {
    const notes = this.chart.notes;
    const keys = this.autoKeys;
    for (;;) {
      keys.sort((a, b) => a.time - b.time);
      const head = notes[this.autoIdx];
      const nextKey = keys[0];
      const headDue = head && head.time <= t;
      const keyDue = nextKey && nextKey.time <= t;
      if (!headDue && !keyDue) break;
      if (keyDue && (!headDue || nextKey.time < head.time)) {
        keys.shift();
        if (nextKey.down) this.judge.press(nextKey.lane, nextKey.time);
        else this.judge.release(nextKey.lane, nextKey.time);
        continue;
      }
      const n = notes[this.autoIdx++]!;
      this.judge.press(n.lane, n.time);
      if (this.settings.hitSound) this.audio.playSfx(this.hitSfx(n.lane));
      const endLane = n.slideTo ?? n.lane;
      if (n.slideTo !== null) {
        keys.push({ lane: n.slideTo, time: n.end - 0.08, down: true });
        keys.push({ lane: n.lane, time: n.end - 0.06, down: false });
      }
      if (n.bendTime !== null) {
        const nb = n.lane + 1 < this.chart.lanes ? n.lane + 1 : n.lane - 1;
        keys.push(
          { lane: nb, time: n.bendTime, down: true },
          { lane: nb, time: n.bendTime + 0.04, down: false },
        );
      }
      keys.push({ lane: endLane, time: n.isHold ? n.end : n.time + 0.04, down: false });
    }
  }

  /** Agenda cliques no contextTime exato das notas, com ~150 ms de antecedência. */
  private scheduleTicks() {
    if (!this.handle) return;
    const ctxNow = this.audio.ctx.currentTime;
    const horizon = ctxNow + 0.15;
    const notes = this.chart.notes;
    while (this.tickIdx < notes.length) {
      const n = notes[this.tickIdx]!;
      const at = this.handle.zeroAtCtx + n.time;
      if (at > horizon) break;
      this.tickIdx++;
      // evita clique duplicado para acordes
      const prev = notes[this.tickIdx - 2];
      if (prev && Math.abs(prev.time - n.time) < 0.002) continue;
      if (at >= ctxNow) this.audio.playSfx(this.sfx.tickAccent, at, 0.9);
    }
  }

  private finish() {
    this.pausedAt = this.clock.now();
    this.handle?.stop();
    this.handle = null;
    this.clock.pause();
    this.state = 'finished';
    const s = this.score;
    this.onFinish?.({
      score: s.score,
      bonus: Math.round(this.rules.bonus),
      accuracy: s.accuracy,
      rank: s.rank,
      maxCombo: s.maxCombo,
      counts: { ...s.counts },
      fullCombo: s.fullCombo,
      allPerfect: s.allPerfect,
      meanOffsetMs: this.offsets.meanMs,
      unstableRate: this.offsets.unstableRate,
      autoplay: this.settings.autoplay,
    });
  }
}
