<script lang="ts">
  import Title from '$ui/Title.svelte';
  import SongSelect from '$ui/SongSelect.svelte';
  import Lab from '$ui/Lab.svelte';
  import GameView from '$ui/GameView.svelte';
  import Calibrate from '$ui/Calibrate.svelte';
  import Editor from '$ui/Editor.svelte';
  import { SONGS, loadChart } from '$content/songs';
  import type { ChartV2 } from '$core/chart/types';
  import { TimingMap } from '$core/chart/timing';
  import { loadSettings, saveSettings, type Settings } from '$core/settings';
  import { getAudio } from '$core/audio/engine';

  type Screen =
    | { name: 'title' }
    | { name: 'select' }
    | { name: 'lab' }
    | { name: 'calibrate' }
    | { name: 'editor' }
    | { name: 'game'; song: string; chart: string; runId: number; data?: ChartV2 };

  let settings = $state<Settings>(loadSettings());
  let screen = $state<Screen>({ name: 'title' });
  /** para onde o jogo volta ao sair */
  let home = $state<'select' | 'lab'>('select');
  /** última música/dificuldade escolhida na seleção */
  let pick = $state({ song: SONGS[0]!.id, chart: 'easy' });
  /** cópia de trabalho do editor; sobrevive ao playtest */
  let editing = $state<{ song: string; key: string; chart: ChartV2; time: number } | null>(null);
  let runId = 0;

  $effect(() => {
    saveSettings($state.snapshot(settings) as Settings);
  });
  // volume vale para tudo (jogo, editor, calibração, vozes) e muda ao vivo
  $effect(() => {
    getAudio().setVolumes($state.snapshot(settings.volume));
  });

  function play(song: string, chart: string, data?: ChartV2) {
    screen = { name: 'game', song, chart, runId: ++runId, data };
  }

  async function edit(song: string, key: string) {
    editing = { song, key, chart: await loadChart(song, key), time: 0 };
    screen = { name: 'editor' };
  }

  function playtest(from: number) {
    if (!editing) return;
    const c = $state.snapshot(editing.chart) as ChartV2;
    const fromBeat = new TimingMap(c.timing).secToBeat(from - c.offsetMs / 1000);
    play(editing.song, editing.key, { ...c, notes: c.notes.filter((n) => n.beat >= fromBeat) });
  }

  const back = () =>
    (screen =
      editing && screen.name === 'game' && screen.data ? { name: 'editor' } : { name: home });
  const toLab = () => ((home = 'lab'), (screen = { name: 'lab' }));
</script>

{#if screen.name === 'title'}
  <Title
    character={settings.character}
    onStart={() => ((home = 'select'), (screen = { name: 'select' }))}
    onLab={toLab}
  />
{:else if screen.name === 'select'}
  <SongSelect
    bind:settings
    bind:song={pick.song}
    bind:chart={pick.chart}
    onPlay={play}
    onBack={() => (screen = { name: 'title' })}
    onLab={toLab}
  />
{:else if screen.name === 'lab'}
  <Lab
    bind:settings
    onPlay={play}
    onEdit={edit}
    onCalibrate={() => (screen = { name: 'calibrate' })}
    onBack={() => ((home = 'select'), (screen = { name: 'select' }))}
  />
{:else if screen.name === 'calibrate'}
  <Calibrate bind:settings onExit={() => (screen = { name: 'lab' })} />
{:else if screen.name === 'editor' && editing}
  <Editor
    songId={editing.song}
    chartKey={editing.key}
    bind:chart={editing.chart}
    bind:time={editing.time}
    onExit={() => ((editing = null), (screen = { name: 'lab' }))}
    onPlaytest={playtest}
  />
{:else if screen.name === 'game'}
  {#key screen.runId}
    <GameView
      songId={screen.song}
      chartKey={screen.chart}
      chartData={screen.data}
      bind:settings
      onExit={back}
      onRetry={() => screen.name === 'game' && play(screen.song, screen.chart, screen.data)}
    />
  {/key}
{/if}
