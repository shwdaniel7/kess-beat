<script lang="ts">
  import { onMount } from 'svelte';
  import { Application, Assets, type Texture } from 'pixi.js';
  import { SONGS, loadChart } from '$content/songs';
  import { CHARACTERS, characterById, cssColor } from '$content/characters';
  import { getAudio } from '$core/audio/engine';
  import { createSynthSfx, type SynthSfx } from '$core/audio/synth';
  import { compileChart } from '$core/chart/compile';
  import { ghostNotes } from '$core/chart/ghosts';
  import type { ChartV2 } from '$core/chart/types';
  import { GameSession, type SessionResult } from '$core/game/session';
  import { KeyboardInput, type ControlKey } from '$core/input/keyboard';
  import { DEFAULT_WINDOWS } from '$core/judge/judge';
  import type { Settings } from '$core/settings';
  import { saveRecord } from '$core/records';
  import type { Rank } from '$core/judge/score';
  import { Playfield } from '$render/playfield';
  import type { GameRenderer } from '$render/types';

  let {
    songId,
    chartKey,
    chartData,
    settings = $bindable(),
    onExit,
    onRetry,
  }: {
    songId: string;
    chartKey: string;
    /** chart em memória (playtest do editor) em vez do arquivo */
    chartData?: ChartV2;
    settings: Settings;
    onExit: () => void;
    onRetry: () => void;
  } = $props();

  type Phase = 'loading' | 'ready' | 'playing' | 'paused' | 'results' | 'failed' | 'error';
  let phase = $state<Phase>('loading');
  let errorMsg = $state('');
  let failReason = $state('');
  let hud = $state({
    score: 0,
    bonus: 0,
    acc: 100,
    countdown: 0,
    hp: 100,
    fever: 0,
    feverOn: false,
  });
  let dbg = $state({ fps: 0, time: 0, drift: 0, latency: 0, mean: 0, ur: 0, judged: 0, total: 0 });
  let result = $state<SessionResult | null>(null);
  let newRecord = $state(false);
  /** tecla do Fever: Espaço, ou Enter quando o Espaço é o bumbo (bateria) */
  let feverLabel = $state('ESPAÇO');

  const song = SONGS.find((s) => s.id === songId)!;
  const character = $derived(characterById(settings.character));
  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let session: GameSession | null = null;
  let keyboard: KeyboardInput | null = null;
  let feverSfx: AudioBuffer | null = null;

  let sfxCache: SynthSfx | null = null;

  /** onde os modos 3D criam o próprio canvas */
  let modeHost: HTMLDivElement;
  let view: GameRenderer | null = null;

  function control(k: ControlKey) {
    if (k === 'fever') {
      session?.activateFever(); // efeitos saem no ticker (vale também para o autoplay)
    } else if (k === 'restart') onRetry();
    else if (phase === 'playing') pause();
    else if (phase === 'paused') resume();
  }

  function pause() {
    session?.pause();
    phase = 'paused';
  }
  function resume() {
    session?.resume();
    phase = 'playing';
  }

  async function begin() {
    if (phase !== 'ready' || !session) return;
    const audio = getAudio();
    await audio.unlock();
    keyboard?.attach();
    session.start();
    phase = 'playing';
  }

  function onKey(e: KeyboardEvent) {
    if (phase === 'ready' && !e.repeat) {
      e.preventDefault();
      if (e.code === 'Escape') onExit();
      else void begin();
    } else if (phase === 'results' || phase === 'failed') {
      if (e.code === 'Enter' || e.code === 'Escape') onExit();
      else if (e.code === 'Backquote') onRetry();
    } else if (phase === 'paused' && e.code === 'Enter') resume();
  }

  onMount(() => {
    let disposed = false;
    let app: Application | null = null;

    const onVisibility = () => {
      if (document.hidden && phase === 'playing') pause();
    };
    document.addEventListener('visibilitychange', onVisibility);

    (async () => {
      try {
        const audio = getAudio();
        sfxCache ??= createSynthSfx(audio.ctx);
        audio.load('/assets/sfx/fever').then(
          (b) => (feverSfx = b),
          () => {},
        );
        const [chart, music] = await Promise.all([
          chartData ?? loadChart(songId, chartKey),
          audio.load(song.audio),
        ]);
        if (disposed) return;

        const compiled = compileChart(chart);
        const cutinTex = await Assets.load<Texture>('/assets/fx/kita-fever.webp').catch(
          () => undefined,
        );
        app = new Application();
        await app.init({
          canvas,
          resizeTo: host,
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          resolution: Math.min(2, window.devicePixelRatio || 1),
        });
        if (disposed) {
          app.destroy();
          return;
        }

        // chart de bateria (Nijika): 5 lanes, a última é o bumbo no Espaço
        const drums = compiled.lanes === 5;
        // chart de baixo (Ryo): ghost notes no Groove Zone, pontuadas pela sessão
        const bass = compiled.source.instrument === 'bass';
        const ghosts = bass ? ghostNotes(compiled) : [];
        session = new GameSession({
          chart: compiled,
          audio,
          music,
          sfx: sfxCache,
          settings,
          buffs: character.buffs,
          laneSfx: drums ? sfxCache.drums : bass ? sfxCache.bass : undefined,
          ghosts,
        });
        session.onFinish = (r) => {
          result = r;
          // recorde só de partida de verdade (sem autoplay, sem playtest do editor)
          if (!r.autoplay && !chartData)
            newRecord = saveRecord(songId, chartKey, {
              score: r.score + r.bonus,
              accuracy: r.accuracy,
              rank: r.rank as Rank,
              fullCombo: r.fullCombo,
              allPerfect: r.allPerfect,
              character: settings.character,
              date: new Date().toISOString().slice(0, 10),
            });
          phase = 'results';
          keyboard?.detach();
        };
        session.onFail = (reason) => {
          failReason = reason;
          phase = 'failed';
          keyboard?.detach();
        };
        keyboard = new KeyboardInput(
          drums ? [...settings.keybinds, 'Space'] : settings.keybinds,
          control,
        );
        feverLabel = keyboard.feverKey === 'Space' ? 'ESPAÇO' : keyboard.feverKey.toUpperCase();
        const keyLabels = settings.keybinds.map((k) => k.replace(/^Key|^Digit/, ''));
        if (drums) keyLabels.push('ESPAÇO');
        let pf: GameRenderer;
        if (drums) {
          // modo da Nijika: bateria (carregado sob demanda, como o da Bocchi)
          const { NijikaKit } = await import('$render/modes/nijika/kit');
          if (disposed) return;
          app.stage.visible = false; // o Pixi fica só como relógio de frames
          pf = new NijikaKit(modeHost, compiled, {
            scrollTimeMs: settings.scrollTimeMs,
            theme: character.color,
            keyLabels,
            feverKey: feverLabel,
          });
        } else if (bass) {
          // modo da Ryo: baixo, cordas em pé (carregado sob demanda)
          const { RyoBass } = await import('$render/modes/ryo/bass');
          if (disposed) return;
          app.stage.visible = false; // o Pixi fica só como relógio de frames
          pf = new RyoBass(modeHost, compiled, {
            scrollTimeMs: settings.scrollTimeMs,
            theme: character.color,
            keyLabels,
            feverKey: feverLabel,
            ghosts,
          });
        } else if (character.id === 'bocchi' && settings.bocchi3d) {
          // modo da Bocchi: Three.js só é baixado quando ela joga
          const { BocchiStage } = await import('$render/modes/bocchi/stage');
          if (disposed) return;
          app.stage.visible = false; // o Pixi fica só como relógio de frames
          pf = new BocchiStage(modeHost, compiled, {
            scrollTimeMs: settings.scrollTimeMs,
            theme: character.color,
            keyLabels,
            band: CHARACTERS.filter((c) => c.id !== character.id).map((c) => ({
              id: c.id,
              sprite: c.sprite,
            })),
          });
        } else
          pf = new Playfield(app, compiled, {
            scrollTimeMs: settings.scrollTimeMs,
            goodWindow: DEFAULT_WINDOWS.good,
            theme: character.color,
            cutin: cutinTex,
            perspective: settings.perspective,
            keyLabels,
          });
        view = pf;
        dbg.total = compiled.judgeCount;
        dbg.latency = Math.round(audio.outputLatencyMs);

        let lastFeverUntil = -Infinity;
        const freq = new Uint8Array(audio.analyser.frequencyBinCount);
        let hudAcc = 0;
        let fpsAcc = 0;
        let fpsN = 0;
        const s = session;
        const kb = keyboard;
        app.ticker.add((tk) => {
          pf.anxiety = 1 - s.rules.hp / 100;
          const info = s.frame(performance.now(), kb.drain());
          pf.combo = s.score.combo;
          pf.fever = s.rules.isFever(info.time);
          // graves da música (≈20–130 Hz) fazem as bordas da pista pulsarem
          audio.analyser.getByteFrequencyData(freq);
          const bass = (freq[1]! + freq[2]! + freq[3]! + freq[4]! + freq[5]!) / (5 * 255);
          pf.energy = Math.max(bass * bass, pf.energy * 0.9);
          if (s.rules.feverUntil !== lastFeverUntil) {
            lastFeverUntil = s.rules.feverUntil;
            pf.triggerCutin();
            if (feverSfx) audio.playSfx(feverSfx);
          }
          pf.update(info.time, s.judge.state, info.events, (lane) =>
            settings.autoplay ? s.judge.isHolding(lane) : kb.isDown(lane),
          );
          const dt = tk.deltaMS / 1000;
          hudAcc += dt;
          fpsAcc += dt;
          fpsN++;
          if (hudAcc >= 1 / 30) {
            hudAcc = 0;
            hud.score = s.score.score;
            hud.bonus = Math.round(s.rules.bonus);
            hud.acc = Math.round(s.score.accuracy * 10000) / 100;
            hud.countdown = Math.ceil(s.countdown);
            hud.hp = s.rules.hp;
            hud.fever = s.rules.fever;
            hud.feverOn = s.rules.isFever(info.time);
            if (settings.showDebug) {
              dbg.time = info.time;
              dbg.drift = Math.round(s.clock.lastDrift * 10000) / 10;
              dbg.mean = Math.round(s.offsets.meanMs * 10) / 10;
              dbg.ur = Math.round(s.offsets.unstableRate);
              dbg.judged = s.score.judged;
            }
          }
          if (fpsAcc >= 0.5) {
            dbg.fps = Math.round(fpsN / fpsAcc);
            fpsAcc = 0;
            fpsN = 0;
          }
        });
        phase = 'ready';
      } catch (err) {
        console.error(err);
        errorMsg = err instanceof Error ? err.message : String(err);
        phase = 'error';
      }
    })();

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      session?.stop();
      keyboard?.detach();
      view?.destroy();
      app?.destroy({ removeView: false }, { children: true });
    };
  });

  const fmtScore = (n: number) => n.toString().padStart(7, '0');
</script>

<svelte:window onkeydown={onKey} />

<div class="game" style={`--bg: url(${character.bgBlur}); --theme: ${cssColor(character.color)}`}>
  <div class="backdrop"></div>
  <div class="stage" bind:this={host}><canvas bind:this={canvas}></canvas></div>
  <div class="stage" bind:this={modeHost}></div>

  {#if phase === 'playing' || phase === 'paused'}
    <div class="hud">
      <div class="score">{fmtScore(hud.score + hud.bonus)}</div>
      <div class="acc">{hud.acc.toFixed(2)}%</div>
      {#if settings.autoplay}<div class="auto">AUTOPLAY</div>{/if}
      {#if settings.suddenDeath}<div class="auto">SUDDEN DEATH</div>{/if}
    </div>
    <div class="bars">
      {#if character.id === 'bocchi'}
        <!-- a Bocchi não tem HP: tem ansiedade (o mesmo valor, ao contrário) -->
        <div class="bar anx" class:low={hud.hp < 25}>
          <i style={`width:${100 - hud.hp}%`}></i><span>ANSIEDADE</span>
        </div>
      {:else}
        <div class="bar hp" class:low={hud.hp < 25}>
          <i style={`width:${hud.hp}%`}></i><span>HP</span>
        </div>
      {/if}
      <div class="bar fv" class:ready={hud.fever >= 100}>
        <i style={`width:${hud.feverOn ? 100 : hud.fever}%`}></i>
        <span>{hud.feverOn ? 'FEVER!' : hud.fever >= 100 ? `${feverLabel}!` : 'FEVER'}</span>
      </div>
    </div>
    {#if phase === 'playing' && hud.countdown > 0}
      <div class="center countdown">{hud.countdown}</div>
    {/if}
  {/if}

  {#if settings.showDebug && phase !== 'loading' && phase !== 'error'}
    <div class="debug">
      <div>{dbg.fps} fps</div>
      <div>t {dbg.time.toFixed(3)} s</div>
      <div>drift {dbg.drift} ms</div>
      <div>latência saída {dbg.latency} ms</div>
      <div>offset médio {dbg.mean} ms</div>
      <div>UR {dbg.ur}</div>
      <div>{dbg.judged}/{dbg.total}</div>
    </div>
  {/if}

  {#if phase === 'loading'}
    <div class="center"><p>Carregando…</p></div>
  {:else if phase === 'error'}
    <div class="center panel">
      <h2>Erro</h2>
      <p>{errorMsg}</p>
      <button onclick={onExit}>Voltar</button>
    </div>
  {:else if phase === 'ready'}
    <button class="center panel start" onclick={begin}>
      <img src={song.cover} alt="" width="160" height="160" />
      <h2>{song.title}</h2>
      <p>Pressione qualquer tecla para começar</p>
      <small>{character.name} · {character.perk}</small>
      <small>
        {feverLabel === 'ESPAÇO'
          ? 'Espaço ativa o Fever'
          : `Espaço = bumbo · ${feverLabel} ativa o Fever`} · Esc volta
      </small>
    </button>
  {:else if phase === 'paused'}
    <div class="center panel">
      <h2>PAUSA</h2>
      <label class="vol">
        Volume geral <b>{Math.round(settings.volume.master * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.master} />
      </label>
      <label class="vol">
        Música <b>{Math.round(settings.volume.music * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.music} />
      </label>
      <label class="vol">
        Efeitos <b>{Math.round(settings.volume.sfx * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.sfx} />
      </label>
      <button onclick={resume}>Continuar (Enter / Esc)</button>
      <button onclick={onRetry}>Reiniciar (`)</button>
      <button onclick={onExit}>Sair</button>
    </div>
  {:else if phase === 'failed'}
    <div class="center panel">
      <h2 class="failed">FAILED</h2>
      <p>{failReason}</p>
      <div class="row">
        <button onclick={onRetry}>Tentar de novo (`)</button>
        <button onclick={onExit}>Desistir (Enter)</button>
      </div>
    </div>
  {:else if phase === 'results' && result}
    <div class="center panel results">
      <div class="rank">{result.rank}</div>
      <div class="big">{fmtScore(result.score + result.bonus)}</div>
      {#if result.bonus}
        <small>{fmtScore(result.score)} + {result.bonus} de bônus</small>
      {/if}
      <div>{(result.accuracy * 100).toFixed(2)}% · combo máx. {result.maxCombo}</div>
      <div class="badges">
        {#if result.allPerfect}<span>ALL PERFECT</span>{:else if result.fullCombo}<span>
            FULL COMBO
          </span>{/if}
        {#if result.autoplay}<span class="dim">AUTOPLAY</span>{/if}
        {#if newRecord}<span>NOVO RECORDE!</span>{/if}
      </div>
      <table>
        <tbody>
          <tr><td class="k">KESSOKU</td><td>{result.counts.kessoku}</td></tr>
          <tr><td class="p">PERFECT</td><td>{result.counts.perfect}</td></tr>
          <tr><td class="g">GREAT</td><td>{result.counts.great}</td></tr>
          <tr><td class="o">GOOD</td><td>{result.counts.good}</td></tr>
          <tr><td class="m">MISS</td><td>{result.counts.miss}</td></tr>
        </tbody>
      </table>
      <small>
        offset médio {result.meanOffsetMs.toFixed(1)} ms ({Math.abs(result.meanOffsetMs) < 3
          ? 'centrado'
          : result.meanOffsetMs < 0
            ? 'adiantado'
            : 'atrasado'}) · UR
        {Math.round(result.unstableRate)}
      </small>
      <div class="row">
        <button onclick={onRetry}>De novo (`)</button>
        <button onclick={onExit}>Voltar (Enter)</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .game {
    position: relative;
    height: 100%;
    overflow: hidden;
  }
  /* fundo já desfocado no build (bg-blur.webp): filtro CSS de tela cheia travava o Fever */
  .backdrop {
    position: absolute;
    inset: 0;
    background: var(--bg) center / cover;
  }
  .stage {
    position: absolute;
    inset: 0;
  }
  .stage canvas {
    display: block;
  }
  .hud {
    position: absolute;
    top: 16px;
    right: 24px;
    text-align: right;
    font-family: var(--font-display);
    pointer-events: none;
  }
  .score {
    font-size: clamp(1.4rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: 0.08em;
    font-variant-numeric: tabular-nums;
  }
  .acc {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .auto {
    color: var(--theme);
    font-size: 0.8rem;
    letter-spacing: 0.2em;
  }
  .bars {
    position: absolute;
    right: 24px;
    top: 110px;
    width: min(220px, 30vw);
    display: flex;
    flex-direction: column;
    gap: 6px;
    pointer-events: none;
  }
  .bar {
    position: relative;
    height: 14px;
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
  }
  .bar i {
    position: absolute;
    inset: 0 auto 0 0;
    background: #7be38a;
    transition: width 0.15s;
  }
  .bar.low i {
    background: #ff4d6a;
  }
  .anx i {
    background: linear-gradient(90deg, #9b6cff, #ff4d6a);
  }
  .anx.low i {
    animation: pulse 0.3s infinite alternate;
  }
  .fv i {
    background: var(--theme);
  }
  .fv.ready i {
    animation: pulse 0.5s infinite alternate;
    will-change: opacity;
  }
  .bar span {
    position: absolute;
    right: 8px;
    font: 700 10px/14px var(--font-display);
    letter-spacing: 0.15em;
  }
  @keyframes pulse {
    to {
      opacity: 0.55;
    }
  }
  .debug {
    position: absolute;
    left: 12px;
    top: 12px;
    font:
      12px/1.5 ui-monospace,
      monospace;
    color: #b8f5c8;
    background: rgba(0, 0, 0, 0.55);
    padding: 8px 10px;
    border-radius: 6px;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
  }
  .center {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    text-align: center;
  }
  .panel {
    background: rgba(13, 10, 18, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 16px;
    padding: 24px 32px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
    min-width: min(360px, calc(100vw - 32px));
    color: var(--fg);
    font: inherit;
  }
  .start {
    cursor: pointer;
  }
  .countdown {
    font-family: var(--font-display);
    font-size: 5rem;
    font-weight: 900;
    color: var(--theme);
    pointer-events: none;
  }
  .start img {
    border-radius: 12px;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    letter-spacing: 0.1em;
  }
  .vol {
    display: flex;
    flex-direction: column;
    width: 100%;
    font-size: 0.85rem;
    text-align: left;
  }
  .vol input {
    accent-color: var(--theme);
  }
  .failed {
    color: #ff4d6a;
    font-size: 2.4rem;
  }
  p {
    margin: 0;
  }
  small {
    color: var(--muted);
  }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .panel > button,
  .row button {
    padding: 10px 18px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(255, 255, 255, 0.06);
    min-width: 200px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .row button {
    min-width: 0;
  }
  .rank {
    font-family: var(--font-display);
    font-size: 4rem;
    font-weight: 900;
    color: var(--theme);
    line-height: 1;
  }
  .big {
    font-family: var(--font-display);
    font-size: 2rem;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }
  .badges {
    display: flex;
    gap: 8px;
    font-family: var(--font-display);
    font-size: 0.8rem;
    color: #ffd84d;
  }
  .badges .dim {
    color: var(--muted);
  }
  table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  td {
    padding: 2px 12px;
    text-align: right;
  }
  td:first-child {
    text-align: left;
    font-family: var(--font-display);
    font-size: 0.8rem;
  }
  .k {
    color: #ffd84d;
  }
  .p {
    color: #ff8fc4;
  }
  .g {
    color: #6cd4ff;
  }
  .o {
    color: #8cf08c;
  }
  .m {
    color: #ff4d6a;
  }
</style>
