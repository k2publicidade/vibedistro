import type { CurrentUser } from './hooks/use-current-user';

/** Stores the tokens of a login or sign-up; the cookie only tells the middleware that there is a session. */
export function startSession({ user, tokens }: { user: CurrentUser; tokens: { accessToken: string; refreshToken: string } }) {
  localStorage.setItem('token', tokens.accessToken);
  localStorage.setItem('refreshToken', tokens.refreshToken);
  localStorage.setItem('user', JSON.stringify(user));
  document.cookie = `token=${tokens.accessToken}; path=/; max-age=${60 * 60 * 24 * 7}; samesite=lax`;
}
