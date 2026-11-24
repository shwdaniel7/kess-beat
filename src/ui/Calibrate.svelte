<script lang="ts">
  import { onMount } from 'svelte';
  import { getAudio } from '$core/audio/engine';
  import { createSynthSfx } from '$core/audio/synth';
  import { tapOffset } from '$core/calibration';
  import { KeyboardInput } from '$core/input/keyboard';
  import type { Settings } from '$core/settings';
  import { SongClock, audioContextSource } from '$core/time/clock';

  let { settings = $bindable(), onExit }: { settings: Settings; onExit: () => void } = $props();

  const PERIOD = 0.5; // 120 BPM
  const TAPS = 16;

  let started = $state(false);
  let step = $state<'audio' | 'input'>('audio');
  let flash = $state(0);
  let pos = $state(0);
  let taps = $state<number[]>([]);
  const result = $derived(tapOffset(taps, PERIOD, TAPS));

  let clock: SongClock | null = null;
  let keyboard: KeyboardInput | null = null;
  let raf = 0;

  async function start() {
    const audio = getAudio();
    await audio.unlock();
    const sfx = createSynthSfx(audio.ctx);
    const c = new SongClock(audioContextSource(audio.ctx));
    const zero = audio.ctx.currentTime + 0.3;
    c.start(zero);
    clock = c;
    keyboard = new KeyboardInput(settings.keybinds, (k) => k === 'pause' && onExit());
    keyboard.attach();
    started = true;

    let next = 0;
    const loop = () => {
      c.sample();
      // agenda os tiques com ~200 ms de antecedência
      while (zero + next * PERIOD < audio.ctx.currentTime + 0.2) {
        audio.playSfx(next % 4 === 0 ? sfx.tickAccent : sfx.tick, zero + next * PERIOD);
        next++;
      }
      const v = c.now() - settings.audioOffsetMs / 1000;
      const phase = (((v % PERIOD) + PERIOD) % PERIOD) / PERIOD;
      flash = v >= 0 ? Math.exp(-phase * 10) : 0;
      pos = v >= 0 ? (v % (PERIOD * 4)) / (PERIOD * 4) : 0;

      for (const e of keyboard!.drain()) {
        if (!e.down || step !== 'input' || taps.length >= TAPS) continue;
        const t = c.timeAt(e.perfMs) - settings.audioOffsetMs / 1000;
        if (t > 1) taps = [...taps, t]; // ignora os dois primeiros beats
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  function apply() {
    if (result) settings.inputOffsetMs = Math.round(result.offset * 1000);
  }

  onMount(() => () => {
    cancelAnimationFrame(raf);
    keyboard?.detach();
    clock?.pause();
  });

  const keyLabel = (code: string) => code.replace(/^Key|^Digit/, '');
</script>

<svelte:window onkeydown={(e) => !started && e.code === 'Escape' && onExit()} />

<div class="cal">
  <h1>Calibração</h1>

  {#if !started}
    <p>Use o fone/caixa de som com que você vai jogar. Um metrônomo vai tocar a 120 BPM.</p>
    <button class="primary" onclick={start}>Começar</button>
    <button onclick={onExit}>Voltar</button>
  {:else}
    <div class="tabs">
      <button class:active={step === 'audio'} onclick={() => (step = 'audio')}>1 · Áudio</button>
      <button class:active={step === 'input'} onclick={() => ((step = 'input'), (taps = []))}>
        2 · Input
      </button>
    </div>

    <div class="beat">
      <div
        class="dot"
        style={`opacity:${0.15 + 0.85 * flash}; transform:scale(${1 + 0.4 * flash})`}
      ></div>
      <div class="bar">
        {#each [0, 1, 2, 3] as i (i)}<span style={`left:${i * 25}%`}></span>{/each}
        <div class="cursor" style={`left:${pos * 100}%`}></div>
      </div>
    </div>

    {#if step === 'audio'}
      <p>
        Ajuste até o círculo piscar <b>junto</b> com o clique (e o cursor passar nas marcas no clique).
        Só precisa mudar se estiver usando fone Bluetooth ou som atrasado.
      </p>
      <label>
        Offset de áudio: <b>{settings.audioOffsetMs} ms</b>
        <input type="range" min="-200" max="400" step="1" bind:value={settings.audioOffsetMs} />
      </label>
      <button class="primary" onclick={() => ((step = 'input'), (taps = []))}>Próximo</button>
    {:else}
      <p>
        Aperte qualquer tecla do jogo ({settings.keybinds.map(keyLabel).join(' ')}) no ritmo do
        clique,
        {TAPS} vezes. Ouça o som — não olhe para o círculo.
      </p>
      <div class="progress"><div style={`width:${(taps.length / TAPS) * 100}%`}></div></div>
      {#if result}
        <p class="result">
          Você acerta em média <b>{Math.abs(Math.round(result.offset * 1000))} ms</b>
          {result.offset < 0 ? 'adiantado' : 'atrasado'} (variação ±{Math.round(
            result.spread * 1000,
          )} ms).
        </p>
        {#if result.spread > 0.06}
          <p class="warn">Toques muito irregulares para calibrar com segurança — refaça.</p>
        {/if}
        <div class="row">
          {#if result.spread <= 0.06}
            <button class="primary" onclick={() => (apply(), onExit())}>
              Aplicar ({Math.round(result.offset * 1000)} ms) e voltar
            </button>
          {/if}
          <button onclick={() => (taps = [])}>Refazer</button>
        </div>
      {:else}
        <p class="muted">
          {taps.length}/{TAPS} · offset de input atual: {settings.inputOffsetMs} ms
        </p>
      {/if}
    {/if}
    <button onclick={onExit}>Voltar (Esc)</button>
  {/if}
</div>

<style>
  .cal {
    max-width: 560px;
    margin: 0 auto;
    padding: 24px 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  h1 {
    margin: 0;
    font-family: var(--font-display);
    letter-spacing: 0.1em;
  }
  p {
    margin: 0;
  }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    padding: 10px 16px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: rgba(255, 255, 255, 0.06);
  }
  .primary {
    background: var(--theme);
    color: #1a0b12;
    border: none;
    font-weight: 600;
  }
  .tabs,
  .row {
    display: flex;
    gap: 8px;
  }
  .tabs .active {
    border-color: var(--theme);
  }
  .beat {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    padding: 20px 0;
  }
  .dot {
    width: 90px;
    height: 90px;
    border-radius: 50%;
    background: var(--theme);
  }
  .bar {
    position: relative;
    width: 100%;
    height: 6px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 3px;
  }
  .bar span {
    position: absolute;
    top: -6px;
    width: 2px;
    height: 18px;
    background: rgba(255, 255, 255, 0.5);
  }
  .cursor {
    position: absolute;
    top: -9px;
    width: 4px;
    height: 24px;
    margin-left: -2px;
    background: var(--theme);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  input[type='range'] {
    accent-color: var(--theme);
  }
  .progress {
    height: 8px;
    background: rgba(255, 255, 255, 0.1);
    border-radius: 4px;
    overflow: hidden;
  }
  .progress div {
    height: 100%;
    background: var(--theme);
  }
  .muted {
    color: var(--muted);
  }
  .warn {
    color: #ffb36b;
  }
</style>
