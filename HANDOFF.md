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
| Pista 2D neon (Nijika, Ryo, Kita por enquanto) | ✅ | `src/render/playfield.ts` |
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
