// 진행 중인 채팅의 본 창·설정 창을 크기별로 열어 그림과 HTML 로 남긴다 (이어 하기 저장 단추 자리 그림용).
// 사용: node winshot.mjs [pc|phone] [acts: 'prefs-open,ed-tab=manage'] [inject.js]
import { open, STATES, sleep } from './lib.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
const mode = process.argv[2] || 'pc';
const acts = (process.argv[3] || '').split(',').filter(Boolean);
const inject = process.argv[4] ? readFileSync(process.argv[4], 'utf8') : '';
const phone = mode === 'phone';
const OUT = fileURLToPath(new URL(`./out/win-${mode}-${Date.now()}`, import.meta.url));
const t = await open({ out: OUT, ...(phone ? { width: 390, height: 844, touch: true } : { width: 1920, height: 1080 }) });
const act = (a, v) => t.F().evaluate(([a, v]) => { const b = document.createElement('button'); b.dataset.action = a; if (v != null) b.dataset.value = v; b.style.display = 'none'; (document.querySelector('.gw, .gx-panel, .gx') ?? document.body).appendChild(b); b.click(); b.remove(); }, [a, v]);
try {
  await t.setup(); await t.loadState(STATES + 'S-관리국-3턴.json'); await t.reload(); await sleep(800);
  await t.openWindow('.gx'); await sleep(1200);
  for (const a of acts) { const [k, v] = a.split('='); await act(k, v ?? null); await sleep(900); }
  await t.shot('win');
  writeFileSync(OUT + '/win.html', await t.F().evaluate(() => document.body.innerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/url\('blob:[^']*'\)/g, '')));
  if (inject) { await t.F().evaluate(inject); await sleep(500); await t.shot('win-mock'); }
  console.log(JSON.stringify({ mode, OUT }));
} catch (e) { console.log('ERR', String(e?.stack ?? e).slice(0, 800)); }
finally { await t.close?.(); process.exit(0); }
