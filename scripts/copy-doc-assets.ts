import { cpSync, existsSync, mkdirSync } from 'node:fs';

mkdirSync('mr-markdown-documentation/out/assets', { recursive: true });

for (const dir of ['textures', 'models', 'dso', 'catalog']) {
  const src = `mr-markdown-documentation/assets/${dir}`;
  if (existsSync(src)) {
    cpSync(src, `mr-markdown-documentation/out/assets/${dir}`, { recursive: true });
  }
}
