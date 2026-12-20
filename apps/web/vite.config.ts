import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function offline(): Plugin {
  return {
    name: 'pps-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256');
        const assets = Object.keys(bundle)
          .filter((name) => !name.endsWith('.map'))
          .sort();
        for (const path of assets) {
          const part = bundle[path];
          if (part) hash.update(path).update(part.type === 'chunk' ? part.code : part.source);
        }
        const version = 'pps-shell-' + hash.digest('hex').slice(0, 16);
        const worker = readFileSync(new URL('./offline.js', import.meta.url), 'utf8');
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source:
            'const version=' +
            JSON.stringify(version) +
            ',assets=' +
            JSON.stringify(assets.map((name) => '/' + name)) +
            ';\n' +
            worker,
        });
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), offline()],
});
