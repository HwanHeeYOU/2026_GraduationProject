// @vitest-environment node
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { fillHwpx } from '@/lib/export/fillHwpx'
import { parseSchedule } from '@/lib/export/hanyangForm'
import { applyAnswers } from '@/lib/irb/draftStore'

const NS = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"'
const p = (...ts: string[]) => `<hp:p>${ts.map((t) => `<hp:run charPrIDRef="0"><hp:t>${t}</hp:t></hp:run>`).join('')}</hp:p>`
const tc = (row: number, col: number, ...paras: string[]) =>
  `<hp:tc><hp:subList>${paras.join('')}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="1000" height="500"/></hp:tc>`
const tbl = (...rows: string[]) =>
  `<hp:p><hp:run charPrIDRef="0"><hp:tbl rowCnt="${rows.length}" colCnt="2"><hp:sz width="13000" height="1000"/>${rows.map((r) => `<hp:tr>${r}</hp:tr>`).join('')}</hp:tbl></hp:run></hp:p>`

async function run(body: string, input: string, items: Array<{ question: string; answer: string }> = []) {
  const zip = new JSZip()
  zip.file('Contents/section0.xml', `<?xml version="1.0"?><hs:sec ${NS}>${body}</hs:sec>`)
  const r = await fillHwpx(await zip.generateAsync({ type: 'nodebuffer' }), items, input)
  const xml = await (await JSZip.loadAsync(r.buffer)).files['Contents/section0.xml'].async('text')
  return { r, xml, text: xml.replace(/<\/hp:p>/g, '\n').replace(/<[^>]+>/g, '') }
}

describe('parseSchedule', () => {
  it('연도별 작업과 월을 뽑는다', () => {
    expect(parseSchedule('2025년 (IRB 승인 후 ~ 12월): 설계(9~10월), 수행(3~4월, 9월 등 진행)')).toEqual([
      { label: '2025년', tasks: [{ name: '설계', months: [9, 10] }, { name: '수행', months: [3, 4, 9] }] },
    ])
  })
})

describe('한양대 14호', () => {
  const body = p('별지 제14호') + p('    ver    ') +
    tbl(tc(0, 0, p('연구추진계획')) + tc(0, 1, p('월')), tc(1, 0, p('')) + tc(1, 1, p('●')))
  const input = '연구 계획서: ver 4\n\n연구추진계획\n\n2025년: 설계(2월)\n'

  it('버전과 월별 추진계획 표를 채우고, 해당 문항은 글로 또 넣지 않는다', async () => {
    const { r, xml, text } = await run(body, input, [{ question: '연구추진계획', answer: '2025년: 설계(2월)' }])
    expect(text).toContain('ver 4')
    expect(xml).toContain('colCnt="13"')
    expect(text).toContain('설계')
    expect(text).not.toContain('2025년: 설계(2월)')
    expect((text.match(/●/g) ?? []).length).toBe(1)
    expect(r.unmatched).toEqual([])
  })

  it('입력이 없으면 양식을 바꾸지 않는다', async () => {
    const { text } = await run(body, '')
    expect(text).toContain('연구추진계획')
    expect(text).not.toContain('ver 4')
  })
})

describe('한양대 16호', () => {
  const body = p('별지 제16호') + p('연구계획 요약서 (', 'ver    ', ')*') +
    tbl(
      tc(0, 0, p('연구유형')) + tc(0, 1, p('□', '인간대상연구')),
      tc(1, 0, p('성명')) + tc(1, 1, p('')),
      tc(2, 0, p('직접조작')) + tc(2, 1, p('□', '음식/식품  ', '□', '운동'), p('□', '기타(      )')),
    )
  const input = '연구 계획 요약서: ver 3\n연구 계획서: ver 4\n\n연구책임자 성명\n\n홍길동\n\n연구유형\n\n인간대상연구\n\n중재연구 유형\n\n직접조작: 기타 (뇌 자극)\n'

  it('조각으로 나뉜 버전·체크박스와 빈 성명 칸을 채운다', async () => {
    const { text } = await run(body, input.replace('요약서', '요약서').replace('계획 요약서', '계획 요약서'))
    expect(text).toContain('(ver 3)')
    expect(text).toContain('☑인간대상연구')
    expect(text).toContain('홍길동')
    expect(text).toContain('☑기타(뇌 자극)')
    expect(text).toContain('□음식/식품')
  })
})

describe('14호 서식 제목 직접 채움', () => {
  const body = ['별지 제14호', '1) 연구대상자', '2) 관찰 항목'].map((t) => p(t)).join('')
  const input = '연구대상자 선정기준\n\n성인\n\n관찰 항목\n\n신호\n'

  it('문항이 없어도 입력 원문을 넣고, 같은 제목의 LLM 답은 겹쳐 넣지 않는다', async () => {
    for (const items of [[], [{ question: '관찰 항목', answer: 'LLM 답' }]]) {
      const { r, text } = await run(body, input, items)
      expect(text.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['별지 제14호', '1) 연구대상자', '성인', '2) 관찰 항목', '신호'])
      expect(r.unmatched).toEqual([])
    }
  })
})

describe('요약서 "연구 > 방법" 표', () => {
  it('여러 줄 답이어도 행을 복제하지 않고 해당 칸에 넣는다', async () => {
    const c = (row: number, col: number, text: string, rowSpan = 1) =>
      `<hp:tc><hp:subList>${p(text)}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="${rowSpan}"/><hp:cellSz width="1000" height="500"/></hp:tc>`
    const body = tbl(c(0, 0, '연구', 2) + c(0, 1, '배경 및 목적') + c(0, 2, ''), c(1, 1, '방법') + c(1, 2, ''))
    const { r, xml, text } = await run(body, '', [
      { question: '연구 배경 및 목적', answer: '배경\n목적' },
      { question: '연구 방법 (1. 연구절차 / 2. 관찰항목 / 3. 자료분석)', answer: '절차\n관찰\n분석\n기타' },
    ])
    expect((xml.match(/<hp:tr>/g) ?? []).length).toBe(2)
    expect(text.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(
      ['연구', '배경 및 목적', '배경', '목적', '방법', '절차', '관찰', '분석', '기타'],
    )
    expect(r.unmatched).toEqual([])
  })
})

describe('요약서 방법 칸', () => {
  it('소제목만 남아 있으면 입력 원문으로 채우고, 못 넣은 방법 답은 끝에 붙이지 않는다', async () => {
    const body = p('별지 제16호') + tbl(
      tc(0, 0, p('방법')) + tc(0, 1, p('1. 연구절차'), p(''), p('2. 관찰항목'), p(''), p('3. 자료분석과 통계적 방법')),
      tc(1, 0, p('대상자 선정 및 제외기준')) + tc(1, 1, p('')),
    )
    const input = '연구절차\n\n절차 원문\n\n관찰 항목\n\n관찰 원문\n\n자료분석 및 통계적 방법\n\n분석 원문\n'
    const { r, text } = await run(body, input, [{ question: '방법', answer: '소제목 없는 LLM 답' }])
    expect(text).toContain('절차 원문')
    expect(text).toContain('관찰 원문')
    expect(text).toContain('분석 원문')
    expect(text).not.toContain('LLM 답')
    expect(r.unmatched).toEqual([])
  })
})

describe('사람이 고친 답(반려 반영)', () => {
  const body = ['별지 제14호', '1) 연구대상자', '2) 관찰 항목'].map((t) => p(t)).join('')
  const input = '연구대상자 선정기준\n\n성인\n\n관찰 항목\n\n옛 신호\n'
  const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)

  it('입력 원문보다 우선해서 문서에 들어간다', async () => {
    const { text } = await run(body, input, [{ question: '관찰 항목', answer: '고친 신호', edited: true } as never])
    expect(lines(text)).toEqual(['별지 제14호', '1) 연구대상자', '성인', '2) 관찰 항목', '고친 신호'])
  })

  it('저장하면 edited 표시가 남고, 다른 문항은 그대로다', () => {
    const out = applyAnswers(
      { sections: [{ fileName: 'a', items: [{ question: 'q1', answer: 'x' }, { question: 'q2', answer: 'y' }] }], rawText: '' },
      [{ fileName: 'a', question: 'q1', answer: 'z', edited: true }],
    )
    expect(out.sections[0].items).toEqual([{ question: 'q1', answer: 'z', edited: true }, { question: 'q2', answer: 'y' }])
  })
})

describe('제목 아래에 넣은 본문', () => {
  it('제목의 굵은 서식을 물려받지 않는다', async () => {
    const zip = new JSZip()
    zip.file('Contents/header.xml', '<hh:head xmlns:hh="x"><hh:charPr id="0" height="1000" textColor="#000000"><hh:bold/></hh:charPr><hh:charPr id="1" height="1000" textColor="#000000"/></hh:head>')
    zip.file('Contents/section0.xml', `<?xml version="1.0"?><hs:sec ${NS}>${p('별지 제14호')}${p('2) 관찰 항목')}</hs:sec>`)
    const r = await fillHwpx(await zip.generateAsync({ type: 'nodebuffer' }), [], '관찰 항목\n\n신호\n')
    const xml = await (await JSZip.loadAsync(r.buffer)).files['Contents/section0.xml'].async('text')
    expect(xml).toMatch(/charPrIDRef="1"><hp:t>신호/)
    expect(xml).toMatch(/charPrIDRef="0"><hp:t>2\) 관찰 항목/)
  })
})
