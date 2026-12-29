export const signInPath = (returnTo: string) =>
  `/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

/**
 * For the browser, when the API answers 401: the session is over, so sign in and come back here.
 */
export function signInAgain() {
  window.location.assign(signInPath(window.location.pathname + window.location.search));
}
