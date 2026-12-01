// @vitest-environment node
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { parseSections, sectionAnswer } from '@/lib/irb/sectionCopy'
import { fillHwpx } from '@/lib/export/fillHwpx'

const INPUT = `연구대상자 선정기준

건강한 성인

연구대상자 제외기준

임산부

연구절차 (동의 이후 수행 절차)

[공통 사전 단계]
4. 행동 실험

연구 배경 및 목적

연구 배경: 배경 내용
연구 목적: 목적 내용
`

describe('sectionCopy', () => {
  const s = parseSections(INPUT)

  it('소제목 아래 원문을 그대로 돌려주고, 번호 붙은 단계는 소제목으로 보지 않는다', () => {
    expect(sectionAnswer('연구절차', s)).toBe('[공통 사전 단계]\n4. 행동 실험')
    expect(sectionAnswer('연구 목적', s)).toBe('목적 내용')
  })

  it('선정·제외를 묶은 문항은 두 소제목을 합친다', () => {
    expect(sectionAnswer('대상자 선정 및 제외기준', s)).toBe('[선정기준]\n건강한 성인\n[제외기준]\n임산부')
  })

  it('대응하는 소제목이 없으면 undefined', () => {
    expect(sectionAnswer('관찰 항목', s)).toBeUndefined()
    expect(sectionAnswer('연구절차', parseSections('소제목 없이 쓴 글입니다.'))).toBeUndefined()
  })
})

describe('fillHwpx - 연구계획서 전용 배치', () => {
  it('항목을 정해진 제목 아래에 순서대로 넣는다', async () => {
    const p = (t: string) => `<hp:p><hp:run charPrIDRef="0"><hp:t>${t}</hp:t></hp:run></hp:p>`
    const body = ['4. 연구대상', '1) 연구대상자', '2) 예상 연구대상자 수와 산출근거', '4) 연구대상자 동의'].map(p).join('')
    const zip = new JSZip()
    zip.file('Contents/section0.xml', `<?xml version="1.0"?><hs:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">${body}</hs:sec>`)
    const r = await fillHwpx(await zip.generateAsync({ type: 'nodebuffer' }), [
      { question: '연구대상자 선정기준', answer: '선정' },
      { question: '연구대상자 제외기준', answer: '제외' },
      { question: '연구대상자 수 산출근거', answer: '근거' },
    ])
    const xml = await (await JSZip.loadAsync(r.buffer)).files['Contents/section0.xml'].async('text')
    const texts = Array.from(xml.matchAll(/<hp:t>([^<]*)</g)).map((m) => m[1])
    expect(texts).toEqual([
      '4. 연구대상', '1) 연구대상자', '[연구대상자 선정기준]', '선정', '[연구대상자 제외기준]', '제외',
      '2) 예상 연구대상자 수와 산출근거', '근거', '4) 연구대상자 동의',
    ])
  })
})
