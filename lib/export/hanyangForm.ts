/**
 * 한양대 IRB 별지 제14호(연구계획서)·제16호(요약서) 전용 채움.
 * 버전·성명·체크박스·월별 추진계획 표는 LLM 답을 글로 넣어서는 채워지지 않으므로 입력 원문에서 직접 옮긴다.
 * 입력에 해당 정보가 없으면 아무것도 바꾸지 않는다.
 */
import { parseSections, sectionAnswer, sectionKey } from '@/lib/irb/sectionCopy'

type SetText = (doc: Document, p: Element, text: string) => void

export type HanyangKind = 'plan' | 'summary'

const all = (root: Node, name: string): Element[] =>
  Array.from((root as Element).getElementsByTagName(`hp:${name}`))
const kids = (el: Element, name: string): Element[] =>
  Array.from(el.childNodes).filter((n): n is Element => n.nodeName === `hp:${name}`)
const textOf = (el: Element) => all(el, 't').map((t) => t.textContent ?? '').join('')
const flat = (s: string) => s.replace(/\s/g, '')

/** <t> 글자 바꾸기 (xmldom 은 textContent 대입이 XML 에 반영되지 않는다) */
function setT(t: Element, value: string) {
  while (t.firstChild) t.removeChild(t.firstChild)
  t.appendChild(t.ownerDocument.createTextNode(value))
}

export function hanyangKind(docs: Document[]): HanyangKind | null {
  const text = flat(docs.map((d) => textOf(d.documentElement)).join(''))
  // HWP 에서 변환한 양식에는 머리글("별지 제14호")이 없어 본문 제목으로도 알아본다
  if (text.includes('별지제16호') || (text.includes('연구계획요약서') && text.includes('대상자선정및제외기준'))) return 'summary'
  if (text.includes('별지제14호') || (text.includes('연구추진계획') && text.includes('연구대상자수와산출근거'))) return 'plan'
  return null
}

// ── 월별 추진계획 ─────────────────────────────────────────────
export interface PlanYear { label: string; tasks: Array<{ name: string; months: number[] }> }

/** 괄호 밖의 쉼표로만 나눈다 */
function splitTasks(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map((x) => x.trim()).filter(Boolean)
}

function monthsIn(s: string): number[] {
  const set = new Set<number>()
  for (const m of s.matchAll(/(\d{1,2})\s*월?\s*[~\-–]\s*(\d{1,2})\s*월|(\d{1,2})\s*월/g)) {
    const from = Number(m[1] ?? m[3])
    const to = Number(m[2] ?? m[3])
    for (let i = from; i <= to && i <= 12; i++) if (i >= 1) set.add(i)
  }
  return Array.from(set).sort((a, b) => a - b)
}

/** "2025년 (…): 설계(9~10월), 분석(10~11월)" 줄들을 연도별 작업·월로 바꾼다 */
export function parseSchedule(text: string): PlanYear[] {
  const years: PlanYear[] = []
  for (const line of text.split('\n')) {
    const m = /^\s*[-•]?\s*(\d{4}(?:\s*[~\-–]\s*\d{4})?\s*년)[^:：]*[:：](.+)$/.exec(line)
    if (!m) continue
    const tasks = splitTasks(m[2]).flatMap((t) => {
      const p = /^(.*?)\(([^()]*월[^()]*)\)\s*$/.exec(t)
      const months = p ? monthsIn(p[2]) : []
      return p && months.length ? [{ name: p[1].trim(), months }] : []
    })
    if (tasks.length) years.push({ label: m[1].replace(/\s/g, ''), tasks })
  }
  return years
}

/** 추진계획 표를 "작업 + 1~12월" 13열 표로 다시 만든다. 연도마다 머리글 행을 둔다. */
function fillSchedule(doc: Document, years: PlanYear[], setText: SetText): boolean {
  const tbl = all(doc.documentElement, 'tbl').find((t) => flat(textOf(t)).startsWith('연구추진계획'))
  if (!tbl || years.length === 0) return false
  const rows = kids(tbl, 'tr')
  const baseRow = rows[1] ?? rows[0]
  const baseCell = baseRow && kids(baseRow, 'tc')[1]
  const size = kids(tbl, 'sz')[0]
  if (!baseCell || !size) return false

  const total = Number(size.getAttribute('width'))
  const month = Math.floor((total * 0.72) / 12)
  const first = total - month * 12
  const rowHeight = kids(baseCell, 'cellSz')[0]?.getAttribute('height') ?? '1500'

  const values: string[][] = []
  for (const [i, y] of years.entries()) {
    values.push([i === 0 ? `${y.label} (IRB 승인 후)` : y.label, ...Array.from({ length: 12 }, (_, i) => `${i + 1}월`)])
    for (const t of y.tasks) {
      values.push([t.name, ...Array.from({ length: 12 }, (_, i) => (t.months.includes(i + 1) ? '●' : ''))])
    }
  }

  const rowTemplate = baseRow.cloneNode(false) as Element
  rows.forEach((r) => tbl.removeChild(r))
  values.forEach((cols, r) => {
    const tr = rowTemplate.cloneNode(false) as Element
    cols.forEach((value, c) => {
      const tc = baseCell.cloneNode(true) as Element
      const addr = kids(tc, 'cellAddr')[0]
      addr?.setAttribute('rowAddr', String(r))
      addr?.setAttribute('colAddr', String(c))
      const span = kids(tc, 'cellSpan')[0]
      span?.setAttribute('rowSpan', '1')
      span?.setAttribute('colSpan', '1')
      const sz = kids(tc, 'cellSz')[0]
      sz?.setAttribute('width', String(c === 0 ? first : month))
      sz?.setAttribute('height', rowHeight)
      const paras = kids(kids(tc, 'subList')[0], 'p')
      paras.slice(1).forEach((p) => p.parentNode?.removeChild(p))
      setText(doc, paras[0], value)
      tr.appendChild(tc)
    })
    tbl.appendChild(tr)
  })
  tbl.setAttribute('rowCnt', String(values.length))
  tbl.setAttribute('colCnt', '13')
  size.setAttribute('height', String(values.length * Number(rowHeight)))
  return true
}

/** 추진계획 표에 쓸 글. 사람이 고친 답이 있으면 그것 (표로 못 만들면 그 답이 글로 들어간다) */
export function scheduleText(input: string, edits: Edit[] = []): string {
  const edited = edits.find((e) => /추진계획/.test(sectionKey(e.question)))
  return edited ? edited.answer : parseSections(input).get('연구추진계획') ?? ''
}

// ── 체크박스 ──────────────────────────────────────────────
// 상자(□)·라벨·괄호가 서로 다른 <t> 에 나뉘어 있으므로 문단의 글 전체에서 위치를 찾아 바꾼다
const joined = (p: Element) => all(p, 't').map((t) => t.textContent ?? '').join('')

/** 문단 글의 [start, end) 를 value 로 바꾼다 */
function splice(p: Element, start: number, end: number, value: string) {
  let pos = 0
  let written = false
  for (const t of all(p, 't')) {
    const text = t.textContent ?? ''
    const from = pos
    const to = pos + text.length
    pos = to
    if (to <= start || from >= end) continue
    const head = text.slice(0, Math.max(0, start - from))
    const tail = text.slice(Math.max(0, end - from))
    setT(t, head + (written ? '' : value) + tail)
    written = true
  }
}

/** 상자 라벨이 mark 로 시작하면 체크한다. etc 가 있으면 그 상자의 괄호 안에 쓴다 */
function check(root: Element, mark: string, etc?: string): void {
  for (const p of all(root, 'p').filter((q) => all(q, 'tbl').length === 0)) {
    const boxes = Array.from(joined(p).matchAll(/[□☑]\s*[^□☑]*/g)).reverse()
    for (const m of boxes) {
      if (!flat(m[0].slice(1)).startsWith(mark)) continue
      const at = m.index!
      const paren = etc ? /\([^()]*\)/.exec(m[0]) : null
      if (paren) splice(p, at + paren.index, at + paren.index + paren[0].length, `(${etc})`)
      splice(p, at, at + 1, '☑')
    }
  }
}

const cellsOf = (doc: Document) => all(doc.documentElement, 'tc').filter((tc) => all(tc, 'tbl').length === 0)

function checkStudyTypes(doc: Document, s: Map<string, string>): boolean {
  const pick = (name: string) => {
    const v = s.get(name) ?? ''
    return /^\s*해당\s*(사항)?\s*없음/.test(v) ? '' : flat(v)
  }
  const type = pick('연구유형')
  if (!type) return false
  const table = all(doc.documentElement, 'tbl').find((t) => flat(textOf(t)).includes('연구유형'))
  if (!table) return false
  for (const mark of ['인간대상연구', '중재연구', '상호작용연구', '개인정보이용연구', '인체유래물연구', '기타연구']) {
    if (type.includes(mark)) check(table, mark)
  }

  const intervention = pick('중재연구유형')
  const environment = intervention + pick('환경조작유형')
  const interaction = pick('상호작용연구유형')
  const cells = cellsOf(doc)
  const direct = cells.find((c) => textOf(c).includes('음식/식품'))
  if (direct) {
    for (const mark of ['음식', '섭취', '운동', '신체측정', '화장품']) if (intervention.includes(mark)) check(direct, mark)
    // 띄어쓰기를 살리려고 원문에서 뽑는다
    const other = /직접\s*조작\s*[:：]?\s*기타\s*\(([^()]*(?:\([^()]*\))?)\)/.exec(s.get('중재연구유형') ?? '')
    if (other) check(direct, '기타', other[1].replace(/\([^()]*\)$/, '').trim())
  }
  const env = cells.find((c) => textOf(c).includes('빛,소리'))
  if (env) {
    if (environment.includes('빛')) check(env, '빛')
    if (environment.includes('감각적')) check(env, '감각적')
  }
  const inter = cells.find((c) => textOf(c).includes('행동관찰'))
  if (inter) {
    for (const mark of ['행동관찰', '설문조사', '인터뷰', '녹음']) if (interaction.includes(mark)) check(inter, mark)
  }
  return true
}

// ── 본체 ──────────────────────────────────────────────────
/**
 * 범용 채움이 끝난 문서에 적용한다.
 * @returns 여기서 처리한 문항인지 판별하는 함수 (문서 끝 "위치를 찾지 못한 항목" 에서 뺀다)
 */
export function applyHanyangForm(
  docs: Document[],
  kind: HanyangKind,
  input: string,
  setText: SetText,
  edits: Edit[] = [],
): (question: string) => boolean {
  const done: RegExp[] = []
  const s = parseSections(input)
  const doc = docs[0]

  const version = (kind === 'plan'
    ? /연구\s*계획서\s*[:：]\s*ver\s*(\d+)/i
    : /연구\s*계획\s*요약서\s*[:：]\s*ver\s*(\d+)/i
  ).exec(input)?.[1]
  if (version) {
    const re = kind === 'plan' ? /^\s*ver\s*$/i : /\(\s*ver\s*\)/i
    for (const p of all(doc.documentElement, 'p').filter((q) => all(q, 'tbl').length === 0)) {
      const m = re.exec(joined(p))
      if (!m) continue
      const word = m[0].toLowerCase().indexOf('ver')
      const value = kind === 'plan' ? m[0].slice(0, word) + `ver ${version}` : `(ver ${version})`
      splice(p, m.index, m.index + m[0].length, value)
      done.push(/버전|^ver/i)
      break
    }
  }

  // "공동연구자: 해당 사항 없음" → 첫 번째 "해당없음" 상자(공동연구자 칸)에 체크
  if (kind === 'plan' && /^\s*해당\s*(사항)?\s*없음/.test(s.get('공동연구자정보') ?? '')) {
    const p = all(doc.documentElement, 'p').find((q) => all(q, 'tbl').length === 0 && /□\s*해당\s*없음/.test(joined(q)))
    if (p) splice(p, joined(p).indexOf('□'), joined(p).indexOf('□') + 1, '☑')
  }

  if (kind === 'plan') {
    if (fillSchedule(doc, parseSchedule(scheduleText(input, edits)), setText)) done.push(/추진계획/)
    return (q) => done.some((r) => r.test(q))
  }

  if (checkStudyTypes(doc, s)) done.push(/유형/)

  const rightOf = (label: string): Element | undefined => {
    const cells = cellsOf(doc)
    const i = cells.findIndex((c) => flat(textOf(c)) === label)
    return i >= 0 ? cells[i + 1] : undefined
  }
  const fillIfBlank = (label: string, value: string | undefined, question: RegExp) => {
    const tc = value ? rightOf(label) : undefined
    if (!tc || !value || textOf(tc).trim()) return
    const sub = kids(tc, 'subList')[0]
    const p = sub && kids(sub, 'p')[0]
    if (!p) return
    let ref = p
    value.split('\n').forEach((line, i) => {
      if (i > 0) {
        const next = ref.cloneNode(true) as Element
        sub.insertBefore(next, ref.nextSibling)
        ref = next
      }
      setText(doc, ref, line)
    })
    done.push(question)
  }
  // "방법" 칸에 소제목만 남아 있으면 입력 원문으로 채운다 (LLM 답은 소제목 구분이 실행마다 달라 칸에 못 들어갈 수 있다)
  const method = rightOf('방법')
  const parts: Array<[string, string | undefined]> = [
    ['1. 연구절차', s.get('연구절차')],
    ['2. 관찰항목', s.get('관찰항목')],
    ['3. 자료분석과 통계적 방법', s.get('자료분석및통계적방법')],
  ]
  const editedMethod = edits.find((e) => /^(연구)?방법/.test(sectionKey(e.question)))
  if (method && parts.every(([, v]) => v) && flat(textOf(method)) === flat(parts.map(([h]) => h).join(''))) {
    const sub = kids(method, 'subList')[0]
    const paras = kids(sub, 'p')
    paras.slice(1).forEach((p) => sub.removeChild(p))
    let ref = paras[0]
    const lines = editedMethod ? editedMethod.answer.split('\n') : parts.flatMap(([h, v]) => [h, ...v!.split('\n')])
    lines.forEach((line, i) => {
      if (i > 0) {
        const next = ref.cloneNode(true) as Element
        sub.appendChild(next)
        ref = next
      }
      setText(doc, ref, line)
    })
    done.push(/^\s*(연구\s*)?방법|연구\s*절차|관찰\s*항목|자료\s*분석/)
  }
  fillIfBlank('성명', s.get('연구책임자성명'), /책임자.*성명/)
  fillIfBlank('대상자선정및제외기준', sectionAnswer('대상자 선정 및 제외기준', s), /선정.*제외|선정기준|제외기준/)
  return (q) => done.some((r) => r.test(q))
}

// ── 14호: 서식 제목마다 넣을 입력 소제목 ──────────────────────
/** [제목(번호·공백 뺀 말)에 맞는 식, 이 문항이 그 제목 것인지 보는 식, 입력 소제목 목록] */
const PLAN_BLOCKS: Array<[RegExp, RegExp, string[]]> = [
  [/^연구배경$/, /연구배경/, ['연구 배경']],
  [/^연구목적$/, /연구목적|배경및목적/, ['연구 목적']],
  [/^연구대상자$/, /선정.*기준|제외기준|선정및제외/, ['연구대상자 선정기준', '연구대상자 제외기준', '선정 및 제외기준 정당화 근거']],
  [/산출근거/, /산출근거|연구대상자수/, ['예상 연구대상자 수', '연구대상자 수 산출근거']],
  [/^연구대상자모집/, /모집/, ['연구대상자 모집 과정 및 방법', '연구대상자 모집 시 사생활 보호 및 비밀유지 단계']],
  [/^연구대상자동의/, /^(?!.*철회).*(동의.*(획득|서면화|방법|절차|면제)|연구대상자동의|정보전달)/, ['연구대상자 동의 획득 방법', '정보 전달 계획된 절차', '동의 획득 면제 사유', '동의 서면화 면제 사유']],
  [/^연구절차/, /연구절차|시술|소요시간/, ['연구절차', '연구대상자에게 행해지는 시술/처치/행위 및 소요시간']],
  [/^관찰항목/, /관찰항목/, ['관찰 항목']],
  [/^자료분석/, /자료분석|통계/, ['자료분석 및 통계적 방법']],
  [/탈락기준/, /중지|탈락기준/, ['중지 기준', '탈락 기준']],
  [/위험과이익/, /^(?!.*(안전|보상)).*(위험|이익)/, ['연구참여로 발생할 수 있는 위험', '연구참여로 발생할 수 있는 이익']],
  [/안전대책과보상/, /^(?!.*(중도|철회)).*(사례비|보상|안전대책|치료비)/, ['안전대책 및 보상방안', '신체적 손상에 대한 치료비 및 보험 계획', '사례비 및 교통비 등 제공 항목과 금액', '보상계획']],
  [/취약한/, /취약/, ['취약한 연구대상자 보호대책']],
  [/^개인정보보호/, /개인정보|제3자/, ['개인정보 수집 항목', '개인정보 수집 시 익명화 및 비밀보장 방법', '제3자 혹은 다른 연구에 제공 여부']],
  [/^자발적참여/, /자발적|철회|중도/, ['자발적 참여 및 자유로운 동의 철회', '동의 철회 시 자료 및 정보 처리 방법', '사례비 지급 시 중도철회에 따른 지급 규정']],
  [/^자료보관/, /^(?!.*인체유래물).*(보관|폐기)/, ['자료 보관 장소 및 방법', '자료 폐기 방법 및 시기', '디지털 자료 보관 및 폐기 계획']],
  [/^인체유래물보관/, /인체유래물(?!연구유형)/, ['인체유래물 보관 및 폐기 계획']],
  [/^제공기관/, /제공기관설명|물질양도/, ['제공기관 설명']],
  [/^참고문헌/, /참고문헌/, ['참고문헌']],
]

export interface PlanBlock {
  heading: RegExp
  question: RegExp
  lines: string[]
}

/** 사람이 고친 문항과 그 답 */
export interface Edit {
  question: string
  answer: string
}

/** 입력에 내용이 있는 서식 제목과 그 원문. 소제목이 여럿이면 [소제목] 을 붙여 구분한다. */
export function planBlocks(input: string, edits: Edit[] = []): PlanBlock[] {
  const s = parseSections(input)
  return PLAN_BLOCKS.flatMap(([heading, question, names]) => {
    const found = names.flatMap((name) => {
      const v = s.get(sectionKey(name))
      return v ? [{ name, v }] : []
    })
    if (found.length === 0) return []
    // 고친 답이 소제목 하나와 대응하면 그 부분만 바꾼다. 대응하지 않으면 원문 배치를 하지 않고 검토 화면의 답을 그대로 쓴다
    for (const e of edits.filter((x) => question.test(sectionKey(x.question)))) {
      const part = found.length === 1 ? found[0] : found.find((f) => sectionKey(f.name) === sectionKey(e.question))
      if (!part) return []
      part.v = e.answer
    }
    const lines = found.flatMap(({ name, v }) => [...(found.length > 1 ? [`[${name}]`] : []), ...v.split('\n')])
    return [{ heading, question, lines }]
  })
}
