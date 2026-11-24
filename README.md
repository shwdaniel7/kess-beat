# Kessoku Beat 2.0

Rhythm game de 4 lanes inspirado em _Bocchi the Rock!_. É uma reescrita do zero da versão 1 (`shwdaniel7/kessoku-beat`). O plano completo e o checklist de assets estão em [PLANO.md](PLANO.md).

**Stack:** Vite · TypeScript · Svelte 5 (UI) · PixiJS 8 (gameplay) · Web Audio API · Vitest

## Rodando

Requer Node 24+. Nesta máquina ele está em `C:\Users\daniel\tools\node` (versão portátil). Antes dos comandos, coloque-o no PATH da sessão:

```powershell
$env:Path = "C:\Users\daniel\tools\node;$env:Path"
```

| Comando                       | O que faz                                                              |
| ----------------------------- | ---------------------------------------------------------------------- |
| `npm install`                 | instala as dependências                                                |
| `npm run assets`              | gera `public/assets/` a partir de `assets-src/` (WebP + Opus/AAC)      |
| `npm run dev`                 | servidor de desenvolvimento                                            |
| `npm test`                    | testes (Vitest)                                                        |
| `npm run check`               | checagem de tipos (svelte-check)                                       |
| `npm run lint`                | ESLint                                                                 |
| `npm run build`               | build de produção em `dist/`                                           |
| `npm run charts:convert-v1`   | reconverte os charts da v1 → `<dif>-v1.json`                           |
| `npm run charts:auto [song…]` | gera Easy/Normal/Hard pelos ataques do áudio (**sobrescreve** edições) |

**Editor de charts:** no `npm run dev`, botão "Editar este chart" no laboratório. Ctrl+S grava direto em `src/content/charts/`.

## Pastas

```
assets-src/     originais (fora do git): audio/, images/, charts-v1/
public/assets/  gerado por `npm run assets` (fora do git)
src/core/       motor: relógio, áudio, input, charts, julgamento, score (sem DOM)
src/render/     PixiJS
src/ui/         telas em Svelte
src/content/    dados: músicas, personagens, loja
tools/          scripts (otimização de assets, conversor de charts)
```

## Aviso

Fan game sem fins comerciais. Músicas, personagens e artes de _Bocchi the Rock!_ pertencem a Aki Hamaji / Houbunsha / Aniplex.
