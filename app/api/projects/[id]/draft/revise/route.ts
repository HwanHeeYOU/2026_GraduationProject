import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generateText } from '@/lib/ai-client'
import { parseStoredDraft } from '@/lib/irb/draftStore'
import { fitNaturalInput } from '@/lib/irb/naturalInput'
import { numbersIn } from '@/lib/irb/grounding'

export const maxDuration = 120

/**
 * POST /api/projects/:id/draft/revise
 * Body: { fileName, question, reason }
 * IRB 반려 사유를 반영한 문항 답의 "수정안"을 만든다. 저장하지 않는다.
 * 사람이 확인·수정한 뒤 PUT /api/projects/:id/draft 로 저장해야 문서에 반영된다.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized', message: '인증이 필요합니다.' }, { status: 401 })
  }

  let body: { fileName?: string; question?: string; reason?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'BadRequest', message: '잘못된 요청입니다.' }, { status: 400 })
  }
  const { fileName, question, reason } = body
  if (!fileName || !question || !reason?.trim()) {
    return NextResponse.json({ error: 'BadRequest', message: '반려 사유를 입력해 주세요.' }, { status: 400 })
  }

  const project = await prisma.project.findFirst({
    where: { id: params.id, userId: session.user.id },
    select: { formDraftJson: true, draftOutputJson: true, userInputJson: true },
  })
  if (!project) {
    return NextResponse.json({ error: 'NotFound', message: '프로젝트를 찾을 수 없습니다.' }, { status: 404 })
  }

  const stored = parseStoredDraft(project)
  const item = stored.output?.sections
    .find((s) => s.fileName === fileName)
    ?.items.find((i) => i.question === question)
  if (!item) {
    return NextResponse.json({ error: 'BadRequest', message: '해당 문항을 찾을 수 없습니다.' }, { status: 400 })
  }

  const input = stored.userInput.naturalLanguageInput
  const prompt = `당신은 IRB 서류를 보완하는 전문가입니다. 아래 문항의 답변을 IRB 반려 사유에 맞게 고쳐 쓰세요.

규칙:
- 반려 사유가 요구한 부분만 고치고 나머지는 그대로 둡니다.
- "현재 답변", "반려 사유", "연구 정보"에 없는 사실(숫자, 기관명, 절차 등)은 만들지 않습니다.
- 필요한 정보가 없으면 그 자리에 [작성 필요: 추가 정보 입력 요망] 이라고 씁니다.
- 설명이나 인사말 없이 고친 답변 본문만 출력합니다.

[문항]
${question}

[현재 답변]
${item.answer}

[반려 사유]
${reason.trim()}

[연구 정보]
${fitNaturalInput(input, [question, reason])}`

  try {
    const suggestion = (await generateText({ messages: [{ role: 'user', content: prompt }], maxTokens: 4000 })).trim()
    // 근거 없는 숫자는 막지 않고 알려 준다 (사람이 확인한 뒤 저장하므로)
    const known = new Set(numbersIn([item.answer, reason, input, ...Object.values(stored.userInput.userAnswers)].join('\n')))
    const unknownNumbers = Array.from(new Set(numbersIn(suggestion).filter((n) => !known.has(n))))
    return NextResponse.json({ suggestion, unknownNumbers })
  } catch (e) {
    console.error('[draft/revise] error:', e)
    return NextResponse.json({ error: 'InternalServerError', message: '수정안 생성에 실패했습니다. 다시 시도해 주세요.' }, { status: 500 })
  }
}
