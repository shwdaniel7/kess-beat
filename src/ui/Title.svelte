<script lang="ts">
  import { onMount } from 'svelte';
  import { getAudio } from '$core/audio/engine';
  import { characterById } from '$content/characters';

  let {
    character = 'bocchi',
    onStart,
    onLab,
  }: { character?: string; onStart: () => void; onLab: () => void } = $props();

  const sprite = $derived(characterById(character).sprite);
  let leaving = $state(false);

  async function go() {
    if (leaving) return;
    leaving = true; // a caixa treme antes de abrir
    await getAudio().unlock(); // o primeiro gesto libera o áudio do navegador
    setTimeout(onStart, 420);
  }

  function onKey(e: KeyboardEvent) {
    if (e.repeat) return;
    if (e.code === 'KeyL') onLab();
    else void go();
  }

  // poeira na fresta de luz: posições fixas (sem aleatório a cada render)
  const dust = Array.from({ length: 16 }, (_, i) => ({
    x: (i * 37) % 100,
    y: (i * 61) % 100,
    d: 6 + ((i * 13) % 8),
    delay: -((i * 7) % 10),
  }));

  onMount(() => {
    // música do menu só se o áudio já estiver liberado (ex.: voltando da seleção)
    const audio = getAudio();
    let loop: { stop(): void } | null = null;
    let alive = true;
    if (audio.ctx.state === 'running')
      audio.load('/assets/bgm/menu').then(
        (b) => alive && (loop = audio.playLoop(b)),
        () => {},
      );
    return () => {
      alive = false;
      loop?.stop();
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<button class="closet" onclick={go} aria-label="Começar">
  <!-- fresta da porta do armário -->
  <div class="slit"></div>
  <div class="spill"></div>
  <div class="dust">
    {#each dust as p, i (i)}
      <i
        style={`left:${p.x}%; top:${p.y}%; animation-duration:${p.d}s; animation-delay:${p.delay}s`}
      ></i>
    {/each}
  </div>

  <img class="peek" src={sprite} alt="" />

  <div class="box" class:shake={leaving}>
    <div class="flap"></div>
    <div class="tape"></div>
    <h1>KESSOKU<br />BEAT</h1>
    <span class="ver">2.0</span>
    <p class="warn">não abra!!<br /><small>(por favor)</small></p>
    <p class="fragile">FRÁGIL ↑ ESTE LADO PARA CIMA</p>
  </div>

  <div class="note">aperte qualquer tecla<br />pra sair do armário…</div>
  <p class="foot">L · laboratório</p>
</button>

<style>
  .closet {
    all: unset;
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    cursor: pointer;
    background:
      radial-gradient(ellipse 60% 50% at 70% 85%, rgba(255, 196, 120, 0.1), transparent 70%),
      repeating-linear-gradient(90deg, #17110e 0 140px, #130e0b 140px 143px), #120d0b;
  }
  /* luz entrando pela fresta da porta */
  .slit {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 84%;
    width: 5px;
    background: #ffe2b3;
    box-shadow:
      0 0 18px 6px rgba(255, 210, 150, 0.45),
      0 0 90px 30px rgba(255, 190, 120, 0.12);
  }
  .spill {
    position: absolute;
    left: 58%;
    right: 0;
    bottom: 0;
    height: 30%;
    background: linear-gradient(
      100deg,
      transparent 20%,
      rgba(255, 205, 140, 0.13) 60%,
      transparent 90%
    );
    clip-path: polygon(45% 0, 55% 0, 100% 100%, 0 100%);
  }
  .dust {
    position: absolute;
    left: 66%;
    top: 0;
    width: 30%;
    height: 100%;
    pointer-events: none;
  }
  .dust i {
    position: absolute;
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: rgba(255, 230, 190, 0.55);
    animation: drift linear infinite;
  }
  @keyframes drift {
    0% {
      transform: translate(0, 0);
      opacity: 0;
    }
    20% {
      opacity: 1;
    }
    100% {
      transform: translate(-40px, 60px);
      opacity: 0;
    }
  }
  /* a personagem espiando de trás da caixa, quase no escuro */
  .peek {
    position: absolute;
    left: calc(50% + 16vmin);
    bottom: 4%;
    height: 78vmin;
    /* iluminada de lado pela fresta da porta */
    filter: brightness(0.6) saturate(0.85) drop-shadow(10px 0 18px rgba(255, 200, 140, 0.18));
    transform: rotate(5deg);
  }
  .box {
    position: absolute;
    left: 50%;
    bottom: 8%;
    width: min(76vmin, 640px);
    height: min(52vmin, 440px);
    transform: translateX(-58%) rotate(-2deg);
    background:
      repeating-linear-gradient(90deg, rgba(0, 0, 0, 0.05) 0 3px, transparent 3px 9px),
      linear-gradient(180deg, #c99a5f, #a97a43);
    box-shadow:
      inset 0 -18px 30px rgba(0, 0, 0, 0.35),
      18px 22px 0 rgba(0, 0, 0, 0.45);
    color: #1b1310;
    text-align: center;
  }
  .flap {
    position: absolute;
    inset: 0 0 auto;
    height: 16%;
    background: rgba(0, 0, 0, 0.12);
    border-bottom: 2px solid rgba(0, 0, 0, 0.18);
  }
  .tape {
    position: absolute;
    left: 42%;
    top: -2%;
    width: 16%;
    height: 22%;
    background: rgba(230, 214, 170, 0.75);
  }
  h1 {
    margin: 13% 0 0;
    font-family: var(--font-marker);
    font-weight: 400;
    font-size: min(10vmin, 86px);
    line-height: 0.95;
    letter-spacing: 0.02em;
    transform: rotate(-3deg);
  }
  .ver {
    position: absolute;
    right: 4%;
    top: 19%;
    font-family: var(--font-marker);
    font-size: min(4.4vmin, 38px);
    color: #c8336b;
    border: 3px solid #c8336b;
    border-radius: 50%;
    padding: 0.1em 0.35em;
    transform: rotate(12deg);
  }
  .warn {
    position: absolute;
    left: 7%;
    bottom: 9%;
    margin: 0;
    font-family: var(--font-marker);
    font-size: min(3.6vmin, 30px);
    color: #b3263a;
    text-align: left;
    transform: rotate(-7deg);
  }
  .warn small {
    font-family: var(--font-hand);
    font-size: 0.75em;
  }
  .fragile {
    position: absolute;
    right: 6%;
    bottom: 7%;
    margin: 0;
    font: 600 min(1.6vmin, 13px) var(--font-display);
    letter-spacing: 0.15em;
    opacity: 0.55;
  }
  .shake {
    animation: shake 0.42s;
  }
  @keyframes shake {
    20% {
      transform: translateX(-59%) rotate(-4deg);
    }
    40% {
      transform: translateX(-57%) rotate(1deg);
    }
    60% {
      transform: translateX(-59%) rotate(-3deg);
    }
    80% {
      transform: translateX(-57.5%) rotate(0deg);
    }
  }
  /* bilhete amarelo */
  .note {
    position: absolute;
    left: 7%;
    top: 12%;
    padding: 18px 20px 22px;
    background: #f6dd6a;
    color: #4a3b0b;
    font: 600 min(3.4vmin, 28px) / 1.15 var(--font-hand);
    box-shadow: 6px 8px 0 rgba(0, 0, 0, 0.4);
    transform-origin: 50% 0;
    animation: sway 3.2s ease-in-out infinite;
  }
  @keyframes sway {
    0%,
    100% {
      transform: rotate(-5deg);
    }
    50% {
      transform: rotate(-2deg);
    }
  }
  .foot {
    position: absolute;
    bottom: 14px;
    right: 16px;
    margin: 0;
    font: 600 1rem var(--font-hand);
    color: rgba(255, 230, 190, 0.45);
  }
</style>
