import { build } from 'vite';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = resolve(root, 'extension');
const dist = resolve(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(dist);
for (const item of ['icons', 'manifest.json', 'guide', 'popup']) {
  await cp(resolve(source, item), resolve(dist, item), {
    recursive: true,
    filter: (file) => !/\.[jt]s$/.test(file),
  });
}

// Chrome loads these in separate JS environments. Each entry must be self-contained.
for (const [entry, file] of Object.entries({
  'content/index': 'content.js',
  'background/worker': 'background/worker.js',
  'popup/popup': 'popup/popup.js',
  'guide/guide': 'guide/guide.js',
})) {
  await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: 'chrome110',
      minify: false,
      lib: {
        entry: resolve(source, entry + '.ts'),
        formats: ['iife'],
        name: 'ZetaWriter',
        fileName: () => file,
      },
    },
  });
}

// The standalone demo uses the same bundle as the extension's help page.
const asset = (file) => readFile(resolve(dist, 'guide', file), 'utf8');
const js = await asset('guide.js');
if (/<\/script/i.test(js)) throw Error('Unsafe closing script tag in demo');
const css = await asset('guide.css');
let html = (await asset('guide.html'))
  .replace('<script src="guide.js"></script>', () => '<script>\n' + js + '\n</script>')
  .replace('<link rel="stylesheet" href="guide.css">', () => '<style>' + css + '</style>');
for (const icon of ['dawn.svg', 'night.svg']) {
  html = html.replace(
    'src="' + icon + '"',
    'src="data:image/svg+xml;base64,' + Buffer.from(await asset(icon)).toString('base64') + '"',
  );
}
if (/<script src=|<link rel="stylesheet"/.test(html)) throw Error('Missing offline asset');
const demo = resolve(root, 'index.html');
if (process.argv.includes('--check-demo')) {
  // A source ZIP can be opened directly. Never overwrite a stale demo during tests.
  const existing = await readFile(demo);
  if (!existing.equals(Buffer.from(html, 'utf8'))) {
    throw new Error('index.html이 빌드 결과와 다릅니다. npm run build 후 index.html을 함께 커밋하세요.');
  }
} else {
  await writeFile(demo, html);
}
