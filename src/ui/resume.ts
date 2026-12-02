// 시작 화면 「이어 하기」: 앞 채팅에서 저장한 파일을 골라, 그 상태로 이 채팅을 시작한다.
// 파일에 대화 글은 없다 (core/saveload.ts). 설정 내보내기·가져오기와는 다른 기능이다.
import { factionList } from '../core/factions';
import { readDirectory } from '../core/world/directory';
import { parseSave, SaveError, type SaveFile } from '../core/saveload';
import type { LoreEntry } from '../core/types';
import { formatWon } from '../core/wallet';
import { ICONS } from './icons';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const resumeUi = { open: false, save: null as SaveFile | null, name: '', notice: '' };

export function resetResume(): void {
  resumeUi.open = false;
  resumeUi.save = null;
  resumeUi.name = '';
  resumeUi.notice = '';
}

/** 시작 화면 머리줄 단추 (설정 단추 왼쪽) */
export const resumeButton = (): string => `<button class="gx-x gx-resume-btn" data-action="resume-open">이어 하기</button>`;

/** 「파일 고르기」: 고른 파일을 읽어 둔다. 잘못된 파일이면 까닭을 적는다 */
export async function resumeFile(el: HTMLInputElement): Promise<void> {
  const f = el.files?.[0];
  if (!f) return;
  try {
    resumeUi.save = parseSave(await f.text());
    resumeUi.name = f.name;
    resumeUi.notice = '';
  } catch (error) {
    resumeUi.save = null;
    resumeUi.name = '';
    resumeUi.notice = error instanceof SaveError ? error.message : `파일을 읽지 못했어요: ${error instanceof Error ? error.message : String(error)}`;
  }
  el.value = '';
}

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function summary(save: SaveFile, lore: LoreEntry[] | undefined): string {
  const h = save.head;
  const faction = factionList(lore).find((f) => f.code === (h.pick || h.faction)) ?? factionList(lore).find((f) => f.code === h.faction);
  const agent = h.player ? readDirectory(lore).agents.find((a) => a.id === h.player)?.name : '';
  const rows: [string, string][] = [
    ['저장한 때', when(h.at)],
    ['소속', faction?.name ?? h.faction],
    ...(agent ? ([['주인공', agent]] as [string, string][]) : []),
    ['진행 중', `${Number(h.active) || 0}건`],
    ['인물', `${Number(h.people) || 0}명`],
    ['소지품', `${Number(h.items) || 0}개`],
    ['잔고', formatWon(Number(h.balance) || 0)],
  ];
  return `<dl class="gx-resume-list">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

export function resumePopup(lore: LoreEntry[] | undefined, busy: boolean): string {
  if (!resumeUi.open) return '';
  const s = resumeUi.save;
  return `<div class="gx-agpop gx-resume" data-action="resume-close" role="dialog" aria-label="이어 하기"><div class="gx-agpop-card gx-resume-card" data-action="resume-keep">
    <div class="gx-lookpop-head"><b>이어 하기</b><button class="gx-x" data-action="resume-close" aria-label="닫기">${ICONS.close}</button></div>
    <p class="gx-resume-note">앞 채팅에서 저장한 파일을 고르면, 그때 상태 그대로 이 채팅을 시작합니다. 대화 글은 옮겨 오지 않습니다.</p>
    <div class="gx-resume-pick"><label class="gx-mini gx-resume-file">파일 고르기<input type="file" accept=".json,application/json" data-change="resume-file" hidden></label>${resumeUi.name ? `<span class="gx-muted">${esc(resumeUi.name)}</span>` : ''}</div>
    ${s ? summary(s, lore) : ''}
    ${resumeUi.notice ? `<div class="gx-err" role="alert">${esc(resumeUi.notice)}</div>` : ''}
    <div class="gx-row-btns gx-resume-btns"><button class="gx-mini primary" data-action="resume-go"${s && !busy ? '' : ' disabled'}>이 상태로 시작</button><button class="gx-mini" data-action="resume-close">취소</button></div>
  </div></div>`;
}
