// 이어 하기 (core/saveload.ts): 한 채팅의 지금 상태를 담아, 메시지가 하나도 없는 새 채팅에 덮었을 때 같은 상태로 읽히는가.
// 기록마다 「그 응답이 채팅에 있어야 산다」는 표시가 있어, 그대로 옮기면 새 채팅에서 전부 죽는다 — 담을 때 살아 있는 것만 「늘 사는」 꼴로 바꾸는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(join(tmpdir(), 'goei-saveload-'));
await build({
  entryPoints: ['src/core/saveload.ts', 'src/core/people/types.ts', 'src/core/people/store.ts', 'src/core/people/affinity.ts', 'src/core/items.ts', 'src/core/wallet.ts', 'src/core/points.ts', 'src/core/orders.ts', 'src/core/homeshop.ts', 'src/core/world/turns.ts', 'src/core/world/output.ts', 'src/core/world/engine.ts', 'src/core/journal/store.ts', 'src/core/statusctx.ts', 'src/core/people/select.ts'],
  outdir: dir, outbase: 'src', bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'silent', loader: { '.txt': 'text' },
});
const mod = async (n) => import(pathToFileURL(join(dir, `core/${n}.mjs`)));
const SL = await mod('saveload');
const T = await mod('people/types');
const S = await mod('people/store');
const A = await mod('people/affinity');
const I = await mod('items');
const W = await mod('wallet');
const P = await mod('points');
const O = await mod('orders');
const H = await mod('homeshop');
const TU = await mod('world/turns');
const WO = await mod('world/output');
const E = await mod('world/engine');
const J = await mod('journal/store');
const SC = await mod('statusctx');
const SE = await mod('people/select');

const msg = (role, data, chatId) => ({ role, data, chatId });
/** 앞 채팅: 응답 c1·c2 가 살아 있고, c9 는 지워진 응답 */
const oldChat = (scriptstate, extra = {}) => ({ message: [msg('user', '안녕', 'u1'), msg('char', '쟈알디가 "잘했다"고 말했다.', 'c1'), msg('user', '네', 'u2'), msg('char', '둘째 응답', 'c2')], scriptstate: { $st_faction: 'A00', ...scriptstate }, ...extra });
/** 새 채팅: 메시지 없음 */
const newChat = () => ({ message: [], scriptstate: {} });
const deps = (people = null) => ({ people, plugin: '0.0.0', walletStart: 140000 });
const move = (chat, people = null) => SL.applySave(newChat(), SL.parseSave(JSON.stringify(SL.buildSave(chat, deps(people)))));

const item = (id, name, anchor, extra = {}) => ({ id, name, desc: '', effect: '', use: false, state: 'ok', from: 'story', anchor, at: '2026-01-01', ...extra });

test('소지품: 살아 있는 물건만, 남은 횟수 그대로, 판·치운·지워진 응답의 물건은 빠진다', () => {
  const items = {
    list: [
      item('a', '손전등', 'c1'),
      item('b', '붕대', 'c1', { use: true, uses: 5 }),
      item('c', '지워진 응답의 물건', 'c9'),
      item('d', '판 물건', 'c1', { soldAt: 'c2' }),
      item('e', '두고 온 가방', 'c1', { outHow: 'left', outAt: 'c2', place: '로비' }),
      item('f', '직접 넣은 것', '', { from: 'manual' }),
      item('g', '바뀐 설명', 'c1', { desc: '새 설명', edits: [{ at: 'c9', was: { desc: '옛 설명' } }] }),
      item('h', '장착한 칼', 'c1', { equip: 'weapon', slot: 0 }),
    ],
    log: [
      { id: 'l1', name: '붕대', what: 'use', by: 'use', anchor: 'c2', item: 'b', n: 2, at: '' },
      { id: 'l2', name: '붕대', what: 'use', by: 'use', anchor: 'c9', item: 'b', n: 1, at: '' },
    ],
  };
  const chat = oldChat({ ...I.itemsVars(items) });
  const before = I.liveItemsOf(I.readItems(chat.scriptstate), chat);
  const next = move(chat);
  assert.deepEqual(I.readItems(next.scriptstate).log.filter((l) => !l.id.startsWith('lg_carry_')).map((l) => l.id), ['l1'], '살아 있는 기록 줄은 따라오고 지워진 응답의 줄은 빠진다');
  const it = I.readItems(next.scriptstate);
  const after = I.liveItemsOf(it, next);
  assert.deepEqual(after.map((e) => e.name).sort(), before.map((e) => e.name).sort());
  assert.deepEqual(after.map((e) => e.name).sort(), ['바뀐 설명', '붕대', '손전등', '장착한 칼', '직접 넣은 것'].sort());
  const alive = W.aliveAnchors(next);
  assert.equal(I.itemLeft(it, after.find((e) => e.name === '붕대'), alive), 3, '지워진 응답의 사용은 세지 않고, 살아 있는 사용 2회만 뺀 3');
  assert.equal(after.find((e) => e.name === '바뀐 설명').desc, '옛 설명', '지워진 응답이 바꾼 설명은 옛 값으로');
  assert.equal(after.find((e) => e.name === '장착한 칼').slot, 0, '장착 칸 그대로');
  assert.ok(after.every((e) => e.anchor === ''), '기준 응답 없이');
  assert.equal(I.outItems(it, alive).map((e) => e.name).join(), '두고 온 가방', '두고 온 물건은 숨긴 채 따라온다');
  assert.ok(!it.list.some((e) => e.name === '판 물건' || e.name === '지워진 응답의 물건'));
});

test('가계부·포인트: 살아 있는 거래 줄이 줄째로 따라오고 잔고가 같다 (지워진 응답의 줄은 빠진다)', () => {
  const wallet = { start: 100000, log: [
    { id: 'w1', anchor: 'c1', amount: -3000, memo: '택시', src: 'story', at: '' },
    { id: 'w2', anchor: 'c9', amount: -50000, memo: '지워진 응답의 지출', src: 'story', at: '' },
    { id: 'w3', anchor: '', amount: 500, memo: '직접', src: 'manual', at: '' },
  ] };
  const points = { start: 0, log: [{ id: 'p1', anchor: 'c2', amount: 120, memo: '실적', src: 'story', at: '' }] };
  const chat = oldChat({ ...W.walletVars(wallet), ...P.pointsVars(points) });
  const next = move(chat);
  assert.equal(W.walletBalance(W.readWallet(next.scriptstate), W.aliveAnchors(next)), 97500);
  assert.deepEqual(W.liveWallet(W.readWallet(next.scriptstate), W.aliveAnchors(next)).map((e) => e.memo), ['택시', '직접'], '새 채팅에서 살아 있는 줄로 읽힌다');
  assert.deepEqual(P.readPoints(next.scriptstate).log.map((e) => e.memo), ['실적']);
  assert.equal(W.walletBalance(P.readPoints(next.scriptstate), W.aliveAnchors(next)), 120);
});

test('상황판: 지금 읽히는 응답의 결과가 새 채팅의 바탕이 된다 (지워진 응답의 결과는 버린다)', () => {
  const w = (name) => E.serializeWorld({ ...E.emptyWorld(), minute: 600, an: [{ loc: '02-1', name, state: '활성', grade: 'B', deploy: '', kind: 'preset', origin: 'auto', presetName: name, since: 500, born: 480, exploring: false, startKey: 'c1' }] });
  const turns = { v: 1, base: { k: '', w: w('바탕 괴이'), f: 'A00', p: 'A00', a: '관리국' }, list: [{ k: 'c2', w: w('명일 아파트'), f: 'A00', p: 'A00', a: '관리국' }, { k: 'c9', w: w('지워진 응답의 괴이'), f: 'C00', p: 'C00', a: '백일몽' }], last: 'c9' };
  const chat = oldChat({ $st_faction: 'C00', $st_pick: 'C00', $ib_affiliation: '백일몽', $st_anomaly_on: '1', [WO.WORLD_KEY]: w('지워진 응답의 괴이'), [TU.TURNS_KEY]: TU.serializeTurns(turns) });
  const save = SL.buildSave(chat, deps());
  assert.equal(save.head.active, 1);
  assert.equal(save.head.minute, 600);
  const next = SL.applySave(newChat(), SL.parseSave(JSON.stringify(save)));
  const world = WO.readWorld(next);
  assert.equal(world.an[0].name, '명일 아파트');
  assert.equal(world.minute, 600);
  assert.equal(next.scriptstate.$st_faction, 'A00', '소속도 지금 읽히는 응답의 것');
  assert.equal(next.scriptstate.$ib_affiliation, '관리국');
  const store = TU.readTurns(next.scriptstate[TU.TURNS_KEY]);
  assert.equal(store.list.length, 0);
  assert.equal(TU.deadTurnKeys(next).size, 0, '사라진 응답으로 보이는 것이 없다');
});

test('일지·보고서: 지금 보이는 줄만, 새 채팅에서 가려지지 않게', () => {
  const row = (id, anchor, cause) => ({ id, kind: 'an', name: id, loc: '02-1', at: 600, since: 500, born: 480, idx: 3, anchor, mine: true, cause, agents: [], result: '처리 완료' });
  const rpt = (id, anchor, cause) => ({ id, no: 'RPT-0101-01', full: true, mine: true, kind: 'an', cause, head: { name: id, loc: '02-1', born: 480, since: 500, at: 600, duration: 100 }, trail: [], agents: [], result: '끝', idx: 3, anchor, fromKey: 'c1', statusKey: 'x', savedAt: '2026-01-01' });
  const turns = { v: 1, base: null, list: [{ k: 'c2', w: '', f: '', p: '', a: '' }, { k: 'c9', w: '', f: '', p: '', a: '' }], last: 'c9' };
  const chat = oldChat({ [TU.TURNS_KEY]: TU.serializeTurns(turns), ...J.recordVars({ v: 1, rows: [row('산 줄', 'c2', 'model'), row('죽은 줄', 'c9', 'model'), row('손으로 끝냄', 'c9', 'manual')] }, { v: 1, items: [rpt('산 보고서', 'c2', 'model'), rpt('죽은 보고서', 'c9', 'ttl')] }) });
  assert.deepEqual(J.liveJournal(chat).rows.map((r) => r.id), ['산 줄', '손으로 끝냄']);
  const next = move(chat);
  assert.deepEqual(J.liveJournal(next).rows.map((r) => r.id), ['산 줄', '손으로 끝냄']);
  assert.deepEqual(J.liveReports(next).items.map((r) => r.id), ['산 보고서']);
  assert.ok(J.readJournal(next).rows.every((r) => r.anchor === '' && r.idx === -1));
  assert.ok(J.readReports(next).items.every((r) => r.fromKey === undefined && r.statusKey === undefined), '채팅 속 카드 자리표는 뗀다');
});

test('주문: 안 받은 주문만 따라오고 새 채팅에서 살아 있다. 홈쇼핑 호출 턴은 새 채팅의 턴으로 옮긴다', () => {
  const shopItem = { name: '우주 라면', desc: '', effect: '', use: true };
  const cos = [
    { id: 'o1', anchor: 'c1', price: 100, hours: 2, orderedAt: 500, orderedKey: 'c1', item: shopItem },
    { id: 'o2', anchor: 'c9', price: 100, hours: 2, orderedAt: 500, orderedKey: 'c9', item: shopItem },
    { id: 'o3', anchor: 'c1', price: 100, hours: 2, orderedAt: 500, orderedKey: 'c1', item: shopItem, taken: true, takenKey: 'c2' },
  ];
  const bm = [{ id: 'b1', anchor: 'c2', price: 30, item: shopItem, reqKey: 'c2' }];
  const hs = [
    { id: 'h1', item: shopItem, n: 1, how: '', pay: 'appear', anchor: 'c1', turn: 1, dues: [5], owe: 7, boxId: 'box1', openKey: 'c2' },
    { id: 'h2', item: shopItem, n: 0, how: '', pay: 'money', anchor: 'c2', turn: 2, dues: [], boxId: 'box2' },
    { id: 'h3', item: shopItem, n: 0, how: '', pay: 'money', anchor: 'c9', turn: 2, dues: [], boxId: 'box3' },
  ];
  const chat = oldChat({ [O.COS_ORDERS_KEY]: JSON.stringify(cos), [O.BM_ORDERS_KEY]: JSON.stringify(bm), ...H.ordersVars(hs) });
  const next = move(chat);
  const alive = W.aliveAnchors(next);
  assert.deepEqual(O.liveOrders(next.scriptstate, alive).map((o) => o.id), ['o1']);
  assert.deepEqual(O.bmWaiting(next.scriptstate, alive).map((o) => o.id), ['b1']);
  assert.equal(O.readBmOrders(next.scriptstate)[0].reqKey, undefined, '받으러 간 표시는 뗀다');
  const live = H.liveOrders(next.scriptstate, alive);
  assert.deepEqual(live.map((o) => o.id), ['h1', 'h2']);
  assert.equal(H.orderOpened(live[0], alive), true, '앞 채팅에서 연 상자는 연 채로');
  assert.equal(H.orderOpened(live[1], alive), false, '안 연 상자는 안 연 채로');
  // 앞 채팅은 유저 전송 2번째, 새 채팅은 0번째: 3턴 뒤 호출(5)은 새 채팅의 3턴
  assert.deepEqual(live[0].dues, [3]);
  assert.equal(live[0].owe, 5);
});

test('인물 기록: 살아 있는 항목·호감 계기만 따라오고, 새 채팅에서 호감 값이 같다', () => {
  const entry = (id, text, anchor, extra = {}) => ({ id, text, src: 'story', anchor, seq: 0, ...extra });
  const cue = (id, cueName, anchor, seq, extra = {}) => ({ id, anchor, seq, src: 'story', who: '쟈알디', kind: 'cue', cue: cueName, reason: 'r', ...extra });
  const person = { name: '쟈알디', faction: 'A00', seeded: { from: 'none', at: '' }, slots: {
    personality: [entry('e1', '무뚝뚝하다', 'c1', { quote: '잘했다' }), entry('e2', '지워진 응답의 항목', 'c9'), entry('e3', '인용이 사라진 항목', 'c1', { quote: '없는 인용' }), entry('e4', '처음 설정', '#0', { src: 'seed' })],
  }, affinity: { base: 10 }, address: { toUser: '요원', register: '반말' }, express: 1, aliases: [], axes: T.DEFAULT_AXES(), axesFrom: 'default', patterns: [], candidates: {}, origin: 'c1' };
  const store = { ...T.emptyStore(), people: { 쟈알디: person }, log: [cue('k1', '헌신', 'c1', 0), cue('k2', '헌신', 'c1', 1), cue('k3', '도움', 'c2', 0), cue('k4', '헌신', 'c9', 0)], read: { c1: 'h' }, pending: { 누구: { anchor: 'c2', aliases: [] } }, scene: { c2: ['쟈알디'] } };
  const chat = oldChat({}, { [T.PEOPLE_KEY]: store });
  const before = A.affinityOf(person, S.liveChanges(store, S.liveness(chat)));
  assert.equal(before, 10 + 10 + 3, '앞 채팅: c1 의 헌신 둘은 메시지당 상한 10, c2 도움 3, 지워진 c9 는 안 셈');
  const next = move(chat, store);
  const s2 = S.peopleStore(next);
  const live2 = S.liveness(next);
  assert.equal(A.affinityOf(s2.people.쟈알디, S.liveChanges(s2, live2)), before, '메시지당 상한이 원래 묶음대로 세어져 값이 같다');
  assert.deepEqual(S.liveEntries(s2.people.쟈알디.slots.personality, live2).map((e) => e.text), ['무뚝뚝하다', '처음 설정']);
  assert.equal(s2.people.쟈알디.origin, undefined, '처음 만든 응답 표시는 뗀다 (없는 응답 때문에 인물이 지워지지 않게)');
  assert.deepEqual(s2.read, {});
  assert.deepEqual(s2.pending, {});
  assert.equal(s2.scene, undefined);
  assert.equal(S.dropGoneChanges(s2, next), 0, '새 채팅의 정리에서 지워지는 변경이 없다');
});

test('세이브 파일: 대화 글은 담지 않는다. 다른 파일은 알려 준다', () => {
  const chat = oldChat({ $st_faction: 'A00', $st_player: 'P001', $st_lang: 'ko' });
  const text = JSON.stringify(SL.buildSave(chat, deps()));
  assert.ok(!text.includes('잘했다') && !text.includes('둘째 응답'), '메시지 글이 파일에 없다');
  const next = SL.applySave({ message: [], scriptstate: { $st_faction: 'D00', $keep: '1' } }, SL.parseSave(text), { $seed_lore: '' });
  assert.equal(next.scriptstate.$st_faction, 'A00', '소속은 파일의 것으로 덮는다');
  assert.equal(next.scriptstate.$st_player, 'P001');
  assert.equal(next.message.length, 0);
  assert.throws(() => SL.parseSave('{"a":1}'), SL.SaveError);
  assert.throws(() => SL.parseSave('글'), SL.SaveError);
  assert.throws(() => SL.parseSave(JSON.stringify({ kind: 'goei-save', v: 99, head: {}, vars: {} })), SL.SaveError);
});

test('상태창: 마지막 응답의 줄이 따라와, 응답이 없는 새 채팅의 첫 요청에 직전 상태로 들어가고 동행이 장면 인물로 잡힌다', () => {
  const line = '[▣|2025.03.14|10:20 AM|☀️|12°C|서울 종로구 관리국 본부 로비|없음|쟈알디|없음|관리국/신입|140000]';
  const chat = oldChat({});
  chat.message[1].data += '\n[▣|2025.03.14|10:00 AM|☀️|12°C|옛 위치|없음|없음|없음|관리국/신입|140000]';
  chat.message[3].data += '\n' + line;
  const save = SL.buildSave(chat, deps());
  assert.ok(!JSON.stringify(save).includes('둘째 응답'), '줄만 옮기고 응답 글은 안 옮긴다');
  const next = SL.applySave(newChat(), SL.parseSave(JSON.stringify(save)));
  const carried = next.scriptstate.$st_carried_status;
  assert.equal(carried, line);
  const req = [{ role: 'system', content: '지침' }, { role: 'user', content: '이어서 간다' }];
  const out = SC.withStatusBlock(req, '', { cols: ['date', 'time', 'weather', 'temp', 'place', 'target', 'companions', 'deployed', 'identity', 'wallet'], wallet: 140000, carried });
  const block = out.find((m) => m.content.startsWith(SC.statusHead()));
  assert.ok(block && block.content.includes('서울 종로구 관리국 본부 로비') && block.content.includes('10:20 AM'), '직전 상태 블록에 받아 온 줄');
  assert.equal(out.indexOf(block), 1, '마지막 사용자 메시지 앞');
  // 응답에 상태창이 생기면 그 줄이 이긴다
  const later = SC.withStatusBlock([{ role: 'assistant', content: '답\n[▣|2025.03.14|11:00 AM|☀️|12°C|새 위치|없음|없음|없음|관리국/신입|140000]' }, { role: 'user', content: '다음' }], '', { cols: ['date', 'time', 'place'], carried });
  assert.ok(later.some((m) => m.content.includes('새 위치')) && !later.some((m) => m.content.includes('본부 로비')));
  const store = { ...T.emptyStore(), people: { 쟈알디: { name: '쟈알디' } } };
  const match = (t) => (t.includes('쟈알디') ? ['쟈알디'] : []);
  assert.deepEqual(SE.scenePeople(next, store, match, { input: '이어서 간다' }), ['쟈알디'], '받아 온 줄의 동행');
  // 이어 받은 채팅을 응답 없이 다시 저장해도 줄이 남는다
  assert.equal(SL.buildSave(next, deps()).vars.$st_carried_status, line);
});

test('위키: 이 채팅에서 만든 문서가 따라오고, 새 채팅 로어북에 직접 넣은 항목은 그대로다', () => {
  const doc = { key: '', comment: 'WIKI｜명일 아파트', content: '[NW_PRIVATE_BEGIN]\n<lightboard-namuwiki>글</lightboard-namuwiki>\n[NW_PRIVATE_END]' };
  const chat = oldChat({}, { localLore: [doc, { key: 'x', comment: '내 메모', content: '앞 채팅의 내 로어북' }] });
  const save = SL.parseSave(JSON.stringify(SL.buildSave(chat, deps())));
  assert.deepEqual(save.wiki.map((e) => e.comment), ['WIKI｜명일 아파트'], '위키 문서만 담는다');
  const mine = { key: '요약', comment: '수동 요약', content: '지금까지의 줄거리' };
  const next = SL.applySave({ message: [], scriptstate: {}, localLore: [mine, { key: '', comment: 'WIKI｜옛 문서', content: 'x' }] }, save);
  assert.deepEqual(next.localLore.map((e) => e.comment), ['수동 요약', 'WIKI｜명일 아파트']);
});

test('줄의 때: 거래·소지품 기록에 앞 채팅에서의 날짜·시각이 적혀 온다 (새 채팅에는 그때의 응답이 없다)', () => {
  const wallet = { start: 1000, log: [{ id: 'w1', anchor: 'c1', amount: -300, memo: '택시', src: 'story', at: '' }, { id: 'w3', anchor: '', amount: 5, memo: '직접', src: 'manual', at: '' }, { id: 'w2', anchor: 'c2', amount: -1, memo: '껌', src: 'story', at: '' }] };
  const items = { list: [item('a', '손전등', 'c2')], log: [{ id: 'l1', name: '손전등', what: 'get', by: 'story', anchor: 'c2', at: '' }] };
  const chat = oldChat({ ...W.walletVars(wallet), ...I.itemsVars(items) });
  chat.message[1].data += '\n[▣|2025.03.14|10:00 AM|☀️|12°C|로비|없음|없음|없음|관리국/신입|1000]';
  chat.message[3].data += '\n[▣|2025.03.15|01:20 PM|☀️|12°C|로비|없음|없음|없음|관리국/신입|700]';
  const next = move(chat);
  assert.deepEqual(W.readWallet(next.scriptstate).log.map((e) => [e.memo, e.rpDay, e.rpTime ?? '']), [['택시', '2025.03.14', '10:00'], ['직접', '2025.03.14', ''], ['껌', '2025.03.15', '13:20']]);
  const it = I.readItems(next.scriptstate);
  assert.equal(it.log[0].rpWhen, '2025.03.15 13:20');
  assert.equal(it.list[0].rpWhen, '2025.03.15 13:20');
  // 이어 받은 채팅을 다시 저장해도 때가 남는다
  const again = SL.applySave(newChat(), SL.parseSave(JSON.stringify(SL.buildSave(next, deps()))));
  assert.equal(W.readWallet(again.scriptstate).log[0].rpDay, '2025.03.14');
  assert.equal(I.readItems(again.scriptstate).log[0].rpWhen, '2025.03.15 13:20');
});
