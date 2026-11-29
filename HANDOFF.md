# Handoff — Kessoku Beat 2.0

Estado em **2026-11-28** (noite, depois do modo da Ryo). Este arquivo serve para retomar o projeto do ponto exato, por você ou por outra sessão. O plano completo e as decisões de design estão no [PLANO.md](PLANO.md); como rodar, no [README.md](README.md).

## Onde estamos, em uma frase

A engine está pronta e validada (sincronia, julgamento, score, charts, editor), o jogo tem menus de verdade no tema "armário da Bocchi" e **três modos de personagem estão completos**: Bocchi (guitarra 3D), Nijika (bateria) e Ryo (baixo). Falta a Kita.

## Como rodar

Node portátil em `C:\Users\daniel\tools\node` (não está no PATH do Windows):

```powershell
$env:Path = "C:\Users\daniel\tools\node;$env:Path"
```
```powershell
npm run dev
```

Outros comandos: `npm test`, `npm run check`, `npm run lint`, `npm run build`, `npm run assets` (regera `public/assets/` a partir de `assets-src/`), `npm run charts:auto` (charts de guitarra a partir do áudio) e `npm run charts:drums` (charts de bateria da Nijika) e `npm run charts:bass` (charts de baixo da Ryo). Os três geradores **pulam os charts salvos no editor**.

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
| Pista 2D neon (Kita por enquanto) | ✅ | `src/render/playfield.ts` |
| **Modo Bocchi**: palco 3D, banda em recortes, solo, ansiedade, notas de guitarra | ✅ | `src/render/modes/bocchi/` |
| **Modo Nijika**: bateria (D F J K + bumbo no Espaço, Fever no Enter), baquetas, virada, sons por peça, charts `drums-*` | ✅ | `src/render/modes/nijika/`, `tools/drumchart.ts` |
| **Modo Ryo**: baixo (cordas em pé, notas subindo), groove, slaps, Groove Zone com ghost notes, charts `bass-*` | ✅ | `src/render/modes/ryo/`, `src/core/chart/ghosts.ts`, `tools/basschart.ts` |
| Tela de resultado com stickers, opções próprias | ⏳ ainda é o painel simples / o laboratório | `src/ui/GameView.svelte`, `src/ui/Lab.svelte` |

**Testes:** 61 passando (`npm test`). Tipos, lint e build limpos.

## Controles

- **Jogo:** D F J K (configurável), Espaço = Fever, Esc = pausa (com volume), ` = reiniciar.
- **Nijika (bateria):** D chimbal, F caixa, J tom, K prato, **Espaço = bumbo**, **Enter = Fever**.
- **Ryo (baixo):** D F J K = cordas Mi Lá Ré Sol; rosa = slap (as 2 teclas juntas); × = ghost note (opcional, só no Groove Zone).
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
11. **Ryo não foi jogada no teclado**, só no autoplay. Falta sentir: o groove (±8 ms = 100%, ±38 ms = 0%) é justo? As ghost notes (±0,1 s) acertam fácil? Os sons de corda e o som de acerto das ghosts nunca foram ouvidos.
12. **Charts `bass-*` são rascunhos**: o bumbo vaza na faixa grave, então algumas notas podem ser bumbo e não baixo; a corda vem da altura estimada, que erra em trechos embolados. O Fácil tem ~30% de holds. Revise no editor.
13. **Ghost notes no Hard** quase não aparecem (o trecho mais denso tem pouco espaço). No Fácil e no Normal aparecem 20–30 por música.

## Próximos passos sugeridos (em ordem)

1. **Jogar a Ryo** (Normal, uma música com o Groove Zone cedo: Nani ga Warui no Normal começa aos ~1 s) e ouvir os sons de corda.
2. **Jogar o modo da Bocchi a sério** (Hard com slides e bends) e anotar o que incomoda.
3. **Jogar a Nijika** (Normal/Hard) e ouvir os sons de bateria; ajustar o gerador se o groove estiver estranho.
4. **Kita (voz)**: karaokê com microfone + modo com teclas, no mesmo chart de melodia (ver a seção do próximo chat). É a mais arriscada: a melodia precisa ser desenhada no editor.
5. **Momento especial da Nijika** (como a câmera da Bocchi e o Groove Zone da Ryo): hoje ela só tem o "VIRADA!".
6. **Tela de resultado e tela de opções** no tema do armário.
7. **Timing com vários BPMs no editor** (resolve a Nani ga Warui).

## Para uma nova sessão do Claude

Leia este arquivo e o `PLANO.md` (seção 5b). Rode `npm test` para confirmar o estado. Para testar no navegador interno: **zere o volume no localStorage antes** e feche o painel depois, porque o áudio sai no fone do usuário.

## Próximo chat: protótipo da Kita (voz)

**Ponto de partida:** `main` no commit `5e4b9c5` (modo da Ryo). Crie o branch `prototype/kita-voice` a partir da `main`.

**Decidido com o usuário (2026-11-28): a Kita é karaokê, com dois jeitos finais de jogar.**
- **Karaokê** (microfone): cantar a melodia.
- **Normal** (sem microfone, para quem não quer cantar): teclas.
- Os dois leem **o mesmo chart de melodia**: cada nota com início, duração e altura (nota MIDI). Mapear a música uma vez serve aos dois.

**Como o karaokê pontua** (proposta, ainda não validada):
- Microfone pelo `getUserMedia` (funciona no localhost) e detecção de altura (autocorrelação/YIN) a cada ~20–40 ms.
- Cada nota de melodia vale pela **% do tempo afinado** (±1 semitom). No fim da nota isso vira kessoku/perfect/great/good/miss, e score, HP, Fever e combo seguem iguais aos outros modos.
- **Oitava não importa** (vozes graves e agudas pontuam igual).
- O atraso do microfone (~30–80 ms) pesa pouco porque a nota é julgada pela duração, mas vale uma calibração própria, como a do teclado.

**Modo normal (teclas):** a altura de cada nota vira uma tecla D F J K pela posição na música (como as cordas da Ryo) e notas longas viram hold. A alternativa do PLANO era guiar uma linha com as setas. Se o navegador negar o microfone, o jogo cai neste modo.

**Riscos a resolver no protótipo:**
1. **De onde vem a melodia.** O áudio é o mix inteiro (sem voz separada), então a extração automática sai imprecisa. Plano: desenhar no editor (notas com altura) a partir de um rascunho automático. Separar a voz (Demucs) é possível, mas pesado de instalar nesta máquina.
2. **Eco:** sem fone, o microfone escuta a música, inclusive a voz da própria Kita, e pontua a gravação. **Fone de ouvido é requisito**, com aviso na tela.
3. **Letra:** karaokê pede letra. Ela teria de ser digitada e sincronizada pelo usuário e ficar **fora do git**, como as músicas.
4. **Momento especial da Kita:** ainda a definir (ideia: refrão em que segurar a nota afinada vale mais).

**Ordem sugerida:** primeiro um teste rápido de microfone na máquina do usuário (a detecção de altura acompanha a voz dele?); depois, variantes do **visual do karaokê**, com o modo de teclas saindo do mesmo desenho; um chart de melodia curto feito à mão (um refrão) basta para o protótipo.

**O que o usuário gostou e não gostou nos protótipos:**
- Visual **simples, limpo e sem poluição**, mas não simples demais: na Ryo, achou o "holofote" (E1) básico e preferiu as cordas abrindo com ondas (E2).
- Quer leitura fácil: **notas numa direção só, com as teclas na mesma ordem da tela**. Achou a pista deitada da Ryo (A) bonita mas difícil, porque a ordem das cordas não batia com a das teclas.
- Cada personagem precisa de um **momento especial** nas partes fortes da música, parecido com a câmera girando da Bocchi mas não igual, e que **mude a jogabilidade** de um jeito que caiba em qualquer música (o "slap time" foi recusado porque nem toda música tem slaps seguidos).
- Não quer um modo parecido demais com outro (Bocchi: pista vertical neon com banda nos lados; Nijika: peças em arco; Ryo: cordas em pé).
- O que funcionou: variantes **bem diferentes entre si**, depois iterar a partir da escolha dele ("pega o A e deixa mais fácil", "esse tipo de direção").

**Como os protótipos foram montados** (o código está nos branches `prototype/nijika-drums` e `prototype/ryo-bass`):
- `src/ui/PrototypeSwitcher.svelte`: barra flutuante (← →) que troca `?variant=`, só em dev.
- `src/render/proto-<id>/variants.ts`: uma classe por variante implementando `GameRenderer`, com uma base comum (canvas 2D, julgamento, combo).
- `src/ui/GameView.svelte`: `protoOn = import.meta.env.DEV && settings.character === '<id>'`; escolhe a variante pela URL e troca o renderizador.
- Chart do instrumento gerado **em memória** a partir do de guitarra. Na Ryo, a tecla **M** forçava o momento especial para testar sem esperar.

**Testar no navegador interno:**
- O `npm run dev` do usuário costuma estar na porta 5173; o preview sobe na **5174**, que tem localStorage próprio.
- Antes de jogar: `localStorage['kessoku-beat:settings']` com `volume: {master:0, music:0, sfx:0}`, o personagem e `autoplay: true`. No fim, apague a chave e feche o painel.
- O painel roda a ~10–30 fps. **Não use o tempo do quadro para animações que dependem de duração** (o `dt` é limitado a 0,1 s e atrasa): conte pelo tempo da música.
- A Nani ga Warui tem o trecho de solo bem no começo: bom para testar momentos especiais.

**Outros avisos:**
- O `git push` foi bloqueado pela checagem de permissões: o usuário roda `git push` à mão (`main` e os branches `prototype/*` podem ter commits só locais).
- `models/` (o `.blend` da bateria) fica fora do git. O Blender portátil está em `C:\Users\daniel\tools\blender-4.2.3-windows-x64`.
- `GameView.svelte` e outros arquivos usam CRLF: edições por script precisam normalizar as quebras de linha. O prettier converte arquivos CRLF para LF.
- Em comandos do bash, nunca ponha texto com crases dentro de aspas duplas: vira substituição de comando. Use heredoc com `'EOF'`.
