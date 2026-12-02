// 시작 화면을 크기별로 열어 그림과 HTML 로 남긴다 (세이브·로드 자리 그림용). 사용: node startshot.mjs [pc|phone] [inject.js]
import { open, STATES, sleep } from './lib.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
const mode = process.argv[2] || 'pc';
const inject = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : '';
const phone = mode === 'phone';
const OUT = fileURLToPath(new URL(`./out/start-${mode}-${Date.now()}`, import.meta.url));
const t = await open({ out: OUT, ...(phone ? { width: 390, height: 844, touch: true } : { width: 1920, height: 1080 }) });
try {
  await t.setup(); await t.loadState(STATES + 'S-start.json'); await t.reload(); await sleep(800);
  await t.openWindow('.gx'); await sleep(1500);
  await t.shot('start');
  const html = await t.F().evaluate(() => document.querySelector('.gx')?.outerHTML ?? '');
  writeFileSync(OUT + '/start.html', html);
  if (inject) { await t.F().evaluate(inject); await sleep(500); await t.shot('start-load'); }
  console.log(JSON.stringify({ mode, OUT, len: html.length }));
} catch (e) { console.log('ERR', String(e?.stack ?? e).slice(0, 800)); }
finally { await t.close?.(); process.exit(0); }
