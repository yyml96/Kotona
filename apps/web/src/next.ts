/**
 * Where to go after logging in, from ?next=. Only paths on this site are allowed:
 * "//evil.example" or "https://…" would turn the login page into an open redirect
 * that phishing links could use.
 */
export function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/'
  }
  return value
}
