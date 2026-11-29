# Handoff — Kessoku Beat 2.0

Estado em **2026-11-28**. Este arquivo serve para retomar o projeto do ponto exato, por você ou por outra sessão. O plano completo e as decisões de design estão no [PLANO.md](PLANO.md); como rodar, no [README.md](README.md).

## Onde estamos, em uma frase

A engine está pronta e validada (sincronia, julgamento, score, charts, editor), o jogo tem menus de verdade no tema "armário da Bocchi" e **dois modos de personagem estão completos**: Bocchi (guitarra 3D) e Nijika (bateria). Os próximos são Ryo e Kita.

## Como rodar

Node portátil em `C:\Users\daniel\tools\node` (não está no PATH do Windows):

```powershell
$env:Path = "C:\Users\daniel\tools\node;$env:Path"
```
```powershell
npm run dev
```

Outros comandos: `npm test`, `npm run check`, `npm run lint`, `npm run build`, `npm run assets` (regera `public/assets/` a partir de `assets-src/`), `npm run charts:auto` (charts de guitarra a partir do áudio) e `npm run charts:drums` (charts de bateria da Nijika). Os dois geradores **pulam os charts salvos no editor**.

## O que existe hoje

| Parte | Estado | Onde |
|---|---|---|
| Relógio de áudio, calibração, input com timestamp | ✅ validado jogando (60 fps, drift ~1 ms) | `src/core/time`, `src/core/audio`, `src/core/input`, `src/ui/Calibrate.svelte` |
| Julgamento (5 níveis, hold, **slide, bend**), score 1M + bônus | ✅ com testes | `src/core/judge`, `src/core/game/rules.ts` |
| Regras: HP/ansiedade, Fever, 4 personagens, Sudden Death | ✅ equilibrado por teste | `src/core/game`, `src/content/characters.ts` |
| Charts v2 (beats, multi-BPM, seções de solo) | ✅ | `src/core/chart` |
| Gerador de charts pelo áudio + conversor da v1 | ✅ | `tools/` |
| Editor de charts (dev) | ✅ notas, holds, slide (Ctrl+clique), bend (B), solo (S), testar daqui (T) | `src/ui/Editor.svelte` |
| Título + seleção de música ("armário") | ✅ | `src/ui/Title.svelte`, `src/ui/SongSelect.svelte` |
| Recordes locais | ✅ | `src/core/records.ts` |
| Pista 2D neon (Ryo e Kita por enquanto) | ✅ | `src/render/playfield.ts` |
| **Modo Bocchi**: palco 3D, banda em recortes, solo, ansiedade, notas de guitarra | ✅ | `src/render/modes/bocchi/` |
| **Modo Nijika**: bateria (D F J K + bumbo no Espaço, Fever no Enter), baquetas, virada, sons por peça, charts `drums-*` | ✅ | `src/render/modes/nijika/`, `tools/drumchart.ts` |
| Tela de resultado com stickers, opções próprias | ⏳ ainda é o painel simples / o laboratório | `src/ui/GameView.svelte`, `src/ui/Lab.svelte` |

**Testes:** 53 passando (`npm test`). Tipos, lint e build limpos.

## Controles

- **Jogo:** D F J K (configurável), Espaço = Fever, Esc = pausa (com volume), ` = reiniciar.
- **Nijika (bateria):** D chimbal, F caixa, J tom, K prato, **Espaço = bumbo**, **Enter = Fever**.
- **Seleção:** ←→ CD, ↑↓ dificuldade, Tab personagem, Enter jogar, O opções, Esc título.
- **Editor** (botão "Editar este chart" no laboratório, só no `npm run dev`):
  - clique = nota;
  - Shift+clique = hold;
  - Ctrl+clique = slide;
  - B = bend;
  - S = solo;
  - T = testar daqui;
  - Ctrl+S = salvar;
  - Ctrl+Z = desfazer.

## Decisões já tomadas (não reabrir sem motivo)

- **Score:** accuracy com teto de 1.000.000. Fever e personagem somam um bônus separado (alvo de 5–15% numa partida perfeita). O rank só olha a accuracy.
- **Um modo de jogo por personagem**, cada um tocando a parte do seu instrumento. A engine é a mesma, e muda o renderizador (`src/render/modes/<id>/`, carregado sob demanda) e as notas.
- **Bocchi:** palco (vindo da variante B) + guitarra e ângulo leve (da A, sem a diagonal que dava tontura). A vista lateral das cordas (C) virou **o solo**. As 4 variantes estão guardadas no branch `prototype/bocchi-3d`.
- **Nijika:** kit 2D limpo (variante H do protótipo), não 3D. Chart de bateria = 5 lanes (`drums-*.json`); o jogo entra no modo bateria por `chart.lanes === 5`. As variantes A–H (inclusive a com o modelo 3D de `models/`) estão no branch `prototype/nijika-drums`.
- **Personagens em 3D = recortes de papel 2D** (as artes que já temos). Modelos 3D de anime ficaram descartados por enquanto.
- **Visual:** gameplay "show ao vivo" (neon, legível) e menus "armário da Bocchi" (papelão, fita crepe, escrita à mão).
- **Direitos autorais:** `assets-src/` e `public/assets/` ficam **fora do git** (músicas e artes oficiais). Guarde uma cópia de `assets-src/` à parte; `public/assets/` dá para regenerar.

## Pendências e riscos conhecidos

1. **Slide e bend não foram jogados no teclado**, só no autoplay. Precisam de teste humano: são intuitivos? As janelas são justas?
2. **Som do bend:** nunca ouvido (os testes rodaram mudos).
3. **Nani ga Warui** tem tempo variável. As notas seguem o áudio, mas as linhas de beat só batem nos ~30 s iniciais. Precisa de timing com vários BPMs no editor (ainda não existe).
4. **Charts gerados** são rascunhos: bons de timing, mas sem "coreografia" humana. Revise os principais no editor.
5. **Pista 2D:** desenha slide e bend, mas não a barra de acorde.
6. **Contagem de notas no laboratório** só atualiza depois de recarregar a página quando um chart é salvo.
7. **Firefox e Edge:** a sincronia foi validada só no Chrome e no navegador do app.
8. **GitHub:** repositório privado `shwdaniel7/kess-beat` (main + branches de protótipo). Os últimos commits podem estar só locais: rode `git push`.
9. **Bateria não foi jogada no teclado de verdade**, só no autoplay e em teclas soltas. Os charts `drums-*` são rascunhos do gerador: revise no editor. O fácil não usa D nem J.
10. **Sons da bateria nunca foram ouvidos** (testes mudos).

## Próximos passos sugeridos (em ordem)

1. **Jogar o modo da Bocchi a sério** (Hard com slides e bends) e anotar o que incomoda.
2. **Jogar a Nijika** (Normal/Hard) e ouvir os sons de bateria; ajustar o gerador se o groove estiver estranho.
3. **Ryo (baixo)** e **Kita (voz)**, nessa ordem. A Kita é a mais arriscada: a melodia precisa ser desenhada no editor, e o microfone é opcional.
4. **Tela de resultado e tela de opções** no tema do armário.
5. **Timing com vários BPMs no editor** (resolve a Nani ga Warui).

## Para uma nova sessão do Claude

Leia este arquivo e o `PLANO.md` (seção 5b). Rode `npm test` para confirmar o estado. Para testar no navegador interno: **zere o volume no localStorage antes** e feche o painel depois, porque o áudio sai no fone do usuário.

## Próximo chat: protótipo da Ryo (baixo)

**Ponto de partida:** `main` no commit `bcf92d6` (modo da Nijika). Crie o branch `prototype/ryo-bass` a partir da `main`.

**Ideia do PLANO** (seção 5b, "Próximos modos"): *groove*, que premia a constância do timing (UR), e *slaps* (2 teclas juntas). Perk atual da Ryo: +5% de bônus em todo acerto (`src/content/characters.ts`). Hoje ela joga na pista 2D genérica (`src/render/playfield.ts`).

**O que o usuário gostou e não gostou (protótipo da Nijika, 2026-11-28):**
- Gostou de visual **simples, limpo e sem poluição** (a variante H: fundo liso, peças em círculo, notas caindo sem caixa de pista).
- **Não gostou** de um modo parecido demais com o da Bocchi (pista vertical, fundo neon, banda nos lados) nem do kit com o modelo 3D, que achou estranho e "lagado". Também não comentou bem os visuais "ensaio" (madeira e tapete).
- Achou difícil jogar todas as variantes. Prefira leitura fácil: notas caindo numa direção só, com um anel/alvo marcando o tempo.
- O que funcionou: mostrar variantes **bem diferentes entre si** e iterar a partir da escolha dele ("mistura de B e C", "faz a A de novo, mas...").

**Como o protótipo da Nijika foi montado** (copie o esquema; o código está no branch `prototype/nijika-drums`):
- `src/ui/PrototypeSwitcher.svelte`: barra flutuante (← →) que troca `?variant=`, só em dev.
- `src/render/proto-nijika/variants.ts`: uma classe por variante implementando `GameRenderer` (`src/render/types.ts`), com uma base comum (canvas 2D, julgamento, combo).
- `src/ui/GameView.svelte`: `protoOn = import.meta.env.DEV && settings.character === '<id>'`; escolhe a variante pela URL e troca o renderizador. Trocar a variante chama `onRetry` (reinicia a partida).
- Chart do instrumento gerado **em memória** a partir do chart de guitarra (`drumChart.ts`), para testar sem gerador. O gerador de verdade veio só depois da escolha.

**Testar no navegador interno:**
- O `npm run dev` do usuário costuma estar na porta 5173; o preview sobe na **5174**, que tem localStorage próprio.
- Antes de jogar: `localStorage['kessoku-beat:settings']` com `volume: {master:0, music:0, sfx:0}`, `character: 'ryo'` e `autoplay: true`. No fim, apague a chave e feche o painel.
- O painel do app fica preso em ~30 fps (e menos quando está escondido). Não use esse número para julgar desempenho: meça o tempo do render.

**Outros avisos:**
- O `git push` foi bloqueado pela checagem de permissões nesta sessão: o usuário roda `git push` à mão (`main` está 1 commit à frente do GitHub; `prototype/nijika-drums` também tem commits só locais).
- `models/` (o `.blend` da bateria) fica fora do git. O Blender portátil está em `C:\Users\daniel\tools\blender-4.2.3-windows-x64`.
- `GameView.svelte` e outros arquivos usam CRLF: edições por script precisam normalizar as quebras de linha.
