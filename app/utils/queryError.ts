/** Extracts a readable error string from a Convex query or mutation error. */
export function convexErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const data = (error as { data?: unknown }).data
    if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string') {
      return data.message
    }
    if ('message' in error && typeof error.message === 'string' && error.message.trim() !== '') {
      return error.message
    }
  }
  return fallback
}
