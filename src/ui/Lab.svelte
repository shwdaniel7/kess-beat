<script lang="ts">
  import { SONGS, chartsFor } from '$content/songs';
  import { CHARACTERS, characterById, cssColor } from '$content/characters';
  import { getAudio } from '$core/audio/engine';
  import type { Settings } from '$core/settings';

  let {
    settings = $bindable(),
    onPlay,
    onCalibrate,
    onEdit,
  }: {
    settings: Settings;
    onPlay: (song: string, chart: string) => void;
    onCalibrate: () => void;
    onEdit: (song: string, chart: string) => void;
  } = $props();

  let selSong = $state(SONGS[0]!.id);
  let selChart = $state(chartsFor(SONGS[0]!.id)[0]?.key ?? '');
  let rebinding = $state<number | null>(null);

  const charts = $derived(chartsFor(selSong));
  const current = $derived(charts.find((c) => c.key === selChart));

  function pickSong(id: string) {
    selSong = id;
    const list = chartsFor(id);
    if (!list.some((c) => c.key === selChart)) selChart = list[0]?.key ?? '';
  }

  function onKey(e: KeyboardEvent) {
    if (rebinding !== null) {
      e.preventDefault();
      if (e.code !== 'Escape') settings.keybinds[rebinding] = e.code;
      rebinding = null;
      return;
    }
    if (e.code === 'Enter' && selChart) onPlay(selSong, selChart);
  }

  const keyLabel = (code: string) => code.replace(/^Key|^Digit/, '');
  const char = $derived(characterById(settings.character));

  // só uma fala por vez: a nova corta a anterior, e cliques rápidos só tocam a última
  let voice: AudioBufferSourceNode | null = null;
  let voiceReq = 0;
  async function pickChar(id: string) {
    settings.character = id;
    const req = ++voiceReq;
    const audio = getAudio();
    voice?.stop();
    voice = null;
    await audio.unlock();
    const buf = await audio.load(characterById(id).voice).catch(() => null);
    if (buf && req === voiceReq) voice = audio.playSfx(buf);
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="lab" style={`--theme: ${cssColor(char.color)}`}>
  <header>
    <h1>KESSOKU BEAT <span>2.0</span></h1>
    <p>Laboratório da engine · Fase 2</p>
  </header>

  <section class="chars">
    {#each CHARACTERS as c (c.id)}
      <button
        class="char"
        class:active={c.id === settings.character}
        style={`--c: ${cssColor(c.color)}`}
        onclick={() => pickChar(c.id)}
      >
        <img src={c.sprite} alt="" />
        <div>
          <strong>{c.name}</strong>
          <small>{c.role}</small>
          <small class="perk">{c.perk}</small>
        </div>
      </button>
    {/each}
  </section>

  <section class="songs">
    {#each SONGS as s (s.id)}
      {@const list = chartsFor(s.id)}
      <button class="song" class:active={s.id === selSong} onclick={() => pickSong(s.id)}>
        <img src={s.thumb} alt="" width="56" height="56" />
        <div class="meta">
          <strong>{s.title}</strong>
          <small>{s.artist} · {list[0]?.bpm ?? '?'} BPM</small>
        </div>
      </button>
    {/each}
  </section>

  <section class="detail">
    <div class="charts">
      {#each charts as c (c.key)}
        <button class="chip" class:active={c.key === selChart} onclick={() => (selChart = c.key)}>
          <b>{c.name}</b> <span>Lv {c.level}</span>
          <small>{c.notes} notas · {c.holds} holds</small>
        </button>
      {/each}
    </div>
    {#if current?.warning}
      <p class="warn">⚠ {current.warning}</p>
    {/if}
    <button class="play" disabled={!selChart} onclick={() => onPlay(selSong, selChart)}>
      JOGAR <small>(Enter)</small>
    </button>
    {#if import.meta.env.DEV}
      <button class="key" disabled={!selChart} onclick={() => onEdit(selSong, selChart)}>
        Editar este chart
      </button>
    {/if}

    <div class="opts">
      <h2>Opções</h2>
      <button class="key" onclick={onCalibrate}>Calibrar áudio e input…</button>
      <label>
        Velocidade (tempo de queda): <b>{settings.scrollTimeMs} ms</b>
        <input type="range" min="350" max="2000" step="25" bind:value={settings.scrollTimeMs} />
      </label>
      <label>
        Offset de áudio: <b>{settings.audioOffsetMs} ms</b>
        <input type="range" min="-200" max="400" step="1" bind:value={settings.audioOffsetMs} />
        <small>Aumente se as notas parecem chegar antes do som (ex.: fone Bluetooth).</small>
      </label>
      <label>
        Offset de input: <b>{settings.inputOffsetMs} ms</b>
        <input type="range" min="-100" max="150" step="1" bind:value={settings.inputOffsetMs} />
        <small>Aumente se seus acertos caem sempre "LATE".</small>
      </label>
      <label>
        Volume geral: <b>{Math.round(settings.volume.master * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.master} />
        <small>Também dá para mudar no jogo, na pausa (Esc).</small>
      </label>
      <label>
        Volume música: <b>{Math.round(settings.volume.music * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.music} />
      </label>
      <label>
        Volume efeitos: <b>{Math.round(settings.volume.sfx * 100)}%</b>
        <input type="range" min="0" max="1" step="0.01" bind:value={settings.volume.sfx} />
      </label>
      <div class="checks">
        <label><input type="checkbox" bind:checked={settings.hitSound} /> Som de acerto</label>
        <label>
          <input type="checkbox" bind:checked={settings.assistTick} /> Clique de assistência
        </label>
        <label><input type="checkbox" bind:checked={settings.autoplay} /> Autoplay</label>
        <label>
          <input type="checkbox" bind:checked={settings.suddenDeath} /> Sudden Death
        </label>
        <label><input type="checkbox" bind:checked={settings.showDebug} /> Painel de debug</label>
        <label>
          <input type="checkbox" bind:checked={settings.perspective} /> Pista em perspectiva
        </label>
      </div>
      <div class="keys">
        Teclas:
        {#each settings.keybinds as code, i (i)}
          <button class="key" class:wait={rebinding === i} onclick={() => (rebinding = i)}>
            {rebinding === i ? '…' : keyLabel(code)}
          </button>
        {/each}
      </div>
      <p class="hint">No jogo: Espaço = Fever · Esc pausa · ` (crase) reinicia</p>
    </div>
  </section>
</div>

<style>
  .lab {
    height: 100%;
    overflow: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    gap: 16px 24px;
    padding: 24px;
    max-width: 1200px;
    margin: 0 auto;
  }
  header {
    grid-column: 1 / -1;
  }
  h1 {
    margin: 0;
    font-family: var(--font-display);
    letter-spacing: 0.12em;
  }
  h1 span {
    color: var(--theme);
  }
  header p {
    margin: 4px 0 0;
    color: var(--muted);
  }
  .chars {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 8px;
  }
  .char {
    display: flex;
    gap: 10px;
    align-items: center;
    text-align: left;
    padding: 6px 10px 6px 6px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .char.active {
    border-color: var(--c);
    background: color-mix(in srgb, var(--c) 14%, transparent);
  }
  .char img {
    width: 48px;
    height: 64px;
    object-fit: cover;
    object-position: top;
    border-radius: 6px;
    flex: none;
  }
  .char div {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .char .perk {
    color: var(--c);
    font-size: 0.75rem;
  }
  .songs {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .song {
    display: flex;
    gap: 12px;
    align-items: center;
    text-align: left;
    padding: 8px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .song.active {
    border-color: var(--theme);
    background: rgba(232, 108, 166, 0.12);
  }
  .song img {
    border-radius: 6px;
    flex: none;
  }
  .meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .meta strong {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  small {
    color: var(--muted);
  }
  .detail {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .charts {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .chip {
    display: flex;
    flex-direction: column;
    padding: 10px 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.1);
    text-align: left;
  }
  .chip.active {
    border-color: var(--theme);
  }
  .chip span {
    color: var(--theme);
  }
  .warn {
    margin: 0;
    color: #ffb36b;
    font-size: 0.85rem;
  }
  .play {
    padding: 14px;
    border-radius: 12px;
    border: none;
    background: var(--theme);
    color: #1a0b12;
    font-family: var(--font-display);
    font-weight: 900;
    letter-spacing: 0.2em;
    font-size: 1.1rem;
  }
  .play small {
    color: #3a1a28;
    letter-spacing: 0;
  }
  .play:disabled {
    opacity: 0.4;
  }
  .opts {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.03);
  }
  .opts h2 {
    margin: 0;
    font-size: 1rem;
    font-family: var(--font-display);
    letter-spacing: 0.1em;
  }
  .opts label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 0.9rem;
  }
  .checks {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .checks label {
    flex-direction: row;
    gap: 6px;
    align-items: center;
  }
  input[type='range'] {
    accent-color: var(--theme);
  }
  .keys {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .key {
    min-width: 40px;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.15);
    font-family: var(--font-display);
  }
  .key.wait {
    border-color: var(--theme);
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 0.8rem;
  }
  @media (max-width: 760px) {
    .lab {
      grid-template-columns: 1fr;
      padding: 16px;
    }
  }
</style>
