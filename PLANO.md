# Kessoku Beat 2.0: análise, plano e checklist de assets

Base analisada: `shwdaniel7/kessoku-beat` (commit `1430e46`, v4.1.0). São ~3.000 linhas de JS e ~3.400 de CSS, com 172 MB de assets.

---

## 1. O que o projeto antigo tem (e vale manter)

| Sistema | Situação | Mantém no 2.0? |
|---|---|---|
| 4 lanes (D F J K), notas normais + hold | Funciona | ✅ base do jogo |
| Charts em JSON + editor "gravando ao vivo" | Funciona, mas impreciso | ✅ refeito com grade de BPM |
| 4 personagens com buff, voz, cor de tema e fundo | Boa ideia, bem integrada | ✅ vira sistema data-driven |
| Fever (SPACE) com cut-in da Kita | Divertido | ✅ |
| HP, Sudden Death, Speed Up, Auto Play | Funciona | ✅ |
| Loja (skins de nota/pista) + Yen | Funciona, mas é burlável | ✅ com economia validada |
| Login Google, cloud save, leaderboard | Funciona, mas inseguro | ✅ reescrito |
| Modo Ansiedade / Low Spec / keybinds | Bom para acessibilidade | ✅ + calibração de latência |
| Intro cinemática, partículas, parallax, beams | "Juice" bom | ✅ refeito em WebGL |

## 2. Problemas encontrados (o que o 2.0 corrige)

### Timing e áudio (o mais importante num jogo de ritmo)
1. **O relógio do jogo é `HTMLAudioElement.currentTime`** (`noteSpawner.js`). Ele é impreciso e "pula" entre frames, e não compensa a latência de saída do áudio. Por isso a sincronia varia por navegador e por fone.
2. **Não há calibração de offset** áudio/visual/input. Com fone Bluetooth fica injogável.
3. **O SFX de hit cria um `new Audio()` a cada nota** (`audioEngine.js:76`). Isso gera latência, alocação a cada nota e cortes quando há muitas notas seguidas.
4. **O input usa o horário do frame, não o horário da tecla.** O certo é usar `event.timeStamp`.
5. **Os charts foram gravados tocando ao vivo, sem quantização.** Toda nota herda o erro humano de quem gravou.
6. **Três charts estão vazios:** `song1_medium`, `song2_hard` e `song3_hard` têm 0 notas.

### Gameplay
7. **Só existem dois julgamentos:** PERFECT (±50 ms) e GOOD (±150 ms). Hold completado vale sempre PERFECT/200, independente de como foi soltado.
8. **Score sem teto:** `pontos + combo×10`. Uma mesma performance gera scores muito diferentes por chart, e não dá para comparar entre músicas.
9. **O timer do Fever (`setTimeout`) continua correndo durante o pause.** Ele também não é cancelado no restart.
10. **O resume do pause não tem contagem regressiva.**
11. **A posição da hit line é calculada uma única vez.** Se a janela for redimensionada, as notas desalinham.

### Código e arquitetura
12. **Notas renderizadas em DOM**, com `querySelector` e `getElementById` dentro do loop de 60 fps.
13. **Telas montadas com `innerHTML` e estilos inline.** Não há tipagem, testes nem build.
14. **Arquivos duplicados ou órfãos:** `screens/storage.js` está morto, e `bocchi_char.*` não é usado.
15. **Paths inconsistentes:** `index.html` mistura `../src` com `./src`. Em `shopItems.js`, `lane_starry.jpg` aponta para um arquivo que na verdade é `.png` (skin quebrada).
16. **Versão divergente:** `appVersion = "v4.0.0"`, mas o changelog e o README dizem 4.1.0.
17. **Um listener `onAuthStateChanged` novo a cada partida**, nunca removido (vazamento de memória).

### Segurança (Firebase)
18. **Economia 100% no cliente:** `addMoney`, `buyItem` e score são todos escritos pelo navegador. Ainda pior: `window.devMoney(999999)` está exposto em produção. Qualquer pessoa pode se dar dinheiro e colocar qualquer score no ranking.
19. **XSS no leaderboard:** `ranking.js:146` e `results.js:243` injetam `${s.name}` via `innerHTML`. Um nome malicioso vira script na tela de todos.
20. **A compra não usa transação.** Duas compras simultâneas podem passar com saldo insuficiente.

### Assets
21. **172 MB no total.** Fundos de 5197×2717 px com 7 MB e um `menu.mp3` de 11 MB. Com WebP/AVIF e Opus, o mesmo conteúdo cabe em ~15–20 MB.
22. **Proporções inconsistentes:** capas variam (1200², 720², 440², 1280×720, 686×386). Os fundos têm aspectos aleatórios.

### ⚖️ Direitos autorais
As músicas, as personagens e as artes são de Aki Hamaji / Aniplex. Para portfólio privado ou demo em vídeo, o risco é baixo. **Hospedar publicamente os MP3s das músicas oficiais** é o ponto que mais chama takedown. O plano prevê um modo "conteúdo plugável" para você poder publicar o motor com músicas livres e manter o pacote Bocchi só local. Veja a Decisão A.

---

## 3. Stack proposta

| Camada | Escolha | Por quê |
|---|---|---|
| Build | **Vite + TypeScript** | Hot reload, tipagem, build otimizado, deploy estático |
| Gameplay (pista/notas/efeitos) | **PixiJS v8 (WebGL)** | Milhares de sprites a 144 fps, partículas e shaders baratos |
| Menus/UI | **Svelte 5** | Telas com componentes, transições nativas, sem `innerHTML` manual |
| Áudio | **Web Audio API pura** (`AudioBufferSourceNode`) | Relógio preciso, latência compensada, SFX pré-carregados |
| Testes | **Vitest** | Testes de julgamento, score e parser de chart |
| Backend | **Supabase** (ou Firebase + Cloud Functions) | Score e economia validados no servidor. Veja a Decisão B |
| Deploy | Vercel / Netlify / GitHub Pages | Gratuito, com HTTPS |
| Extra | PWA (offline) + suporte a touch | Jogável no celular/tablet |

## 4. Arquitetura

```
src/
  core/
    clock.ts          # relógio = audioCtx.currentTime − start − outputLatency + offset do usuário
    audio.ts          # carregar/decodificar, BGM, SFX pooled, preview em loop
    input.ts          # teclado/touch → eventos com timestamp, keybinds
    chart/
      schema.ts       # formato v2 (abaixo) + validação
      parser.ts       # beats → segundos, timing points, conversor dos charts v1
    judge.ts          # janelas, julgamento, holds  (100% testável, sem DOM)
    scoring.ts        # score normalizado 1.000.000, accuracy, rank, Yen
    session.ts        # estado da partida: HP, combo, fever, buffs, mods, pause
  render/             # PixiJS: pista, notas, holds, hit effects, fever, fundo reativo
  ui/                 # Svelte: Menu, Select, CharSelect, Options, Tutorial, Results, Ranking, Shop, Editor
  content/            # songs.json, characters.json, shop.json (data-driven)
  net/                # auth, leaderboard, perfil, loja (chamadas ao backend)
public/assets/        # assets já otimizados (gerados por script)
tools/optimize-assets # script: imagens → WebP/AVIF, áudio → Opus + AAC fallback
```

**Regra de ouro:** `judge`, `scoring` e `session` não conhecem DOM nem Pixi. Assim dá para testar tudo, e o Auto Play e o replay são só "inputs simulados".

### Formato de chart v2 (proposta)
```json
{
  "version": 2,
  "song": "song1",
  "difficulty": { "name": "HARD", "level": 12 },
  "audioOffsetMs": 0,
  "timing": [{ "beat": 0, "bpm": 190 }, { "beat": 128, "bpm": 95 }],
  "scrollSpeed": 1.0,
  "notes": [
    { "beat": 4.0,  "lane": 0 },
    { "beat": 4.5,  "lane": 2, "length": 2.0 }
  ]
}
```
As notas ficam em **beats**, não em segundos. Com isso o editor faz snap na grade (1/4, 1/8, 1/12, 1/16), mudanças de BPM funcionam, e corrigir a sincronia é mudar um número só.

### Julgamentos e score (proposta)
| Julgamento | Janela | Accuracy |
|---|---|---|
| KESSOKU (perfeito+) | ±25 ms | 100% |
| PERFECT | ±50 ms | 100% |
| GREAT | ±90 ms | 70% |
| GOOD | ±130 ms | 40% |
| MISS | >130 ms / não tocou | 0% |

O hold é julgado na cabeça e na soltura. O score é `1.000.000 × accuracy ponderada` mais um bônus de combo pequeno e limitado, então dá para comparar entre charts. Os buffs dos personagens viram **modificadores declarados em JSON**, não `if`s espalhados.

---

## 5. Plano de ação (fases)

Cada fase termina com algo jogável ou testável.

### Fase 0: Fundação (≈1 sessão)
- [x] Vite + TS + Svelte + PixiJS + Vitest + ESLint/Prettier
- [x] Script de otimização de assets (`npm run assets`, com sharp + ffmpeg-static)
- [x] `git init` local (ainda sem commit/remote)
- [ ] Deploy de "hello world" + repositório remoto (Decisão D)

### Fase 1: Motor de ritmo (o coração)
- [x] `clock.ts` com Web Audio (`getOutputTimestamp`) e compensação de latência, suavizado
- [x] SFX sintetizados sem silêncio inicial (hit, tick de assistência, miss)
- [x] Chart v2 (validação + compilação) + **conversor v1 → v2** (detecta BPM/fase no áudio, mede o atraso de gravação, encaixa as notas nos ataques reais do áudio)
- [x] `judge.ts` (5 julgamentos, holds com cabeça + cauda) e score 1M, com testes
- [x] Render Pixi: lanes, linhas de beat, notas, holds, receptores, julgamento, EARLY/LATE, barra de erro
- [x] Laboratório: seleção, offsets de áudio/input, velocidade, autoplay, clique de assistência, painel de debug, pausa, resultado
- [ ] **Marco:** sincronia validada por ouvido no Chrome, Firefox e Edge (precisa de teste humano)

> Achado da conversão: os charts v1 têm ~40–60 ms de variação por nota (gravados tocando), então a subdivisão original não é recuperável só pelo tempo. Os convertidos são jogáveis, mas **devem ser refeitos/revisados no editor (Fase 4)**. Nani ga Warui não tem tempo constante no áudio e precisa de timing manual com vários BPMs.

### Fase 2: Gameplay completo

> Feito (2026-11-24): HP + FAILED, Fever no Espaço (pausável, cut-in), 4 personagens em dados (`src/content/characters.ts`), Sudden Death, contagem ao despausar, calibração. **Decisão:** Fever e o bônus da Ryo somam um *bônus* acima do score de 1.000.000 (accuracy/rank não mudam). Cortado: "Speed Up" (já é a velocidade de queda nas opções).

- [ ] Score 1M, combo, accuracy, ranks (C → SS), Yen
- [ ] HP, Fever (pausável, com cut-in), mods (Speed, Sudden Death, Auto, + Hidden/No Fail opcionais)
- [ ] Buffs dos 4 personagens como modificadores
- [ ] Pause com countdown de 3 s, retry instantâneo
- [ ] **Tela de calibração** (tap no beat → offset de áudio e de input)
- [ ] **Marco:** partida completa do intro ao results

### Fase 3: Telas e UI
- [ ] Menu (parallax), Select (preview da música em loop + capa + dificuldades + melhor score), CharSelect (voz + tema), Options, Tutorial interativo, Results (stickers de rank)
- [ ] Transições, tema dinâmico pela cor do personagem
- [ ] Acessibilidade: Modo Ansiedade, `prefers-reduced-motion`, Low Spec, navegação por teclado/controle
- [ ] Save local versionado com migração (perfil, scores, settings)

### Fase 4: Editor de charts (de verdade)
- [ ] Timeline vertical com waveform, grade de BPM e snap
- [ ] Colocar/arrastar/apagar notas e holds com o mouse, além do modo "gravar tocando" com quantização
- [ ] Playback em 0,5× / 0,75×, playtest a partir de um ponto
- [ ] Import/export de arquivo `.json` (sem precisar de console F12)
- [ ] **Marco:** refazer os 3 charts vazios e requantizar os outros

### Fase 5: Online
- [ ] Login (Google + convidado)
- [ ] Leaderboard por chart, com **submissão validada no servidor** (envio de replay/inputs ou pelo menos checagem de plausibilidade)
- [ ] Economia server-side: Yen calculado no servidor, compra com transação, sem cheat global
- [ ] Regras de segurança do banco + nomes renderizados como texto (fim do XSS)

### Fase 6: Polish e plataforma
- [ ] Efeitos em WebGL: partículas, glow, fundo reagindo ao grave, lane beams, aura de combo
- [ ] Touch/mobile (lanes tocáveis), PWA offline, preload com tela de loading
- [ ] Perfil de performance, Low Spec real (desliga shaders)

### Fase 7: Conteúdo
- [ ] Easy / Normal / Hard (+ Expert?) para todas as músicas
- [ ] Novas músicas, skins, personagens, achievements

---

## 5b. Redesign: um modo de jogo por personagem

Cada personagem toca **a parte dela** da mesma música, com interface e mecânicas do seu instrumento. A engine (relógio, julgamento, score, charts, editor) é compartilhada; cada modo traz o seu renderizador (`src/render/modes/<id>/`, carregado sob demanda) e as notas que fazem sentido no instrumento.

### Bocchi: guitarra (pronto, 2026-11-27)
- **Visual** (`src/render/modes/bocchi/stage.ts`, Three.js): braço da Les Paul Custom até o palco da Starry, câmera levemente de lado; banda (Nijika, Ryo, Kita) como recortes de papel; plateia com lightsticks. Opção "Bocchi no palco 3D" no laboratório (desligado = pista 2D).
- **Solo**: seção do chart (editor: `S` marca início/fim). A câmera gira e mostra as cordas de cima, com as teclas escritas. Sem marcação, o trecho de 12 s mais denso.
- **Ansiedade** no lugar do HP: vinheta → plateia se espremendo → cordas e câmera tremendo.
- **Notas de guitarra**: acorde (barra), **slide** (segurar e apertar a corda de destino) e **bend** (segurando, apertar a corda vizinha na seta). Editor: Ctrl+clique = slide, `B` = bend. Gerador cria holds (todas), slides (Normal+) e bends (Hard). Dicas na primeira vez e som próprio do bend.
- **Equilíbrio**: Fever = +25% do valor do acerto; partida perfeita dá 5–15% de bônus para qualquer personagem (teste em `rules.test.ts`).
- Protótipo das variantes: branch `prototype/bocchi-3d`.

### Nijika: bateria (pronto, 2026-11-28)
- **Visual** (`src/render/modes/nijika/kit.ts`, canvas 2D, limpo de propósito): 4 peças em arco (chimbal D, caixa F, tom J, prato K; pratos nas pontas, mais altos) e o bumbo como uma linha por baixo (**Espaço**). As notas caem sem pista até a peça; um anel fino se fecha no último 0,3 s. Duas baquetas descem na peça a cada batida, a pele afunda, o prato balança e o bumbo dá um tranco no kit.
- **Charts de bateria**: arquivos `drums-<dificuldade>.json` com 5 lanes. Na seleção, a Nijika só vê os de bateria; as outras, só os de guitarra (`chartsFor(song, lanes)`). O jogo entra no modo bateria por `chart.lanes === 5` (vale também no playtest do editor).
- **Fever** vai para o **Enter** quando o Espaço é lane (`KeyboardInput.feverKey`).
- **Sons**: cada peça tem som sintetizado (`SynthSfx.drums`, via `laneSfx` da sessão).
- **Virada**: o trecho de solo do chart (editor: `S`) ou o mais denso acende o palco com "VIRADA!".
- **Gerador** (`npm run charts:drums`, `tools/lib/drumchart.ts`): ataques por faixa (graves = bumbo, 1,5–5 kHz = caixa, 7–11 kHz = chimbal/prato), grade por dificuldade e um "jeito de rock" para desempatar (bumbo no 1 e 3, caixa no 2 e 4, prato abrindo compasso, viradas no tom antes do prato e no fim de cada 8 compassos). Teto de bumbo por dificuldade (o baixo vaza nos graves). Fácil: só caixa, prato e bumbo.
- Protótipo das variantes (A–H, incluindo a com o modelo 3D `models/`): branch `prototype/nijika-drums`.

### Ryo: baixo (pronto, 2026-11-28)
- **Visual** (`src/render/modes/ryo/bass.ts`, canvas 2D): 4 cordas em pé (Mi Lá Ré Sol = D F J K, da mais grossa à mais fina) que vibram no acerto. As notas **sobem** até a linha de acerto no alto. Slap = duas notas ligadas por uma barra rosa.
- **Groove**: desvio padrão dos últimos 16 acertos (errar sempre igual ainda conta). A linha de acerto brilha mais com groove alto; o número fica no canto.
- **Groove Zone** (o "solo" da Ryo: trecho marcado com `S` ou o mais denso): as cordas se abrem, ondas de osciloscópio batem no tempo e aparecem **ghost notes** (×), notas abafadas no contratempo depois de cada nota com 1 tempo ou mais de espaço. São opcionais: acertar dá bônus (todas juntas = 1% do score), errar não quebra combo. No fim do trecho aparece "GROOVE DO TRECHO X%".
- **Ghost notes** são derivadas na hora (`src/core/chart/ghosts.ts`), não ficam no arquivo; a sessão pontua (`GameSession.ghosts`) e o autoplay também toca.
- **Charts de baixo**: `bass-<dificuldade>.json` com `instrument: "bass"`. Cada personagem vê os charts do seu instrumento (`Character.instrument`, `chartsFor(song, instrument)`). Sons de corda sintetizados (`SynthSfx.bass`).
- **Gerador** (`npm run charts:bass`, `tools/lib/basschart.ts`): ataques na faixa grave (40–260 Hz) dão o tempo; a altura (espectro de produto harmônico) escolhe a corda pelos quartis da música. Uma nota por vez, hold com 3 tempos ou mais de espaço, slap nos 1º tempos mais fortes (Normal+).
- Protótipo das variantes (A–E, momentos E1–E5): branch `prototype/ryo-bass`. Decisões: cordas deitadas (A) eram bonitas mas difíceis de ler; as notas subindo (C/E) ganharam. "Slap time" (E3) foi rejeitado porque nem toda música tem trecho de slaps seguidos.

### Próximos modos
- **Kita (voz)**: karaokê (microfone, nota julgada pela % do tempo afinado, oitava livre) e um modo com teclas para quem não quer cantar, os dois no mesmo chart de melodia (início, duração, altura) desenhado no editor. Fone de ouvido obrigatório no karaokê (eco). Detalhes no HANDOFF.

## 6. Checklist de assets

> **Estratégia definida (2026-11-22):** reescrita total do zero, reaproveitando só as ideias e os assets.
> - **Reaproveito do repo:** músicas, capas, personagens, fundos, vozes, skins e stickers. Eu recorto, padronizo e comprimo.
> - **Eu gero:** todos os SFX (sintetizados), logo, stickers novos (D, FAILED, FULL COMBO, ALL PERFECT), favicon/ícones PWA, visual de hold e efeitos (shaders).
> - **Baixo de fonte livre (CC0/OFL), se precisar:** sons do Kenney.nl e fontes via `@fontsource`.
> - **Não baixo:** versões "melhores" das músicas e artes oficiais. Na web só existem em fontes piratas. Se você tiver arquivos melhores, mande; senão, fico com os do repo.

Legenda:
- ♻️ Existe no repo e eu reaproveito (otimizo sozinho).
- ⚠️ Existe, mas sugiro versão melhor.
- 🆕 Não existe.

> **Pode mandar os assets atuais.** Eu já tenho acesso ao repo clonado, então basta me dizer "pode usar os do repo" que eu copio e otimizo. O que eu realmente preciso de você são os itens ⚠️ e 🆕 abaixo.

### 6.1 Músicas (o mais crítico)
Formato ideal: **WAV/FLAC ou MP3 320 kbps**, **sem silêncio cortado no início** (o offset depende disso). Se possível, a mesma fonte do MP3 que você usou.

| # | Música | Arquivo atual | Ação |
|---|---|---|---|
| 1 | Guitar, Loneliness and Blue Planet | `song1.mp3` (9,2 MB) | ⚠️ mande versão em qualidade máxima, se tiver |
| 2 | Distortion!! | `song2.mp3` | ⚠️ idem |
| 3 | Karakara | `song3.mp3` | ⚠️ idem |
| 4 | Seishun Complex (TV ver.) | `song4.mp3` | ♻️/⚠️ |
| 5 | Nani ga Warui (TV ver.) | `song5.mp3` | ♻️/⚠️ |
| — | BGM do menu | `menu.mp3` (11 MB) | ♻️ (corto para um loop) |
| — | Novas músicas? | — | 🆕 lista com título, artista e **BPM** |

Para cada música eu preciso também de:
- [ ] **BPM exato** (e se muda no meio). Se não souber, eu detecto.
- [ ] **Trecho de preview** para o Select (ex.: refrão, 0:58 a 1:13), ou deixo que eu escolha.

### 6.2 Capas
Formato: **quadrado, mínimo 1000×1000**, JPG/PNG.

| Arquivo | Atual | Ação |
|---|---|---|
| cover1 | 1200² | ♻️ |
| cover2 | 720² | ⚠️ maior, se tiver |
| cover3 | 440² | ⚠️ **precisa de maior** |
| cover4 | 1280×720 (não é quadrada) | ⚠️ **precisa de quadrada** |
| cover5 | 686×386 (não é quadrada) | ⚠️ **precisa de quadrada** |

### 6.3 Personagens (×4: Bocchi, Nijika, Ryo, Kita)
| Asset | Atual | Ação |
|---|---|---|
| Sprite de corpo inteiro, PNG transparente | `char_*.png` 406×996 (paleta de 256 cores) | ⚠️ ideal **≥ 800 px de altura, RGBA**. As atuais têm paleta reduzida (podem ter serrilhado) |
| Fundo da tela de seleção/jogo | `bg_*.jpg/png` (2–7 MB, aspectos variados) | ♻️ eu recorto em 16:9 e comprimo. ⚠️ se quiser trocar, use 1920×1080 |
| Voz de seleção | `voice_*.mp3` | ♻️ |
| 🆕 Retrato/ícone (busto, quadrado 512²) | — | 🆕 para HUD, results e perfil |
| 🆕 Voz extra: "full combo", "fail", "fever" (opcional) | — | 🆕 opcional |
| 🆕 Expressões (feliz / triste) para o Results (opcional) | — | 🆕 opcional |

### 6.4 Fundos de tela
Formato: **1920×1080 (16:9)**, JPG/PNG. Eu converto para WebP.

| Tela | Atual | Ação |
|---|---|---|
| Menu | `menu_bg.png` 3840×2160 | ♻️ (para parallax real, mande **camadas separadas**: céu, prédio, personagem) 🆕 opcional |
| Select | `select_bg.png` | ♻️ |
| Gameplay | `game_bg.jpg` | ♻️ |
| Options | `options_bg.png` (2000×1667) | ♻️ (recorto) |
| Results | `results_bg.png` (2160×1800) | ♻️ (recorto) |
| Tutorial | `tutorial_bg.jpg` (3861×3218) | ♻️ (recorto) |
| 🆕 Shop / Ranking / Editor / Loading | — | 🆕 ou eu reaproveito os existentes com blur |

### 6.5 Gameplay
| Asset | Atual | Ação |
|---|---|---|
| Cut-in do Fever | `kita_fever.gif` | ⚠️ GIF tem 256 cores. Se tiver, mande **vídeo (MP4/WebM) ou sequência de PNG** com fundo transparente |
| Stickers de rank (SS, S, A, B, C) | `sticker_*.png` (C é 640×334, os outros 500²) | ♻️. ⚠️ C fora do padrão; ideal todos 512², transparentes |
| 🆕 Sticker de rank **D** / FAILED | — | 🆕 |
| 🆕 Sticker/selo de **FULL COMBO** e **ALL PERFECT** | — | 🆕 |
| Logo do jogo | — (só texto) | 🆕 logo "Kessoku Beat" em PNG transparente (ou eu crio um tipográfico) |
| Favicon / ícone PWA | — | 🆕 512² (ou eu gero a partir do logo) |

### 6.6 Loja (skins)
Nota: **256×256 PNG transparente**. Pista: **512×1024 (vertical), tileável no eixo Y**.

| Item | Atual | Ação |
|---|---|---|
| Nota padrão | `note_default.png` | ♻️ |
| Osu! Style | `note_circle.png` | ♻️ |
| Guitar Pick | `note_pick.png` (935 KB) | ♻️ (comprimo) |
| Bocchi Blob (tsuchinoko) | `note_tsuchinoko2.png` (+ v1 não usada) | ♻️. Diga qual das duas prefere |
| Pista Dark Void | `lane_default.jpg` | ♻️ |
| Starry Floor | `lane_starry.png` | ♻️ (corrijo o bug do `.jpg`) |
| Cyber Grid | `lane_cyber.png` | ♻️ |
| 🆕 Cabeça/corpo/cauda do **hold** por skin | — | 🆕 opcional (senão eu gero por shader com a cor da skin) |
| 🆕 Skins novas (ideias: Pick da Kita, baqueta da Nijika, cogumelo da Ryo…) | — | 🆕 |

### 6.7 SFX
| Som | Atual | Ação |
|---|---|---|
| Hit | `hit.mp3` | ⚠️ mande **WAV curto (< 100 ms de ataque)**. MP3 adiciona silêncio no início |
| Hover / Confirm | `hover.mp3`, `confirm.mp3` | ♻️ |
| Fever | `kita_aura.mp3` | ♻️ |
| 🆕 Miss / combo break | — | 🆕 |
| 🆕 Back / cancelar, compra na loja, rank reveal, countdown 3-2-1 | — | 🆕 (posso usar sons livres CC0 se você não tiver) |
| 🆕 Metrônomo/tick para calibração | — | eu gero |

### 6.8 Fontes
- Atual: **Orbitron + Poppins** (Google Fonts). ♻️ ou 🆕 se quiser uma identidade mais "anime/rock" (ex.: uma display japonesa). Diga sua preferência.

### 6.9 Contas/serviços (não são arquivos, mas preciso para a Fase 5)
- [ ] Backend escolhido (Decisão B) e acesso ao projeto
- [ ] Onde hospedar (Vercel / Netlify / GitHub Pages)

---

## 7. Decisões que dependem de você

- **A. Conteúdo/IP:** (1) fan game Bocchi completo, só privado/portfólio em vídeo; ou (2) motor público com músicas livres + "pacote Bocchi" local; ou (3) tudo público como hoje (risco de takedown).
- **B. Backend:** Supabase (recomendado: Postgres + funções de validação simples) ou manter Firebase (aí adicionamos Cloud Functions, que exigem plano Blaze).
- **C. Plataforma:** só desktop/teclado, ou também touch/mobile desde a Fase 1? Isso afeta o layout da pista.
- **D. Repositório:** novo repo `kessoku-beat-2`, ou branch `v2` no repo atual?
