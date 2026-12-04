const GENERIC_AUTH_ERROR =
  'Could not complete authentication. Please check your details and try again.'
const NETWORK_AUTH_ERROR =
  'Unable to reach the sign-in service. Check your internet connection and try again.'

const CLERK_CODE_MESSAGES: Record<string, string> = {
  form_identifier_not_found: 'No account was found for that email. Try Activate account or Google sign-in.',
  form_password_incorrect: 'Incorrect email or password. Please try again.',
  form_identifier_exists: 'An account with this email already exists. Switch to Sign in instead.',
  form_code_incorrect: 'That verification code is incorrect. Please check and try again.',
  verification_expired: 'That verification code has expired. Request a new code and try again.',
  too_many_requests: 'Too many attempts. Please wait a moment and try again.',
  session_exists: 'You are already signed in.',
  strategy_for_user_invalid: 'That sign-in method is not enabled for this account.',
}

interface ClerkErrorLike {
  code?: string
  message?: string
  longMessage?: string
  errors?: Array<{
    code?: string
    message?: string
    longMessage?: string
  }>
}

function looksTechnicalOrNetwork(text: string): boolean {
  return /clerkjs:|clerk\.accounts\.dev|__clerk_db_jwt|https?:\/\/|typeerror:|failed to fetch|load failed|network\s*error|networkerror/i.test(
    text
  )
}

function isNetworkFailure(text: string): boolean {
  return /network\s*error|load failed|failed to fetch|networkerror|err_network|timeout/i.test(text)
}

/**
 * Converts Clerk SDK or network exceptions into plain, safe user-facing copy.
 * Never exposes internal URLs, JWT query parameters, SDK prefixes, or raw TypeErrors.
 */
export function formatAuthError(error: unknown): string {
  const candidates: string[] = []
  let errorCode: string | undefined

  if (error && typeof error === 'object') {
    const clerkErr = error as ClerkErrorLike
    const first = clerkErr.errors?.[0]
    errorCode = first?.code ?? clerkErr.code

    if (first?.longMessage) candidates.push(first.longMessage)
    if (first?.message) candidates.push(first.message)
    if (clerkErr.longMessage) candidates.push(clerkErr.longMessage)
    if (clerkErr.message) candidates.push(clerkErr.message)
  } else if (typeof error === 'string') {
    candidates.push(error)
  }

  if (error instanceof Error && error.message && !candidates.includes(error.message)) {
    candidates.push(error.message)
  }

  for (const text of candidates) {
    if (isNetworkFailure(text)) return NETWORK_AUTH_ERROR
  }

  if (errorCode && errorCode in CLERK_CODE_MESSAGES) {
    return CLERK_CODE_MESSAGES[errorCode]!
  }

  for (const text of candidates) {
    const trimmed = text.trim()
    if (trimmed && !looksTechnicalOrNetwork(trimmed)) {
      return trimmed
    }
  }

  return GENERIC_AUTH_ERROR
}
