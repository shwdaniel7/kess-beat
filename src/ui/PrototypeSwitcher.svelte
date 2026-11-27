<script lang="ts">
  /** PROTÓTIPO: barra para trocar de variante (só em dev). ← → também trocam. */
  import { onMount } from 'svelte';

  let {
    variants,
    labels = {},
    current,
    onChange,
  }: {
    variants: string[];
    labels?: Record<string, string>;
    current: string;
    onChange: (v: string) => void;
  } = $props();

  function step(d: number) {
    const i = variants.indexOf(current);
    const next = variants[(i + d + variants.length) % variants.length]!;
    const url = new URL(location.href);
    url.searchParams.set('variant', next);
    history.replaceState(null, '', url);
    onChange(next);
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el as HTMLElement)?.isContentEditable
      )
        return;
      if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
      // não deixa a seta também começar/controlar o jogo
      e.preventDefault();
      e.stopImmediatePropagation();
      step(e.code === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  });
</script>

{#if import.meta.env.DEV}
  <div class="switcher" role="toolbar" aria-label="Variantes do protótipo">
    <button onclick={() => step(-1)} aria-label="Variante anterior">←</button>
    <span><b>{current}</b> {labels[current] ? `(${labels[current]})` : ''}</span>
    <button onclick={() => step(1)} aria-label="Próxima variante">→</button>
  </div>
{/if}

<style>
  .switcher {
    position: fixed;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    z-index: 1000;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border-radius: 999px;
    background: #fff;
    color: #111;
    font:
      13px/1 system-ui,
      sans-serif;
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
  }
  button {
    border: none;
    background: #111;
    color: #fff;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    cursor: pointer;
  }
</style>
