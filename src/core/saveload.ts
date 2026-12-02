// 이어 하기 (사용자 2026-12-02): 한 채팅의 「지금 상태」를 파일 하나로 담고(buildSave), 새 채팅에서 읽어 그 상태로 시작한다(applySave).
// 설정 내보내기·가져오기(ui/editor/manage.ts)와는 다른 것이다. 대화 글은 담지 않는다 — 줄거리는 사용자가 로어북에 넣는 요약이 맡는다.
//
// 기록마다 「어느 응답이 만든 것인가」가 붙어 있고, 새 채팅에는 그 응답이 없다. 그대로 옮기면 지워진 응답의 기록으로 보고 사라진다.
// 그래서 담을 때 ① 지금 살아 있는 것만 골라 ② 기록마다 이미 있는 「응답과 상관없이 늘 사는」 꼴로 바꾼다. 읽고 쓰는 기존 코드는 그대로다.
//   상황판 → 응답별 결과의 「바탕」(core/world/turns.ts)        일지·보고서 → 기준 응답 없는 줄
//   소지품·주문 → 기준 응답 '' (직접 넣은 것과 같은 꼴)         가계부·포인트 → 거래 줄째로, 기준 응답 없이
//   인물 기록·호감 → 기준 응답 '#0' (처음 설정과 같은 자리)
import type { Chat, ScriptState } from './types';
import { chatSettingVars } from './settings';
import { TURNS_KEY, liveSnap, readTurns, serializeTurns } from './world/turns';
import { WORLD_KEY } from './world/output';
import { parseWorld, serializeWorld } from './world/engine';
import { liveJournal, liveReports, recordVars } from './journal/store';
import { ITEMS_VAR, itemLeft, itemsVars, liveItems, outItems, readItems, type Item, type ItemLog, type Items } from './items';
import { WALLET_VAR, aliveAnchors, liveWallet, readWallet, walletBalance, walletVars, type Wallet } from './wallet';
import { POINTS_VAR, pointsVars, readPoints } from './points';
import { BM_ORDERS_KEY, COS_ORDERS_KEY, liveBmOrders, liveOrders as liveCosOrders } from './orders';
import { HS_ORDERS_VAR, liveOrders as liveHsOrders, orderOpened, ordersVars as hsOrdersVars, type HsOrder } from './homeshop';
import { userTurns } from './request';
import { liveChanges, liveEntries, liveness, messageKey, type Liveness } from './people/store';
import { PEOPLE_KEY, emptyStore, type Change, type Entry, type PeopleStore, type Person } from './people/types';
import { FACTION_VAR_KEYS } from './factions';
import { UNLOCK_VAR } from './lore';
import { LOOK_KEY } from './looks';
import { GN_KEYFIG, GN_NICK, GN_RAW } from './gnet';
import { PH } from './phone';
import { CARRIED_STATUS_VAR, carriedStatus, findStatusTags, statusClock24 } from './world/status';
import { WIKI_PREFIX } from './wiki';
import type { LoreEntry } from './types';

export const SAVE_KIND = 'goei-save';
export const SAVE_VERSION = 1;

/** 파일 머리: 읽기 전에 사용자에게 보여 줄 것 */
export interface SaveHead {
  /** 담은 때 (ISO) */
  at: string;
  /** 담은 플러그인 판 */
  plugin: string;
  /** 소속 코드·고른 칸·플레이하는 요원 코드 */
  faction: string;
  pick: string;
  player: string;
  /** 세계 시각 (분, 모르면 null) */
  minute: number | null;
  /** 진행 중인 괴이·사건·특수 수, 인물 수, 물건 수, 잔고 */
  active: number;
  people: number;
  items: number;
  balance: number;
}

export interface SaveFile {
  kind: typeof SAVE_KIND;
  v: typeof SAVE_VERSION;
  head: SaveHead;
  /** 담을 때 앞 채팅의 유저 전송 횟수: 턴 번호로 적힌 것(홈쇼핑 호출 턴)을 새 채팅의 턴으로 옮길 때 쓴다 */
  turn: number;
  /** 채팅 변수 (설정 값 + 바꿔 담은 기록) */
  vars: Record<string, string>;
  /** 인물 기록 (없으면 빈 기록) */
  people: PeopleStore | null;
  /** 이 채팅에서 만든 위키 문서 (채팅 로어북 항목 그대로) */
  wiki: LoreEntry[];
}

/** 그대로 옮기는 채팅 변수: 시작할 때 고른 것 */
const START_KEYS = ['$st_faction', '$st_player', '$st_lang', '$st_fm', '$st_pick', '$st_lang_pick', '$st_fm_pick', '$ib_affiliation', '$st_points_on', '$st_anomaly_on', '$it_carry_pc', LOOK_KEY, ...FACTION_VAR_KEYS];
/** 그대로 옮기는 채팅 변수: 응답과 묶인 데가 없는 기록 (괴담톡·괴담넷·게시판 글, 상황판 브리핑 글, 푼 위키 문단) */
const PLAIN_KEYS = ['$an_report', '$in_report', '$ms_report', '$ag_report', UNLOCK_VAR, GN_RAW, GN_NICK, GN_KEYFIG, PH('state'), PH('contacts'), PH('bulletins'), PH('habits_list'), '$br_nick', '$br_login'];

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

// ── 줄마다의 때 ──

/** 응답마다 그때까지의 마지막 상태창 날짜·시각 (가계부·소지품 화면이 줄의 때를 찾는 셈과 같다). 옮긴 줄은 기준 응답이 없어 화면이 찾을 글이 없으니, 담을 때 줄에 적어 둔다 */
export interface RpTimes { day: Map<string, string>; time: Map<string, string>; when: Map<string, string>; lastDay: string; lastWhen: string }
export function rpTimes(chat: Chat): RpTimes {
  const out: RpTimes = { day: new Map(), time: new Map(), when: new Map(), lastDay: '', lastWhen: '' };
  let time = '';
  const read = (text: string) => {
    const tags = findStatusTags(text);
    if (!tags.length) return;
    const t = tags[tags.length - 1];
    out.lastDay = t.date.trim() || out.lastDay;
    time = statusClock24(t.time) || time;
    const d = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(t.date ?? '');
    const when = [d ? `${d[1]}.${d[2].padStart(2, '0')}.${d[3].padStart(2, '0')}` : (t.date ?? '').trim(), statusClock24(t.time)].filter(Boolean).join(' ');
    if (when) out.lastWhen = when;
  };
  read(carriedStatus(chat.scriptstate));
  (chat.message ?? []).forEach((m, i) => {
    read(String(m.data ?? ''));
    const k = messageKey(m, i);
    out.day.set(k, out.lastDay);
    out.time.set(k, time);
    out.when.set(k, out.lastWhen);
  });
  return out;
}

// ── 소지품 ──

/** 지금 가진 물건(과 두고 온·버린 물건)만, 기준 응답 없이. 소모품은 남은 횟수가 처음 횟수가 된다. 사용·처분 기록은 비운다 */
export function carryItems(it: Items, alive: Set<string>, rp?: RpTimes): Items {
  const whenOf = (x: { anchor: string; rpWhen?: string }): { rpWhen?: string } => { const w = x.rpWhen ?? (x.anchor ? rp?.when.get(x.anchor) : rp?.lastWhen); return w ? { rpWhen: w } : {}; };
  const strip = (e: Item): Item => {
    const { soldAt: _s, outHow: _h, outAt: _a, outKey: _k, backAt: _b, place: _p, mergedInto: _m, edits: _e, walletId: _w, ...rest } = e;
    return { ...rest, ...whenOf(e), anchor: '' };
  };
  const held = liveItems(it, alive).map((e) => {
    const left = itemLeft(it, e, alive);
    const base = strip(e);
    // 다 쓴 물건을 남겨 두는 설정이면 남은 0 인 줄도 온다: 처음 횟수는 1 이상이어야 하니 쓴 기록 한 줄(기준 응답 없음)로 0 을 만든다
    if (left === undefined) return { item: base, used: 0 };
    return left > 0 ? { item: { ...base, uses: left }, used: 0 } : { item: { ...base, uses: 1 }, used: 1 };
  });
  // 치운 물건(두고 옴·버림·잃음): 같은 물건으로 되찾을 수 있게 숨긴 채 옮긴다. 파괴된 것은 되살릴 일이 없어 뺀다
  const away = outItems(it, alive).filter((e) => e.outHow !== 'destroy' && !(e.soldAt && alive.has(e.soldAt))).map((e) => {
    const { backAt: _b, outKey: _k, soldAt: _s, mergedInto: _m, edits: _e, walletId: _w, ...rest } = e;
    const left = itemLeft(it, e, alive);
    return { ...rest, anchor: '', outAt: '', ...(left !== undefined && left > 0 ? { uses: left } : {}) } as Item;
  });
  const at = new Date().toISOString();
  return {
    list: [...held.map((h) => h.item), ...away],
    // 지난 기록은 보는 용도로만 옮긴다: 기준 응답·인용·물건 번호를 떼서 남은 횟수 셈과 되살리기 판정에 끼지 않게 한다 (횟수는 위에서 이미 남은 값으로 옮겼다)
    log: [
      ...it.log.filter((l) => !l.anchor || alive.has(l.anchor)).map((l) => {
        const { item: _i, quote: _q, key: _k, ...rest } = l as ItemLog & { key?: string };
        return { ...rest, ...whenOf(l), anchor: '' } as ItemLog;
      }),
      ...held.filter((h) => h.used).map((h) => ({ id: `lg_carry_${h.item.id}`, name: h.item.name, what: 'use' as const, by: 'use' as const, anchor: '', item: h.item.id, n: h.used, at })),
    ],
  };
}

// ── 가계부·포인트 ──

/** 살아 있는 거래 줄을 줄째로, 기준 응답 없이 (직접 넣은 거래와 같은 꼴 = 늘 산다). 인용은 응답 글이라 뗀다. 잔고는 그대로다 */
export function carryWallet(w: Wallet, alive: Set<string>, rp?: RpTimes): Wallet {
  let last = '';
  return {
    start: w.start,
    log: liveWallet(w, alive).map((e) => {
      const { quote: _q, ...rest } = e;
      // 화면과 같은 셈: 기준 응답이 있으면 그 응답의 날짜·시각, 직접 넣은 줄은 앞 줄 날짜
      const day = e.rpDay ?? (e.anchor ? rp?.day.get(e.anchor) ?? '' : last);
      const time = e.rpTime ?? (e.anchor ? rp?.time.get(e.anchor) ?? '' : '');
      last = day;
      return { ...rest, anchor: '', ...(day ? { rpDay: day } : {}), ...(time ? { rpTime: time } : {}) };
    }),
  };
}

// ── 인물 기록 ──

const CARRY_ANCHOR = '#0';
/** 살아 있는 항목만, 처음 설정과 같은 자리('#0')로. 인용은 그 응답에 있어야 사는 것이라 뗀다. 대체·합침 고리는 이미 반영됐으니 뗀다 */
function carryEntries(list: Entry[] | undefined, live: Liveness): Entry[] {
  return liveEntries(list, live).map((e, i) => {
    const { quote: _q, replaces: _r, from: _f, folded: _d, ...rest } = e;
    return { ...rest, anchor: CARRY_ANCHOR, seq: i };
  });
}

/**
 * 인물 기록을 새 채팅용으로: store 는 사라진 응답의 인물·이름 옮기기를 이미 정리한 사본 (host/people.ts livePeopleStore).
 * 살아 있는 항목·변경만 '#0' 으로 옮기고, 응답에 묶인 장부(읽음 표시·새 인물 후보·마지막 갱신·장면 인물·이름 옮기기 되돌림)는 비운다.
 * 호감 계기는 줄마다 그대로 옮긴다 — 메시지당 상한이 원래 묶음대로 세어지게 묶음(group)에 옛 기준 응답을 적는다.
 */
export function carryPeople(store: PeopleStore, chat: Chat): PeopleStore {
  const live = liveness(chat);
  const out = emptyStore();
  for (const [name, p] of Object.entries(store.people)) {
    const slots: Person['slots'] = {};
    for (const [slot, list] of Object.entries(p.slots)) {
      const kept = carryEntries(list, live);
      if (kept.length) (slots as Record<string, Entry[]>)[slot] = kept;
    }
    const candidates: Person['candidates'] = {};
    for (const [key, c] of Object.entries(p.candidates ?? {})) {
      // 모으는 중인 관찰은 「서로 다른 응답 몇 개」로 세는 것이라 옮기면 뜻이 없다: 끝난(승인·거절·되돌림) 것만 옮긴다
      if (c.status !== 'collecting') candidates[key] = { ...c, evidence: [] };
    }
    const { origin: _o, reviewTurn: _t, ...rest } = p;
    out.people[name] = { ...rest, slots, candidates };
  }
  out.factions = { ...store.factions };
  for (const [key, d] of Object.entries(store.docs)) {
    const entries = carryEntries(d.entries, live);
    if (entries.length) out.docs[key] = { ...d, entries };
  }
  out.log = liveChanges(store, live).map((c, i): Change => {
    const { quote: _q, ...rest } = c;
    return { ...rest, anchor: CARRY_ANCHOR, seq: i, group: c.group ?? c.anchor };
  });
  out.folded = { ...store.folded };
  if (store.identity) out.identity = { ...store.identity, anchor: CARRY_ANCHOR };
  out.ignored = [...store.ignored];
  if (store.migrated) out.migrated = [...store.migrated];
  return out;
}

/** 이 채팅에서 만든 위키 문서 (채팅 로어북의 위키 항목. 플레이어가 직접 넣은 로어북 항목은 담지 않는다) */
const wikiEntries = (chat: Chat): LoreEntry[] => (Array.isArray(chat.localLore) ? (chat.localLore as LoreEntry[]) : []).filter((e) => String(e?.comment ?? '').startsWith(WIKI_PREFIX));

// ── 담기 ──

export interface SaveDeps {
  /** 사라진 응답의 인물을 정리한 인물 기록 사본 (host/people.ts livePeopleStore). 인물 기록이 없으면 null */
  people: PeopleStore | null;
  /** 플러그인 판 */
  plugin: string;
  /** 가계부 시작 잔고 기본값 (장부가 아직 없을 때) */
  walletStart: number;
}

/** 이 채팅의 지금 상태를 파일 하나로 */
export function buildSave(chat: Chat, deps: SaveDeps): SaveFile {
  const ss = chat.scriptstate ?? {};
  const alive = aliveAnchors(chat);
  const vars: Record<string, string> = { ...chatSettingVars(ss) };
  for (const k of [...START_KEYS, ...PLAIN_KEYS]) if (ss[k] !== undefined && ss[k] !== null) vars[k] = str(ss[k]);

  // 상황판·소속: 지금 읽히는 응답의 결과 하나를 「바탕」으로 (지난 응답별 결과는 그 응답이 없는 새 채팅에서 쓸 데가 없다)
  const snap = liveSnap(readTurns(ss[TURNS_KEY]), chat);
  const world = parseWorld(snap ? snap.w : ss[WORLD_KEY]);
  const w = serializeWorld(world);
  const f = snap?.f || str(ss['$st_faction']);
  const p = snap?.p || str(ss['$st_pick']);
  const a = snap?.a || str(ss['$ib_affiliation']);
  if (str(ss[WORLD_KEY]) || snap) {
    vars[WORLD_KEY] = w;
    vars[TURNS_KEY] = serializeTurns({ v: 1, base: { k: '', w, f, p, a }, list: [], last: '' });
  }
  if (f) vars['$st_faction'] = f;
  if (p) vars['$st_pick'] = p;
  if (a) vars['$ib_affiliation'] = a;

  // 일지·보고서: 지금 보이는 줄만, 기준 응답 없이 (채팅 속 보고서 카드는 그 응답에 붙는 것이라 따라오지 않는다)
  const journal = liveJournal(chat);
  const reports = liveReports(chat);
  Object.assign(vars, recordVars(
    { v: 1, rows: journal.rows.map((r) => ({ ...r, anchor: '', idx: -1 })) },
    { v: 1, items: reports.items.map((r) => { const { fromKey: _f, statusKey: _s, ...rest } = r; return { ...rest, anchor: '', idx: -1 }; }) },
  ));

  // 상태창: 마지막 응답의 줄 하나 (날짜·시각·날씨·위치·동행·신분). 새 채팅에는 읽을 응답이 없어 줄째로 옮긴다
  let status = carriedStatus(ss);
  for (let i = (chat.message ?? []).length - 1; i >= 0; i--) {
    const m = chat.message[i];
    const tags = m?.role === 'char' ? findStatusTags(String(m.data ?? '')) : [];
    if (tags.length) {
      status = tags[tags.length - 1].raw.trim();
      break;
    }
  }
  if (status) vars[CARRIED_STATUS_VAR] = status;

  // 소지품
  const rp = rpTimes(chat);
  const items = carryItems(readItems(ss), alive, rp);
  if (str(ss[ITEMS_VAR])) Object.assign(vars, itemsVars(items));

  // 가계부·포인트: 지금 잔액이 시작 금액, 거래 줄은 비운다
  const wallet = readWallet(ss, deps.walletStart);
  const balance = walletBalance(wallet, alive);
  if (str(ss[WALLET_VAR])) Object.assign(vars, walletVars(carryWallet(wallet, alive, rp)));
  if (str(ss[POINTS_VAR])) Object.assign(vars, pointsVars(carryWallet(readPoints(ss), alive, rp)));

  // 주문: 아직 안 받은 것만 (받은 것은 물건이 소지품에 있다). 주문한 응답·받으러 간 응답 표시는 뗀다
  const cos = liveCosOrders(ss, alive).filter((o) => !o.taken).map((o) => { const { walletId: _w, takenKey: _t, ...rest } = o; return { ...rest, anchor: '', orderedKey: '' }; });
  if (cos.length) vars[COS_ORDERS_KEY] = JSON.stringify(cos);
  const bm = liveBmOrders(ss, alive).filter((o) => !o.taken).map((o) => { const { walletId: _w, takenKey: _t, reqKey: _r, ...rest } = o; return { ...rest, anchor: '' }; });
  if (bm.length) vars[BM_ORDERS_KEY] = JSON.stringify(bm);
  // 망상홈쇼핑: 주문한 응답 표시는 뗀다. 이미 연 상자는 「늘 연 것」(연 응답 '')으로 둔다. 호출 턴은 applySave 가 새 채팅의 턴으로 옮긴다
  const turn = userTurns(chat);
  const hs = liveHsOrders(ss, alive).map((o): HsOrder => { const { openKey: _k, ...rest } = o; return { ...rest, anchor: '', ...(orderOpened(o, alive) ? { openKey: '' } : {}) }; });
  if (hs.length) Object.assign(vars, hsOrdersVars(hs));

  const people = deps.people && Object.keys(deps.people.people).length + deps.people.log.length + Object.keys(deps.people.docs).length ? carryPeople(deps.people, chat) : null;
  return {
    kind: SAVE_KIND,
    v: SAVE_VERSION,
    head: {
      at: new Date().toISOString(),
      plugin: deps.plugin,
      faction: f,
      pick: p,
      player: str(ss['$st_player']),
      minute: world.minute,
      active: world.an.filter((e) => e.state === '활성').length + world.inc.filter((e) => e.state === '진행').length + world.ms.filter((e) => e.state === '출현').length,
      people: people ? Object.keys(people.people).length : 0,
      items: items.list.filter((e) => !e.outHow).length,
      balance,
    },
    turn,
    vars,
    people,
    wiki: wikiEntries(chat),
  };
}

// ── 읽기 ──

export class SaveError extends Error {}

/** 파일 글 → 세이브. 이어 하기 파일이 아니거나 깨졌으면 SaveError (사용자에게 보일 글) */
export function parseSave(text: string): SaveFile {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new SaveError('이어 하기 파일을 읽지 못했어요. 파일이 깨졌거나 다른 파일이에요.');
  }
  const s = o as Partial<SaveFile>;
  if (!s || typeof s !== 'object' || s.kind !== SAVE_KIND) throw new SaveError('이어 하기 파일이 아니에요.');
  if (s.v !== SAVE_VERSION) throw new SaveError('이 플러그인보다 새 판에서 만든 이어 하기 파일이에요. 플러그인을 업데이트해 주세요.');
  if (!s.vars || typeof s.vars !== 'object' || Array.isArray(s.vars) || !s.head || typeof s.head !== 'object') throw new SaveError('이어 하기 파일이 깨졌어요.');
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(s.vars as Record<string, unknown>)) if (k.startsWith('$') && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) vars[k] = String(v);
  if (!vars['$st_faction']) throw new SaveError('이어 하기 파일에 소속이 없어요.');
  const people = s.people && typeof s.people === 'object' && !Array.isArray(s.people) ? (s.people as PeopleStore) : null;
  const wiki = (Array.isArray(s.wiki) ? s.wiki : []).filter((e) => e && typeof e === 'object' && typeof e.content === 'string' && String(e.comment ?? '').startsWith(WIKI_PREFIX));
  return { kind: SAVE_KIND, v: SAVE_VERSION, head: s.head as SaveHead, turn: Number.isSafeInteger(s.turn) ? (s.turn as number) : 0, vars, people, wiki };
}

/**
 * 세이브를 이 채팅에 덮는다: 채팅 변수는 base(시작할 때 넣는 빈 값들) 위에 세이브 값을 얹고, 인물 기록은 세이브 것으로 바꾼다.
 * 메시지는 건드리지 않는다. 턴 번호로 적힌 것(홈쇼핑 호출 턴)은 이 채팅의 턴으로 옮긴다.
 */
export function applySave(chat: Chat, save: SaveFile, base: ScriptState = {}): Chat {
  const vars: Record<string, string> = { ...save.vars };
  const shift = userTurns(chat) - save.turn;
  if (vars[HS_ORDERS_VAR] && shift) {
    try {
      const list = JSON.parse(vars[HS_ORDERS_VAR]) as HsOrder[];
      vars[HS_ORDERS_VAR] = JSON.stringify(list.map((o) => ({ ...o, turn: o.turn + shift, dues: (o.dues ?? []).map((d) => d + shift), ...(o.owe !== undefined ? { owe: o.owe + shift } : {}) })));
    } catch {
      delete vars[HS_ORDERS_VAR];
    }
  }
  const next: Chat = { ...chat, scriptstate: { ...(chat.scriptstate ?? {}), ...base, ...vars } };
  if (save.people) next[PEOPLE_KEY] = save.people;
  else delete next[PEOPLE_KEY];
  // 위키 문서: 플레이어가 새 채팅 로어북에 넣어 둔 항목(요약 등)은 그대로 두고, 위키 항목만 파일 것으로 바꾼다
  const own = (Array.isArray(chat.localLore) ? (chat.localLore as LoreEntry[]) : []).filter((e) => !String(e?.comment ?? '').startsWith(WIKI_PREFIX));
  if (save.wiki.length || own.length !== (Array.isArray(chat.localLore) ? chat.localLore.length : 0)) next.localLore = [...own, ...save.wiki];
  return next;
}
