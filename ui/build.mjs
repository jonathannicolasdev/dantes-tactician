// Builds ui/tactician.html: one file with the real engine, race packs and coastline inside. Works offline.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
// Only what the map uses goes in the page: no names, phone numbers or rules.
const slim = {
  name: 'slim-packs',
  setup(b) {
    b.onLoad({ filter: /packs[\\/].*\.json$/ }, ({ path }) => {
      const { marks, magneticVariation, typicalCurrent } = JSON.parse(readFileSync(path, 'utf8'));
      return { loader: 'json', contents: JSON.stringify({ marks, magneticVariation, typicalCurrent }) };
    });
  },
};
const r = await build({
  plugins: [slim],
  entryPoints: ['ui/app/main.js'],
  bundle: true,
  format: 'iife',
  write: false,
  target: 'es2022',
  loader: { '.json': 'json' },
  charset: 'utf8',
  minifyWhitespace: false,
});
const js = r.outputFiles[0].text.replaceAll('</script', '<\\/script');
writeFileSync(
  'ui/tactician.html',
  readFileSync('ui/index.src.html', 'utf8')
    .replace('/*CSS*/', () => readFileSync('ui/styles.css', 'utf8'))
    .replace('/*APP*/', () => js),
);
console.log('Built ui/tactician.html');
