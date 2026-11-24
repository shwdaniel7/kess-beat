import { defineConfig, type Plugin } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Só no `npm run dev`: o editor salva charts direto em src/content/charts. */
function chartSaver(): Plugin {
  return {
    name: 'kessoku-chart-saver',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save-chart', (req, res) => {
        if (req.method !== 'POST') return void ((res.statusCode = 405), res.end());
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', async () => {
          try {
            const { key, chart } = JSON.parse(body);
            // trust boundary: o nome vira caminho de arquivo
            if (!/^[a-z0-9-]+$/.test(key) || !/^[a-z0-9-]+$/.test(chart?.song))
              throw new Error('nome inválido');
            const { writeChart, writeIndex } = await import('./tools/lib/songs.ts');
            await writeChart(chart, key); // valida antes de gravar
            await writeIndex();
            res.end('ok');
          } catch (e) {
            res.statusCode = 400;
            res.end(e instanceof Error ? e.message : String(e));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [svelte(), chartSaver()],
  // salvar um chart não deve recarregar a página (perderia o estado do editor);
  // o editor guarda a versão salva em memória (overrideChart em songs.ts)
  server: { watch: { ignored: ['**/src/content/charts/**'] } },
  resolve: {
    alias: {
      $core: r('./src/core'),
      $render: r('./src/render'),
      $ui: r('./src/ui'),
      $content: r('./src/content'),
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
  },
});
