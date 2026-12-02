// 이어 하기: 진행한 채팅의 상태를 파일로 담아(core/saveload.ts buildSave) 리스AI 「새 채팅」에서 시작 화면 「이어 하기」로 불러온다.
// 본다: ① 시작 화면 단추·창 그림 ② 불러온 뒤 상황판·소지품·가계부·인물이 앞 채팅과 같은가 ③ 메시지가 0개인데 진행 중 화면인가
//       ④ 새 채팅 첫 요청이 앞 채팅의 다음 요청과 무엇이 다른가 (대화 글 말고 플러그인이 넣는 글)
// 사용: node resume.mjs [pc|phone] [상태파일 이름, 기본 S-관리국-3턴.json]
import { open, STATES, sleep, turn, world, reqText, saveJson, saveText } from './lib.mjs';
import { openItems, act } from '../H/hlib.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { writeFileSync, readFileSync } from 'node:fs';
const mode = process.argv[2] || 'pc';
const STATE = process.argv[3] || 'S-관리국-3턴.json';
const phone = mode === 'phone';
const OUT = fileURLToPath(new URL(`./out/resume-${mode}-${Date.now()}`, import.meta.url));
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const t = await open({ out: OUT, ...(phone ? { width: 390, height: 844, touch: true } : { width: 1920, height: 1080 }) });
const F = () => t.F();
const overflow = () => F().evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('.gx *')].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > w + 1).length; });
const txt = (n = 300) => F().evaluate((n) => (document.querySelector('.gx')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, n), n);
const nav = (v) => F().evaluate((v) => { const b = document.createElement('button'); b.dataset.action = 'nav-tab'; b.dataset.value = v; b.style.display = 'none'; document.querySelector('.gx').appendChild(b); b.click(); b.remove(); }, v).then(() => sleep(1000));

await build({ entryPoints: ['src/core/saveload.ts', 'src/core/items.ts', 'src/core/wallet.ts'], absWorkingDir: ROOT, outdir: OUT + '/core', outbase: 'src/core', bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent', loader: { '.txt': 'text' } });
const SL = await import(pathToFileURL(OUT + '/core/saveload.mjs'));
const I = await import(pathToFileURL(OUT + '/core/items.mjs'));
const W = await import(pathToFileURL(OUT + '/core/wallet.mjs'));
const read = (st) => {
  const chat = { message: st.message, scriptstate: st.scriptstate };
  const alive = W.aliveAnchors(chat);
  const ppl = st.people?.people ?? {};
  return {
    messages: st.message.length,
    items: I.readItems(st.scriptstate).list.filter((e) => !e.outHow && (!e.anchor || alive.has(e.anchor))).map((e) => `${e.name}×${e.uses ?? ''}`).sort(),
    balance: W.walletBalance(W.readWallet(st.scriptstate, 0), alive),
    walletLog: W.liveWallet(W.readWallet(st.scriptstate, 0), alive).map((e) => `${e.memo}:${e.amount}`),
    itemLog: I.readItems(st.scriptstate).log.filter((l) => !l.anchor || alive.has(l.anchor)).map((l) => `${l.what}:${l.name}`),
    people: Object.keys(ppl).sort(),
    peopleEntries: Object.values(ppl).reduce((n, p) => n + Object.values(p.slots ?? {}).reduce((m, l) => m + l.length, 0), 0),
  };
};
const boardOf = (w) => ({ minute: w?.minute, an: (w?.an ?? []).map((x) => `${x.name}:${x.state}`), inc: (w?.inc ?? []).map((x) => `${x.name}:${x.state}`), ms: (w?.ms ?? []).map((x) => `${x.name}:${x.state}`), ag: (w?.ag ?? []).length });
const PROBE = '복도 끝 자판기 앞에서 잠깐 숨을 돌린다.';
const out = { mode, OUT, STATE };
try {
  // ── 앞 채팅: 물건 하나 직접 넣고 한 턴 진행
  await t.setup(); await t.loadState(STATES + STATE); await t.reload(); await sleep(800);
  await openItems(t); await act(t, 'items-add'); await F().locator('[name="name"]').fill('시험용 손전등'); await F().locator('[name="uses"]').fill('3'); await F().locator('[name="weight"]').fill('0.3'); out.addItem = await act(t, 'items-save', ''); await t.closeWindow();
  const st3 = await t.chatState(true);
  const lastStatus = [...st3.message].reverse().map((m) => (String(m.data).match(/\[▣\|[^\n]*\]/) ?? [])[0]).find(Boolean) ?? '';
  const sv = lastStatus.slice(1, -1).split('|');
  await turn(t, { prose: '쟈알디가 무전기를 내려놓았다.\n\n"명일 아파트는 격리 끝났다. 수고했어. 택시비 3,000원은 네가 냈지."', status: { balance: '137000' }, mutate: (w) => w.map((x) => (x.startsWith('[AN|') && x.includes('명일 아파트') ? x.replace('|활성|', '|격리|') : x)) }, null, '현장 정리를 지켜본다.');
  const oldSt = await t.chatState(true);
  out.old = { ...read(oldSt), board: boardOf(await world(t)), lastStatusBefore: lastStatus };
  // ── 파일 만들기 (저장 단추가 부를 함수 그대로)
  // ── 파일 만들기: 설정 「점검 → 저장·불러오기」의 「파일로 저장」 단추를 실제로 눌러 내려받는다
  await t.openWindow('.gx'); await sleep(1200);
  await F().evaluate(() => { const b = document.createElement('button'); b.dataset.action = 'prefs-open'; b.style.display = 'none'; document.querySelector('.gx').appendChild(b); b.click(); b.remove(); }); await sleep(1200);
  const edAct = (a, v) => F().evaluate(([a, v]) => { const b = document.createElement('button'); b.dataset.action = a; if (v != null) b.dataset.value = v; b.style.display = 'none'; document.querySelector('.gw').appendChild(b); b.click(); b.remove(); }, [a, v ?? null]).then(() => sleep(1000));
  await edAct('ed-tab', 'manage'); await edAct('ed-node', 'manage:backup');
  await F().locator('[data-action="man-resume-save"]').scrollIntoViewIfNeeded().catch(() => {});
  await t.shot('0-저장줄'); out.saveOverflow = await F().evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('.gw *')].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().right > w + 1).length; });
  let json = '';
  try {
    const [dl] = await Promise.all([t.page.waitForEvent('download', { timeout: 10000 }), F().locator('[data-action="man-resume-save"]').click()]);
    out.downloadName = dl.suggestedFilename();
    json = readFileSync(await dl.path(), 'utf8');
  } catch (e) { out.downloadErr = String(e.message).slice(0, 200); }
  await sleep(600); await t.shot('0-저장누름');
  await edAct('ed-close');
  await t.closeWindow().catch(() => {});
  if (!json) json = JSON.stringify(SL.buildSave({ message: oldSt.message, scriptstate: oldSt.scriptstate, goeiPeopleV1: oldSt.people }, { people: oldSt.people ?? null, plugin: JSON.parse(readFileSync(ROOT + 'package.json', 'utf8')).version, walletStart: 0 }));
  const save = JSON.parse(json);
  writeFileSync(OUT + '/save.json', json);
  out.file = { bytes: json.length, head: save.head, status: save.vars.$st_carried_status ?? null, hasProse: json.includes('무전기를 내려놓았다') || json.includes('현장 정리를 지켜본다') };
  // 앞 채팅에서 이어서 보냈다면 갔을 요청 (견줄 기준)
  const pOld = await turn(t, { prose: '자판기가 덜컹 소리를 냈다.' }, null, PROBE);
  saveText(OUT + '/req-old.txt', pOld.ok ? reqText(pOld.rec.body) : 'ERR');
  // ── 새 채팅 → 시작 화면 「이어 하기」
  await t.newChat(); await sleep(1200);
  const fresh = await t.chatState(true);
  out.fresh = { messages: fresh.message.length, vars: fresh.scriptKeys };
  await t.openWindow('.gx'); await sleep(1500);
  await t.shot('1-시작화면'); out.startOverflow = await overflow();
  out.openBtn = await act(t, 'resume-open'); await t.shot('2-창');
  await F().locator('input[data-change="resume-file"]').setInputFiles({ name: 'goei-이어하기.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await sleep(900); await t.shot('3-파일고름'); out.popText = await F().evaluate(() => document.querySelector('.gx-resume-card')?.innerText.replace(/\s+/g, ' ') ?? null); out.popOverflow = await overflow();
  out.go = await act(t, 'resume-go', null, { wait: 2500 });
  await t.shot('4-불러온뒤'); out.afterText = await txt(200);
  const newSt = await t.chatState(true);
  out.new = { ...read(newSt), board: boardOf(await world(t)), fmIndex: newSt.fmIndex, resumed: newSt.scriptstate?.$st_resumed };
  out.same = { board: JSON.stringify(out.new.board) === JSON.stringify(out.old.board), items: JSON.stringify(out.new.items) === JSON.stringify(out.old.items), balance: out.new.balance === out.old.balance, walletLog: JSON.stringify(out.new.walletLog) === JSON.stringify(out.old.walletLog), itemLog: JSON.stringify(out.new.itemLog) === JSON.stringify(out.old.itemLog), people: JSON.stringify(out.new.people) === JSON.stringify(out.old.people), peopleEntries: [out.old.peopleEntries, out.new.peopleEntries] };
  out.tabs = {};
  for (const v of ['board', 'map', 'mission', 'records', 'items', 'phone', 'settings']) { await nav(v); await t.shot(`5-${v}`); out.tabs[v] = { overflow: await overflow(), text: await txt(160) }; }
  const click = (a, v) => F().evaluate(([a, v]) => { const b = document.createElement('button'); b.dataset.action = a; b.dataset.value = v; b.style.display = 'none'; document.querySelector('.gx').appendChild(b); b.click(); b.remove(); }, [a, v]).then(() => sleep(900));
  await nav('items'); await click('items-sub', 'items'); await click('items-view', 'log'); await t.shot('5-items-log'); out.tabs['items-log'] = { overflow: await overflow(), text: await txt(300) };
  await click('items-view', 'grid'); await click('items-sub', 'wallet'); await t.shot('5-items-wallet'); out.tabs['items-wallet'] = { overflow: await overflow(), text: await txt(300) };
  await t.closeWindow();
  // 새로고침해도 진행 중 화면인가
  await t.reload(); await sleep(800); await t.openWindow('.gx'); await sleep(1200); out.afterReload = await txt(80); await t.closeWindow();
  // ── 새 채팅 첫 전송
  const pNew = await turn(t, { prose: '자판기가 덜컹 소리를 냈다.' }, null, PROBE);
  saveText(OUT + '/req-new.txt', pNew.ok ? reqText(pNew.rec.body) : 'ERR');
  if (pOld.ok && pNew.ok) {
    const blocks = (b) => (b.messages ?? []).map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)));
    const A = blocks(pOld.rec.body), B = blocks(pNew.rec.body);
    const lines = (arr) => new Set(arr.flatMap((c) => c.split('\n').map((l) => l.trim()).filter(Boolean)));
    const la = lines(A), lb = lines(B);
    out.req = { oldMsgs: A.length, newMsgs: B.length, oldChars: A.join('').length, newChars: B.join('').length };
    saveText(OUT + '/req-only-old.txt', [...la].filter((l) => !lb.has(l)).join('\n'));
    saveText(OUT + '/req-only-new.txt', [...lb].filter((l) => !la.has(l)).join('\n'));
  }
  const endSt = await t.chatState(true);
  out.afterTurn = { ...read(endSt), board: boardOf(await world(t)) };
  await t.openWindow('.gx'); await sleep(1200); await t.shot('6-첫턴뒤'); await t.closeWindow();
  out.errors = t.errors.splice(0).slice(0, 10);
  saveJson(OUT + '/result.json', out);
  console.log(JSON.stringify(out, null, 1));
} catch (e) { console.log('ERR', String(e?.stack ?? e).slice(0, 1200)); console.log(JSON.stringify(out, null, 1)); }
finally { await t.close?.(); process.exit(0); }
