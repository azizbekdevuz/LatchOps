/** Full navigation so the browser applies the expired session cookie. A fetch sign-out leaves it in place. */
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
