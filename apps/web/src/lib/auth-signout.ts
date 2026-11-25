/**
 * Auth.js 5.0.0-beta.30 `signOut()` posts with fetch and then assigns `window.location`.
 * On this Chromium, that response's `Max-Age=0` session cookie was still present on the next navigation.
 * Auth.js's own sign-out page submits a POST form, which is a document navigation, so the browser applies the expiry.
 * The callback stays on `window.location.origin`. Production redirect rules still reject a non-configured public origin.
 */
export async function signOutHere(): Promise<void> {
  const response = await fetch('/api/auth/csrf');
  const { csrfToken } = (await response.json()) as { csrfToken?: string };
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/api/auth/signout';
  const token = document.createElement('input');
  token.type = 'hidden';
  token.name = 'csrfToken';
  token.value = csrfToken ?? '';
  const callback = document.createElement('input');
  callback.type = 'hidden';
  callback.name = 'callbackUrl';
  callback.value = `${window.location.origin}/`;
  form.append(token, callback);
  document.body.append(form);
  form.submit();
}
