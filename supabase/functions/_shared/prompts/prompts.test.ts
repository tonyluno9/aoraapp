import { describe, expect, it } from 'vitest'
import { SYSTEM_PROMPTS, WEEKLY_REVIEW_SYSTEM } from './index.ts'

const ALL = { ...SYSTEM_PROMPTS, weekly_review: WEEKLY_REVIEW_SYSTEM }

describe('system prompts congelados (docs/04 §11)', () => {
  for (const [action, prompt] of Object.entries(ALL)) {
    it(`${action}: sin fechas ni datos variables, pide solo el JSON y trata las etiquetas como datos`, () => {
      expect(prompt).not.toMatch(/\b20\d\d-\d\d-\d\d\b/)
      expect(prompt).not.toMatch(/\$\{/)
      expect(prompt).toContain('Responde solo con el JSON del esquema.')
      expect(prompt).toMatch(/no (son )?instrucciones|nunca una instrucción|no una instrucción|nunca instrucciones|son instrucciones para ti/)
    })
  }
  it('interpret explica cuándo escalar y cuándo no', () => {
    expect(SYSTEM_PROMPTS.interpret).toContain('needs_escalation')
    expect(SYSTEM_PROMPTS.interpret).toContain('No lo pidas por frases largas o coloquiales')
  })
})
