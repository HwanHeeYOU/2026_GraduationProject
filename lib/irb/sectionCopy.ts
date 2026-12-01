/**
 * 자연어 입력에 항목 소제목("연구대상자 수 산출근거")이 있으면, 같은 문항에는 LLM 을 거치지 않고 원문을 그대로 쓴다.
 * LLM 생성만으로는 입력에 있는 내용이 실행마다 빠질 수 있어서다. 소제목 없이 쓴 글에는 아무 영향이 없다.
 */

/** IRB 서식의 항목 이름. 여기 있거나 이번 양식의 문항 이름과 같은 줄을 소제목으로 본다. */
const IRB_HEADINGS = [
  '연구 제목', '소속기관명', '연구책임자 성명', '연구책임자 소속', '연구책임자 직위',
  '공동연구자 정보', '연구원 정보', '연구실시 기관명 및 주소', '연구비 지원기관명 및 주소',
  '연구 배경 및 목적', '연구 배경', '연구 목적', '연구기간', '연구추진계획',
  '연구대상자 선정기준', '연구대상자 제외기준', '선정 및 제외기준 정당화 근거',
  '예상 연구대상자 수', '연구대상자 수 산출근거', '연구대상자 모집 과정 및 방법',
  '연구대상자 모집 시 사생활 보호 및 비밀유지 단계', '연구대상자 동의 획득 방법', '정보 전달 계획된 절차',
  '동의 획득 면제 사유', '동의 서면화 면제 사유', '연구절차', '연구대상자에게 행해지는 시술/처치/행위 및 소요시간',
  '관찰 항목', '자료분석 및 통계적 방법', '중지 기준', '탈락 기준',
  '연구참여로 발생할 수 있는 위험', '연구참여로 발생할 수 있는 이익', '안전대책 및 보상방안',
  '손상·손실 발생 시 조치 및 치료 방법', '신체적 손상에 대한 치료비 및 보험 계획',
  '사례비 및 교통비 등 제공 항목과 금액', '보상계획', '취약한 연구대상자 보호대책',
  '개인정보 수집 항목', '개인정보 수집 시 익명화 및 비밀보장 방법', '제3자 혹은 다른 연구에 제공 여부',
  '자발적 참여 및 자유로운 동의 철회', '동의 철회 시 자료 및 정보 처리 방법', '사례비 지급 시 중도철회에 따른 지급 규정',
  '자료 보관 장소 및 방법', '자료 폐기 방법 및 시기', '디지털 자료 보관 및 폐기 계획',
  '인체유래물 보관 및 폐기 계획', '인체유래물 관리대장 첨부 여부', '제공기관 설명', '물질양도각서(MTA) 첨부 여부',
  '참고문헌', '연구유형', '중재연구 유형', '환경조작 유형', '상호작용연구 유형', '개인정보이용연구 유형',
  '인체유래물연구 유형', '추가 연구 설명', '문서 및 서식 버전 정보',
]

/** 비교용: 괄호 설명·공백·문장부호 제거 */
export function sectionKey(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[(（][^()（）]*[)）]/g, '')
    .replace(/\s*[-–—]\s*(?:여러\s*건\s*입력|성명\s*\/.*)\s*$/, '')
    .replace(/^\s*\d{1,2}\s*[.)]\s*/, '')
    .replace(/[\s.,·:：/\-–—]/g, '')
}

export function parseSections(input: string, questions: string[] = []): Map<string, string> {
  const headings = new Set([...IRB_HEADINGS, ...questions].map(sectionKey).filter((k) => k.length >= 2))
  const sections = new Map<string, string[]>()
  let cur: string[] | null = null
  for (const raw of input.replace(/\r/g, '').split('\n')) {
    const line = raw.trim()
    // 번호 붙은 줄("4. 행동 실험…")은 절차 단계이지 소제목이 아니다
    const k = line.length <= 60 && !/^\d/.test(line) ? sectionKey(line) : ''
    if (k && headings.has(k)) {
      cur = []
      sections.set(k, cur)
      continue
    }
    if (!cur || !line) continue
    cur.push(line)
    // "연구 배경: …" 처럼 소제목과 값을 한 줄에 쓴 것도 따로 찾을 수 있게 한다
    const inline = /^(연구\s*배경|연구\s*목적)\s*[:：]\s*(.+)$/.exec(line)
    if (inline) sections.set(sectionKey(inline[1]), [inline[2]])
  }
  const out = new Map<string, string>()
  sections.forEach((lines, k) => { if (lines.length) out.set(k, lines.join('\n')) })
  return out
}

/** 문항에 해당하는 입력 원문. 확실히 대응하지 않으면 undefined (LLM 답을 쓴다). */
export function sectionAnswer(question: string, sections: Map<string, string>): string | undefined {
  const q = sectionKey(question)
  const get = (name: string) => sections.get(sectionKey(name))
  const join = (parts: Array<[string, string]>) => {
    const found = parts.flatMap(([label, name]) => {
      const v = get(name)
      return v ? [label ? `${label}\n${v}` : v] : []
    })
    return found.length ? found.join('\n') : undefined
  }

  // 서식의 한 칸이 입력의 여러 소제목을 묶는 경우
  if (q.includes('선정') && q.includes('제외')) {
    return join([['[선정기준]', '연구대상자 선정기준'], ['[제외기준]', '연구대상자 제외기준'],
      ['[정당화 근거]', '선정 및 제외기준 정당화 근거']])
  }
  if (q.includes('산출근거') && !q.includes('선정')) {
    return join([['', '예상 연구대상자 수'], ['', '연구대상자 수 산출근거']])
  }
  if (q.endsWith('선정기준')) return join([['[선정기준]', '연구대상자 선정기준']])
  if (q.endsWith('제외기준')) return join([['[제외기준]', '연구대상자 제외기준']])
  return sections.get(q)
}
