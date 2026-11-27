/**
 * Motor de áudio: um AudioContext, barramentos de volume e reprodução por
 * AudioBufferSourceNode (agendamento com precisão de amostra).
 */
export interface MusicHandle {
  /** contextTime em que a posição 0 do arquivo toca */
  readonly zeroAtCtx: number;
  stop(): void;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly analyser: AnalyserNode;
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly ext: 'ogg' | 'm4a';

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.music = this.ctx.createGain();
    this.sfx = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.6;
    this.music.connect(this.analyser);
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.master.connect(this.ctx.destination);

    const probe = document.createElement('audio');
    this.ext = probe.canPlayType('audio/ogg; codecs="opus"') ? 'ogg' : 'm4a';
  }

  /** Precisa ser chamado a partir de um gesto do usuário (clique/tecla). */
  async unlock(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** Carrega um áudio pelo caminho sem extensão (escolhe .ogg ou .m4a). */
  load(basePath: string): Promise<AudioBuffer> {
    const url = `${basePath}.${this.ext}`;
    let p = this.cache.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`Falha ao carregar ${url}: HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((buf) => this.ctx.decodeAudioData(buf));
      p.catch(() => this.cache.delete(url));
      this.cache.set(url, p);
    }
    return p;
  }

  /**
   * Toca `buffer` de forma que a posição `fromPos` (s, pode ser negativa = silêncio
   * antes da música) aconteça em `atCtx`. Devolve o contextTime da posição 0.
   */
  playMusic(buffer: AudioBuffer, fromPos: number, atCtx = this.ctx.currentTime + 0.1): MusicHandle {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.music);
    const zeroAtCtx = atCtx - fromPos;
    if (fromPos >= 0) src.start(atCtx, fromPos);
    else src.start(zeroAtCtx, 0);
    let stopped = false;
    return {
      zeroAtCtx,
      stop: () => {
        if (stopped) return;
        stopped = true;
        try {
          src.stop();
        } catch {
          /* já parado */
        }
        src.disconnect();
      },
    };
  }

  /**
   * Música de menu/prévia: repete o trecho [from, to) com fade de entrada;
   * `stop()` faz fade de saída. `to` omitido = até o fim do arquivo.
   */
  playLoop(buffer: AudioBuffer, from = 0, to = buffer.duration, fade = 0.6): { stop(): void } {
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + fade);
    g.connect(this.music);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.max(0, Math.min(from, buffer.duration - 1));
    src.loopEnd = Math.min(to, buffer.duration);
    src.connect(g);
    src.start(t, src.loopStart);
    let stopped = false;
    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        const now = this.ctx.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + fade / 2);
        src.stop(now + fade / 2 + 0.05);
        src.onended = () => g.disconnect();
      },
    };
  }

  /** Toca um efeito agora ou no contextTime `at`. Devolve o nó, para quem quiser parar antes. */
  playSfx(buffer: AudioBuffer, at = 0, gain = 1): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (gain !== 1) {
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(this.sfx);
    } else src.connect(this.sfx);
    src.start(at);
    src.onended = () => src.disconnect();
    return src;
  }

  setVolumes(v: { master?: number; music?: number; sfx?: number }): void {
    const t = this.ctx.currentTime;
    if (v.master !== undefined) this.master.gain.setTargetAtTime(v.master, t, 0.01);
    if (v.music !== undefined) this.music.gain.setTargetAtTime(v.music, t, 0.01);
    if (v.sfx !== undefined) this.sfx.gain.setTargetAtTime(v.sfx, t, 0.01);
  }

  /** Latência total estimada de saída (ms), para diagnóstico. */
  get outputLatencyMs(): number {
    return ((this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)) * 1000;
  }
}

let shared: AudioEngine | null = null;
export function getAudio(): AudioEngine {
  return (shared ??= new AudioEngine());
}
