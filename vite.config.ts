import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import solid from '@solidjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

function listDistFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === '.DS_Store' || name === 'LICENSE' || name.endsWith('.map')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listDistFiles(full, base));
    else {
      const url = '/' + relative(base, full).replaceAll('\\', '/');
      if (url !== '/sw.js') out.push(url);
    }
  }
  return out.sort();
}

/** After the build, stamp sw.js with the hashed assets and a cache name that changes every deploy. */
function swPrecache(): Plugin {
  return {
    name: 'sw-precache',
    apply: 'build',
    closeBundle() {
      const dist = join(process.cwd(), 'dist');
      const swPath = join(dist, 'sw.js');
      const files = listDistFiles(dist);
      const precache = ['/', ...files.filter((url) => url !== '/index.html'), '/index.html'];
      const unique = [...new Set(precache)];
      const version = createHash('sha256').update(unique.join('\n')).digest('hex').slice(0, 8);
      const sw = readFileSync(swPath, 'utf8');
      const next = sw.replace(
        /\/\* SW_MANIFEST_START \*\/[\s\S]*?\/\* SW_MANIFEST_END \*\//,
        `/* SW_MANIFEST_START */\nconst CACHE_NAME = ${JSON.stringify(`juanes-${version}`)};\nconst PRECACHE = ${JSON.stringify(unique, null, 2)};\n/* SW_MANIFEST_END */`,
      );
      if (next === sw) throw new Error('sw.js is missing the SW_MANIFEST markers');
      writeFileSync(swPath, next);
    },
  };
}

export default defineConfig({
  plugins: [solid(), tailwindcss(), swPrecache()],
  optimizeDeps: { exclude: ['@ui-sdk/core'] },
  server: {
    port: 5174,
    host: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
});
