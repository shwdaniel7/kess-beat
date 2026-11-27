<script lang="ts">
  import { onMount } from 'svelte';
  import { Application } from 'pixi.js';
  import { SONGS, overrideChart } from '$content/songs';
  import { getAudio, type MusicHandle } from '$core/audio/engine';
  import { createSynthSfx } from '$core/audio/synth';
  import { compileChart, type CompiledChart } from '$core/chart/compile';
  import type { ChartV2 } from '$core/chart/types';
  import { validateChart } from '$core/chart/validate';
  import { DEFAULT_WINDOWS } from '$core/judge/judge';
  import { SongClock, audioContextSource } from '$core/time/clock';
  import { Playfield } from '$render/playfield';

  let {
    songId,
    chartKey,
    chart = $bindable(),
    time = $bindable(0),
    onExit,
    onPlaytest,
  }: {
    songId: string;
    chartKey: string;
    chart: ChartV2;
    time: number;
    onExit: () => void;
    onPlaytest: (from: number) => void;
  } = $props();

  const song = SONGS.find((s) => s.id === songId)!;
  let div = $state(4);
  let playing = $state(false);
  let dirty = $state(false);
  let msg = $state('');
  let beatLabel = $state('0');

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let compiled: CompiledChart = compileChart(chart);
  let pf: Playfield | null = null;
  let noteState = new Uint8Array(compiled.notes.length);
  const history: string[] = [];

  const audio = getAudio();
  const sfx = createSynthSfx(audio.ctx);
  const clock = new SongClock(audioContextSource(audio.ctx));
  let music: AudioBuffer | null = null;
  let handle: MusicHandle | null = null;
  let tickIdx = 0;

  const offset = () => chart.offsetMs / 1000;
  const beatAt = (t: number) => compiled.timing.secToBeat(t - offset());
  const timeAt = (b: number) => offset() + compiled.timing.beatToSec(b);
  const snap = (b: number) => Math.round(b * div) / div;

  function flash(text: string) {
    msg = text;
    setTimeout(() => msg === text && (msg = ''), 2500);
  }

  /** Aplica uma edição; desfaz se o chart ficar inválido. */
  function edit(mutate: (notes: ChartV2['notes']) => void) {
    const before = JSON.stringify(chart.notes);
    mutate(chart.notes);
    try {
      validateChart(chart);
    } catch (e) {
      chart.notes = JSON.parse(before);
      flash(e instanceof Error ? (e.message.split('\n')[1] ?? e.message) : 'edição inválida');
      return;
    }
    chart.notes.sort((a, b) => a.beat - b.beat || a.lane - b.lane);
    history.push(before);
    if (history.length > 200) history.shift();
    dirty = true;
    refresh();
  }

  function refresh() {
    compiled = compileChart(chart);
    noteState = new Uint8Array(compiled.notes.length);
    pf?.setChart(compiled);
  }

  // solo: S no início, S no fim (substitui o anterior); Shift+S apaga
  let soloStart = $state<number | null>(null);
  function markSolo(clear: boolean) {
    if (clear) {
      delete chart.sections;
      soloStart = null;
      dirty = true;
      return flash('Solo removido (o jogo usa o trecho mais denso)');
    }
    const b = Math.max(0, snap(beatAt(time))); // antes do beat 0 conta como 0
    if (soloStart === null) {
      soloStart = b;
      return flash(`Início do solo no beat ${b} — aperte S de novo no fim`);
    }
    const [beat, endBeat] = [Math.min(soloStart, b), Math.max(soloStart, b)];
    soloStart = null;
    if (endBeat <= beat) return flash('O solo precisa ter duração');
    chart.sections = [{ kind: 'solo', beat, endBeat }];
    dirty = true;
    flash(`Solo: beat ${beat} → ${endBeat}`);
  }
  const soloInfo = $derived(chart.sections?.[0]);

  function undo() {
    const prev = history.pop();
    if (!prev) return;
    chart.notes = JSON.parse(prev);
    dirty = true;
    refresh();
  }

  function onPointer(e: PointerEvent) {
    if (!pf || playing) return;
    const r = canvas.getBoundingClientRect();
    const hit = pf.pick(e.clientX - r.left, e.clientY - r.top);
    if (!hit) return;
    const b = snap(beatAt(hit.time));
    if (b < 0) return;
    const EPS = 1e-6;
    edit((notes) => {
      const inLane = notes.filter((n) => n.lane === hit.lane);
      const under = inLane.find((n) => b >= n.beat - EPS && b <= n.beat + (n.length ?? 0) + EPS);
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+clique: a nota mais recente de outra lane vira slide terminando aqui
        const head = notes
          .filter((n) => n.lane !== hit.lane && n.beat < b - EPS)
          .sort((x, y) => x.beat - y.beat)
          .at(-1);
        if (head) {
          head.length = b - head.beat;
          head.slideTo = hit.lane;
          if (head.bend !== undefined && head.bend >= head.length) delete head.bend;
        }
      } else if (e.shiftKey) {
        // Shift+clique: estica (ou encurta) o hold da última nota antes deste ponto
        const head = inLane.filter((n) => n.beat < b - EPS).at(-1);
        if (head) {
          head.length = b - head.beat;
          if (head.bend !== undefined && head.bend >= head.length) delete head.bend;
        }
      } else if (under) notes.splice(notes.indexOf(under), 1);
      else notes.push({ beat: b, lane: hit.lane });
    });
  }

  /** B: põe/tira um bend no hold que está passando pela posição atual */
  function toggleBend() {
    const cb = snap(beatAt(time));
    const EPS = 1e-6;
    let changed = false;
    edit((notes) => {
      const h = notes
        .filter((n) => (n.length ?? 0) > 0 && cb > n.beat + EPS && cb < n.beat + n.length! - EPS)
        .sort((x, y) => x.beat - y.beat)
        .at(-1);
      if (!h) return;
      if (h.bend !== undefined) delete h.bend;
      else h.bend = cb - h.beat;
      changed = true;
    });
    if (!changed) flash('Posicione o cursor no meio de um hold para pôr o bend');
  }

  function seek(deltaSteps: number) {
    if (playing) return;
    time = Math.max(0, timeAt(snap(beatAt(time)) + deltaSteps / div));
  }

  function togglePlay() {
    if (!music) return;
    if (playing) {
      time = clock.now();
      handle?.stop();
      handle = null;
      clock.pause();
      playing = false;
    } else {
      void audio.unlock();
      handle = audio.playMusic(music, time);
      clock.start(handle.zeroAtCtx);
      tickIdx = compiled.notes.findIndex((n) => n.time >= time);
      if (tickIdx < 0) tickIdx = compiled.notes.length;
      playing = true;
    }
  }

  /** clique em cada nota durante a reprodução, agendado no tempo exato */
  function scheduleTicks() {
    if (!handle) return;
    const horizon = audio.ctx.currentTime + 0.15;
    const notes = compiled.notes;
    while (tickIdx < notes.length) {
      const n = notes[tickIdx]!;
      const at = handle.zeroAtCtx + n.time;
      if (at > horizon) break;
      if (at >= audio.ctx.currentTime && notes[tickIdx - 1]?.time !== n.time)
        audio.playSfx(sfx.tickAccent, at, 0.8);
      tickIdx++;
    }
  }

  async function save() {
    try {
      validateChart(chart);
      const res = await fetch('/__save-chart', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // marcado como editado: o gerador automático não sobrescreve mais este arquivo
        body: JSON.stringify({
          key: chartKey,
          chart: {
            ...chart,
            meta: { ...chart.meta, editedAt: new Date().toISOString().slice(0, 10) },
          },
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      overrideChart(songId, chartKey, $state.snapshot(chart) as ChartV2);
      dirty = false;
      flash(`Salvo em src/content/charts/${songId}/${chartKey}.json`);
    } catch (e) {
      flash(`Erro ao salvar: ${e instanceof Error ? e.message : e} (só funciona no npm run dev)`);
    }
  }

  function exit() {
    if (playing) togglePlay();
    if (dirty && !confirm('Sair sem salvar as mudanças?')) return;
    onExit();
  }

  function playtest() {
    if (playing) togglePlay();
    onPlaytest(Math.max(0, time - 0.05));
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyS') return void (e.preventDefault(), save());
    if (mod && e.code === 'KeyZ') return void (e.preventDefault(), undo());
    if (e.code === 'Space') return void (e.preventDefault(), togglePlay());
    if (e.code === 'ArrowUp') return void (e.preventDefault(), seek(1));
    if (e.code === 'ArrowDown') return void (e.preventDefault(), seek(-1));
    if (e.code === 'PageUp') return void (e.preventDefault(), seek(div * 4));
    if (e.code === 'PageDown') return void (e.preventDefault(), seek(-div * 4));
    if (e.code === 'KeyT') return playtest();
    if (e.code === 'KeyS') return markSolo(e.shiftKey);
    if (e.code === 'KeyB') return toggleBend();
    if (e.code === 'Escape') return exit();
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    seek(e.deltaY < 0 ? 1 : -1);
  }

  onMount(() => {
    let disposed = false;
    const app = new Application();
    (async () => {
      music = await audio.load(song.audio);
      await app.init({
        canvas,
        resizeTo: host,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(2, window.devicePixelRatio || 1),
      });
      if (disposed) return void app.destroy();
      pf = new Playfield(app, compiled, { scrollTimeMs: 2200, goodWindow: DEFAULT_WINDOWS.good });
      app.ticker.add(() => {
        if (playing) {
          clock.sample();
          time = clock.now();
          scheduleTicks();
          if (music && time > music.duration) togglePlay();
        }
        pf!.update(time, noteState, [], () => false);
        beatLabel = beatAt(time).toFixed(2);
      });
    })();
    return () => {
      disposed = true;
      handle?.stop();
      pf?.destroy();
      app.destroy({ removeView: false }, { children: true });
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<div class="editor">
  <div class="bar">
    <strong>{song.title} · {chart.difficulty.name}</strong>
    <label>
      Grade
      <select bind:value={div}>
        <option value={1}>1/1</option>
        <option value={2}>1/2</option>
        <option value={3}>1/3</option>
        <option value={4}>1/4</option>
        <option value={6}>1/6</option>
        <option value={8}>1/8</option>
      </select>
    </label>
    <button onclick={togglePlay}>{playing ? '❚❚ Pausar' : '▶ Tocar'} (Espaço)</button>
    <button onclick={playtest}>Testar daqui (T)</button>
    <button onclick={save} class:dirty>Salvar (Ctrl+S)</button>
    <button onclick={undo}>Desfazer (Ctrl+Z)</button>
    <button onclick={exit}>Voltar (Esc)</button>
    <span class="info">
      {time.toFixed(2)} s · beat {beatLabel} · {chart.notes.length} notas ·
      {soloInfo
        ? `solo ${soloInfo.beat}→${soloInfo.endBeat}`
        : soloStart !== null
          ? `solo desde ${soloStart}…`
          : 'sem solo (S marca)'}
    </span>
  </div>
  <div class="stage" bind:this={host} onwheel={onWheel}>
    <canvas bind:this={canvas} onpointerdown={onPointer}></canvas>
  </div>
  <p class="help">
    Clique: põe/tira nota · Shift+clique: hold da nota anterior até aqui · Roda/↑↓: anda na grade ·
    PgUp/PgDn: 1 compasso · Ctrl+clique: slide até aqui · B: bend no hold sob o cursor · S:
    início/fim do solo (Shift+S apaga)
  </p>
  {#if msg}<div class="msg">{msg}</div>{/if}
</div>

<style>
  .editor {
    height: 100%;
    display: grid;
    grid-template-rows: auto 1fr auto;
    position: relative;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    padding: 8px 12px;
    background: rgba(255, 255, 255, 0.04);
    font-size: 0.85rem;
  }
  button,
  select {
    font: inherit;
    color: inherit;
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 6px;
    padding: 5px 10px;
    cursor: pointer;
  }
  button.dirty {
    border-color: var(--theme);
    color: var(--theme);
  }
  .info {
    margin-left: auto;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .stage {
    position: relative;
    min-height: 0;
  }
  canvas {
    display: block;
    cursor: crosshair;
  }
  .help {
    margin: 0;
    padding: 6px 12px;
    color: var(--muted);
    font-size: 0.8rem;
  }
  .msg {
    position: absolute;
    top: 56px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(13, 10, 18, 0.92);
    border: 1px solid var(--theme);
    padding: 8px 14px;
    border-radius: 8px;
  }
</style>
