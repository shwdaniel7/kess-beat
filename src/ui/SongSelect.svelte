<script lang="ts">
  import { onMount } from 'svelte';
  import { SONGS, chartsFor } from '$content/songs';
  import { CHARACTERS, characterById, cssColor, playVoice } from '$content/characters';
  import { getAudio } from '$core/audio/engine';
  import { loadRecords, recordKey } from '$core/records';
  import type { Settings } from '$core/settings';

  let {
    settings = $bindable(),
    song = $bindable(SONGS[0]!.id),
    chart = $bindable('easy'),
    onPlay,
    onBack,
    onLab,
  }: {
    settings: Settings;
    song?: string;
    chart?: string;
    onPlay: (song: string, chart: string) => void;
    onBack: () => void;
    onLab: () => void;
  } = $props();

  const records = loadRecords();
  // charts "-v1" (convertidos da versão antiga) ficam só no laboratório
  // cada personagem vê os charts do seu instrumento (Nijika bateria, Ryo baixo, as outras guitarra)
  const playable = (id: string) =>
    chartsFor(id, characterById(settings.character).instrument).filter(
      (c) => !c.key.endsWith('-v1'),
    );
  /** mesma dificuldade ao trocar de instrumento: easy ↔ drums-easy ↔ bass-easy */
  const diff = (key: string) => key.replace(/^(drums|bass)-/, '');

  const idx = $derived(
    Math.max(
      0,
      SONGS.findIndex((s) => s.id === song),
    ),
  );
  const cur = $derived(SONGS[idx]!);
  const charts = $derived(playable(song));
  const sel = $derived(
    charts.find((c) => c.key === chart) ??
      charts.find((c) => diff(c.key) === diff(chart)) ??
      charts[0],
  );
  const char = $derived(characterById(settings.character));
  const best = (s: string, c: string) => records[recordKey(s, c)];
  const fmt = (n: number) => n.toLocaleString('pt-BR');

  function moveSong(d: number) {
    song = SONGS[(idx + d + SONGS.length) % SONGS.length]!.id;
  }
  function moveChart(d: number) {
    const i = charts.findIndex((c) => c.key === sel?.key);
    const next = charts[Math.max(0, Math.min(charts.length - 1, i + d))];
    if (next) chart = next.key;
  }
  function pickChar(id: string) {
    settings.character = id;
    void playVoice(id);
  }
  function nextChar() {
    const i = CHARACTERS.findIndex((c) => c.id === settings.character);
    pickChar(CHARACTERS[(i + 1) % CHARACTERS.length]!.id);
  }
  const play = () => sel && onPlay(song, sel.key);

  function onKey(e: KeyboardEvent) {
    const k: Record<string, () => void> = {
      ArrowLeft: () => moveSong(-1),
      ArrowRight: () => moveSong(1),
      ArrowUp: () => moveChart(-1),
      ArrowDown: () => moveChart(1),
      Tab: nextChar,
      Enter: play,
      Escape: onBack,
      KeyO: onLab,
    };
    const f = k[e.code];
    if (!f) return;
    e.preventDefault();
    f();
  }

  // prévia do refrão: espera parar de navegar (300 ms) e troca com fade
  let preview: { stop(): void } | null = null;
  let previewReq = 0;
  $effect(() => {
    const s = cur;
    const req = ++previewReq;
    const timer = setTimeout(async () => {
      const audio = getAudio();
      const buf = await audio.load(s.audio).catch(() => null);
      if (!buf || req !== previewReq) return;
      preview?.stop();
      preview = audio.playLoop(buf, s.previewAt, s.previewAt + 20);
    }, 300);
    return () => clearTimeout(timer);
  });
  onMount(() => () => {
    previewReq++;
    preview?.stop();
  });

  // inclinação "torta" fixa por item, como coisas colocadas à mão
  const tilt = (i: number, amp = 4) => (((i * 37) % 9) / 8 - 0.5) * 2 * amp;
</script>

<svelte:window onkeydown={onKey} />

<div class="closet" style={`--theme: ${cssColor(char.color)}`}>
  <!-- fotos da banda presas na parede: escolha de personagem -->
  <div class="photos">
    {#each CHARACTERS as c, i (c.id)}
      <button
        class="polaroid"
        class:active={c.id === settings.character}
        style={`--r: ${tilt(i + 3, 7)}deg`}
        onclick={() => pickChar(c.id)}
        title={c.perk}
      >
        <i class="pin"></i>
        <img src={c.sprite} alt={c.name} />
        <span>{c.name.split(' ')[1] ?? c.name}</span>
      </button>
    {/each}
    <p class="perk">{char.perk}</p>
  </div>

  <!-- prateleira de CDs -->
  <div class="shelf-area">
    <div class="beam"></div>
    <div class="row" style={`--i: ${idx}`}>
      {#each SONGS as s, i (s.id)}
        <button
          class="cd"
          class:active={i === idx}
          style={`--r: ${tilt(i, 3)}deg`}
          onclick={() => (i === idx ? play() : (song = s.id))}
          aria-label={s.title}
        >
          <img src={s.thumb} alt="" />
          <i class="hinge"></i>
        </button>
      {/each}
    </div>
    <div class="plank"></div>
    <div class="label">
      <strong>{cur.title}</strong>
      <span>{cur.artist} · {sel?.bpm ?? '?'} bpm</span>
    </div>
  </div>

  <!-- o celular: detalhes, dificuldade e "tocar" -->
  <div class="phone">
    <div class="screen">
      <div class="status"><span>{idx + 1}/{SONGS.length}</span><span>♪ prévia</span></div>
      <img class="art" src={cur.cover} alt="" />
      <p class="now">{cur.title}</p>
      <ul class="diffs">
        {#each charts as c (c.key)}
          {@const r = best(song, c.key)}
          <li>
            <button class:active={c.key === sel?.key} onclick={() => (chart = c.key)}>
              <span class="name">{c.name.toLowerCase()} <em>lv {c.level}</em></span>
              <span class="rec">
                {#if r}
                  <b>{r.rank}</b>
                  {fmt(r.score)}{#if r.allPerfect}
                    · AP{:else if r.fullCombo}
                    · FC{/if}
                {:else}
                  —
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
      {#if sel?.warning}<p class="warn">⚠ {sel.warning}</p>{/if}
      <button class="play" onclick={play} aria-label="Tocar">▶</button>
    </div>
  </div>

  <p class="tape">←→ cd · ↑↓ dificuldade · tab banda · enter tocar · o opções · esc voltar</p>
</div>

<style>
  .closet {
    position: relative;
    height: 100%;
    overflow: hidden;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto 1fr auto;
    gap: 0 32px;
    padding: 20px 40px 16px;
    background:
      radial-gradient(
        ellipse 40% 50% at 82% 55%,
        color-mix(in srgb, var(--theme) 16%, transparent),
        transparent 70%
      ),
      radial-gradient(ellipse 30% 40% at 38% 60%, rgba(255, 220, 170, 0.1), transparent 70%),
      repeating-linear-gradient(90deg, #17110e 0 140px, #130e0b 140px 143px), #120d0b;
    color: #f3e8dc;
  }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
  }

  /* --- fotos --- */
  .photos {
    grid-column: 1;
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding-top: 10px;
  }
  .polaroid {
    position: relative;
    width: 86px;
    padding: 6px 6px 4px;
    background: #ece4d6;
    border: none;
    transform: rotate(var(--r));
    box-shadow: 4px 6px 0 rgba(0, 0, 0, 0.45);
    filter: brightness(0.55);
    transition:
      filter 0.2s,
      transform 0.2s;
  }
  .polaroid img {
    display: block;
    width: 100%;
    height: 78px;
    object-fit: cover;
    object-position: top;
    background: #2a211b;
  }
  .polaroid span {
    display: block;
    font: 600 1.05rem var(--font-hand);
    color: #2a211b;
  }
  .polaroid:hover {
    filter: brightness(0.8);
  }
  .polaroid.active {
    filter: none;
    transform: rotate(0deg) scale(1.1);
    z-index: 1;
  }
  .pin {
    position: absolute;
    top: -6px;
    left: 50%;
    width: 12px;
    height: 12px;
    margin-left: -6px;
    border-radius: 50%;
    background: var(--theme);
    box-shadow: 0 2px 0 rgba(0, 0, 0, 0.5);
  }
  .perk {
    align-self: center;
    max-width: 200px;
    margin: 0 0 0 8px;
    font: 600 1.25rem/1.1 var(--font-hand);
    color: color-mix(in srgb, var(--theme) 70%, #fff);
    transform: rotate(-2deg);
  }

  /* --- prateleira --- */
  .shelf-area {
    grid-column: 1;
    align-self: center;
    position: relative;
    min-width: 0;
    padding-top: 40px; /* espaço para o CD escolhido "sair" da prateleira */
    /* os CDs somem no escuro nas pontas, em vez de passar por baixo do celular */
    mask-image: linear-gradient(90deg, transparent, #000 10%, #000 90%, transparent);
  }
  /* luz da lanterna do celular no CD escolhido */
  .beam {
    position: absolute;
    left: 50%;
    top: -60px;
    width: 340px;
    height: 330px;
    margin-left: -170px;
    background: radial-gradient(ellipse at 50% 55%, rgba(255, 236, 205, 0.16), transparent 65%);
    pointer-events: none;
  }
  .row {
    --w: 150px;
    --gap: 26px;
    display: flex;
    gap: var(--gap);
    align-items: flex-end;
    height: 210px;
    /* o CD escolhido fica sempre no centro */
    transform: translateX(calc(50% - var(--w) / 2 - var(--i) * (var(--w) + var(--gap))));
    width: 100%;
    transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .cd {
    position: relative;
    flex: none;
    width: var(--w);
    height: var(--w);
    padding: 7px 7px 7px 14px;
    border: none;
    background: linear-gradient(
      135deg,
      rgba(255, 255, 255, 0.28),
      rgba(255, 255, 255, 0.06) 40%,
      rgba(255, 255, 255, 0.14)
    );
    transform: rotate(var(--r));
    filter: brightness(0.4) saturate(0.7);
    transition:
      transform 0.25s,
      filter 0.25s;
    box-shadow: 6px 6px 0 rgba(0, 0, 0, 0.5);
  }
  .cd img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .hinge {
    position: absolute;
    left: 3px;
    top: 0;
    bottom: 0;
    width: 7px;
    background: rgba(20, 16, 14, 0.75);
  }
  .cd.active {
    filter: none;
    transform: translateY(-26px) rotate(0deg) scale(1.16);
    z-index: 1;
    box-shadow:
      10px 14px 0 rgba(0, 0, 0, 0.55),
      0 0 40px rgba(255, 230, 190, 0.15);
  }
  .plank {
    height: 22px;
    margin: 0 -40px;
    background:
      repeating-linear-gradient(90deg, rgba(0, 0, 0, 0.12) 0 2px, transparent 2px 60px),
      linear-gradient(180deg, #6b4a32, #4a3222);
    box-shadow: 0 14px 18px rgba(0, 0, 0, 0.55);
  }
  /* etiqueta de fita crepe com o nome, escrita à mão */
  .label {
    width: fit-content;
    margin: 18px auto 0;
    padding: 6px 18px 8px;
    background: rgba(228, 214, 178, 0.92);
    color: #2a211b;
    text-align: center;
    transform: rotate(-1.5deg);
  }
  .label strong {
    display: block;
    font: 400 clamp(1.2rem, 2.6vw, 1.9rem) var(--font-marker);
  }
  .label span {
    font: 600 1.05rem var(--font-hand);
  }

  /* --- celular --- */
  .phone {
    grid-column: 2;
    grid-row: 1 / 3;
    align-self: center;
    width: 250px;
    padding: 12px 10px;
    border-radius: 30px;
    background: #1d1f26;
    border: 2px solid #3a3d48;
    transform: rotate(3deg);
    box-shadow:
      0 0 80px color-mix(in srgb, var(--theme) 30%, transparent),
      12px 16px 0 rgba(0, 0, 0, 0.5);
  }
  .screen {
    border-radius: 20px;
    padding: 12px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--theme) 28%, #0e0f14), #0e0f14 60%);
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-family: var(--font-body);
  }
  .status {
    display: flex;
    justify-content: space-between;
    font-size: 0.7rem;
    opacity: 0.7;
  }
  .art {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 10px;
  }
  .now {
    margin: 0;
    font-weight: 600;
    font-size: 0.95rem;
    line-height: 1.2;
  }
  .diffs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .diffs button {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 7px 10px;
    border: none;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.05);
    font-size: 0.85rem;
  }
  .diffs button.active {
    background: var(--theme);
    color: #120d0b;
  }
  .name em {
    font-style: normal;
    opacity: 0.7;
    margin-left: 4px;
  }
  .rec {
    font-variant-numeric: tabular-nums;
    font-size: 0.75rem;
  }
  .rec b {
    font-family: var(--font-display);
    margin-right: 4px;
  }
  .warn {
    margin: 0;
    font-size: 0.7rem;
    color: #ffb36b;
  }
  .play {
    align-self: center;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: none;
    background: #f3e8dc;
    color: #120d0b;
    font-size: 1.4rem;
    padding-left: 5px;
    box-shadow: 0 0 24px color-mix(in srgb, var(--theme) 60%, transparent);
  }
  .play:hover {
    transform: scale(1.06);
  }

  .tape {
    grid-column: 1 / -1;
    justify-self: center;
    margin: 0;
    padding: 4px 16px;
    background: rgba(228, 214, 178, 0.18);
    font: 600 1.05rem var(--font-hand);
    color: rgba(243, 232, 220, 0.75);
    transform: rotate(-0.5deg);
  }

  @media (max-width: 860px) {
    .closet {
      grid-template-columns: 1fr;
      grid-template-rows: auto auto auto auto;
      overflow-y: auto;
      padding: 16px;
      gap: 16px;
    }
    .phone {
      grid-column: 1;
      grid-row: auto;
      justify-self: center;
      transform: none;
    }
    .photos {
      flex-wrap: wrap;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .row {
      transition: none;
    }
  }
</style>
