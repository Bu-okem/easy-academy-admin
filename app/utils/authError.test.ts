import { describe, expect, it } from 'vitest'
import { formatAuthError } from './authError'

describe('formatAuthError', () => {
  it('replaces ClerkJS network error URLs and tokens with a friendly network message', () => {
    const err = new Error(
      'ClerkJS: Network error at "https://game-burro-4123.clerk.accounts.dev/v1/client/sign_ups?__clerk_api_version=2026-11-18&_clerk_js_version=6.48.1&__clerk_db_jwt=dvb_secret" - TypeError: Load failed. Please try again.'
    )
    const msg = formatAuthError(err)
    expect(msg).not.toContain('ClerkJS')
    expect(msg).not.toContain('https://')
    expect(msg).not.toContain('__clerk_db_jwt')
    expect(msg).not.toContain('TypeError')
    expect(msg).toContain('internet connection')
  })

  it('hides unknown errors containing internal URLs or SDK prefixes', () => {
    const msg = formatAuthError({
      errors: [{ longMessage: 'ClerkJS: Something broke at https://example.clerk.accounts.dev/v1' }],
    })
    expect(msg).not.toContain('ClerkJS')
    expect(msg).not.toContain('https://')
    expect(msg).toContain('Could not complete authentication')
  })

  it('maps known Clerk error codes to clean messages', () => {
    expect(
      formatAuthError({ errors: [{ code: 'form_password_incorrect', message: 'raw' }] })
    ).toContain('Incorrect email or password')
  })

  it('passes through clean validation messages from Clerk', () => {
    const msg = formatAuthError({
      errors: [{ longMessage: 'Passwords must be 8 characters or more.' }],
    })
    expect(msg).toBe('Passwords must be 8 characters or more.')
  })
})
