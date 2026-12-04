import { describe, expect, it } from 'vitest'
import { parseCsv, toCsv } from './csv'

describe('csv utilities', () => {
  it('serializes and parses quoted values with commas and quotes', () => {
    const csv = toCsv(
      ['Full Name', 'Email', 'Note'],
      [
        ['Adaeze, Igwe', 'a.igwe@school.edu', 'Said "hello"'],
        ['Buhari Danladi', 'b.danladi@school.edu', null],
      ]
    )

    const parsed = parseCsv(csv)
    expect(parsed).toEqual([
      ['Full Name', 'Email', 'Note'],
      ['Adaeze, Igwe', 'a.igwe@school.edu', 'Said "hello"'],
      ['Buhari Danladi', 'b.danladi@school.edu', ''],
    ])
  })

  it('strips UTF-8 BOM and ignores empty trailing lines', () => {
    const parsed = parseCsv('\uFEFFname,email\nJane Doe,jane@school.edu\n\n')
    expect(parsed).toEqual([
      ['name', 'email'],
      ['Jane Doe', 'jane@school.edu'],
    ])
  })
})
