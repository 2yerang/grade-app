// 졸업사정 조회 (PRD 14장): 졸업학점·전공학점·전공 단위별 조건, 주전공·부전공
import { categoryInfo, PROGRAM_LABEL } from './grades.js';
import { buildRetake, allCourses } from './calc.js';

/** 이수구분으로 정하는 소속 기본값 */
export function defaultProgram(settings, category) {
  const cat = categoryInfo(settings, category);
  if (cat.minor) return 'minor';
  if (cat.major) return 'major';
  return 'other';
}
export function courseProgram(c, settings) {
  return c.program || defaultProgram(settings, c.category);
}

/** 이수 인정: F·NP·W·미정 제외, P 포함 */
const passed = (c) => c.grade != null && !c.waived && (c.gradingType === 'letter' ? c.grade !== 'F' : c.grade === 'P');

/**
 * @returns {{
 *   rows: Array<{item, label, earned, done, remain, taking, withTaking, entries}>,
 *   entries: Array<{c, s, credits, program, level, kind:'earned'|'taking', planned}>,
 *   missing: Array<{c, s}>,      // 소속이 주전공·부전공인데 단위가 없는 과목
 *   hasPlanned: boolean,
 * }}
 */
export function graduationReport(scn, settings) {
  const items = settings.graduationItems || [];
  // 취득은 확정·진행 학기만 (예정 학기의 가정 재수강이 원과목을 "폐기"시키지 않도록)
  const base = { ...scn, semesters: scn.semesters.filter((s) => !s.isPlanned) };
  const rt = buildRetake(base, settings);
  const all = allCourses(scn);
  const byId = new Map(all.map((x) => [x.c.id, x.c]));
  const rootOf = (c) => {
    const seen = new Set();
    let cur = c;
    while (cur.retakeOf && byId.has(cur.retakeOf) && !seen.has(cur.id)) { seen.add(cur.id); cur = byId.get(cur.retakeOf); }
    return cur;
  };
  // 재수강 과목의 소속·단위는 원과목을 따른다
  const attr = (c) => {
    const src = rootOf(c);
    return { program: courseProgram(src, settings), level: src.level ?? null };
  };

  const entries = [];
  const creditedRoots = new Set();
  for (const { c, s } of allCourses(base)) {
    if (rt.discarded.has(c.id) || !passed(c)) continue;
    entries.push({ c, s, credits: c.credits, ...attr(c), kind: 'earned', planned: false });
    creditedRoots.add(rootOf(c).id);
  }
  for (const { c, s } of all) {
    const planned = !!s.isPlanned;
    if (c.waived) continue;
    if (!planned && c.grade != null) continue; // 성적 나온 과목은 취득 쪽에서 처리
    if (planned && c.grade != null && !passed(c)) continue; // 예상 F·NP
    if (c.retakeOf && creditedRoots.has(rootOf(c).id)) continue; // 재수강: 학점 중복 취득 없음
    entries.push({ c, s, credits: c.credits, ...attr(c), kind: 'taking', planned });
  }

  const match = (it, e) => (it.scope === 'all' || e.program === it.scope) && (!it.levels || !it.levels.length || it.levels.includes(e.level));
  const rows = items.map((item) => {
    const es = entries.filter((e) => match(item, e));
    const earned = es.filter((e) => e.kind === 'earned').reduce((a, e) => a + e.credits, 0);
    const taking = es.filter((e) => e.kind === 'taking').reduce((a, e) => a + e.credits, 0);
    return {
      item,
      label: PROGRAM_LABEL[item.group] || item.group,
      earned,
      done: earned >= item.credits,
      remain: Math.max(0, item.credits - earned),
      taking,
      withTaking: earned + taking >= item.credits,
      entries: es,
    };
  });
  const missing = all.filter(({ c }) => !c.retakeOf && ['major', 'minor'].includes(courseProgram(c, settings)) && c.level == null);
  return { rows, entries, missing, hasPlanned: scn.semesters.some((s) => s.isPlanned) };
}

/** before → after 에서 이수 Y였다가 N이 된 항목 (학점포기 경고용) */
export function graduationLosses(before, after, settings) {
  const a = graduationReport(before, settings).rows;
  const b = graduationReport(after, settings).rows;
  const out = [];
  a.forEach((r, i) => {
    const r2 = b[i];
    if (r.done && r2 && !r2.done) out.push({ row: r2, short: r2.item.credits - r2.earned, text: `${r2.label} ${r2.item.name} ${fmt(r2.item.credits - r2.earned)}학점 부족` });
  });
  return out;
}
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
