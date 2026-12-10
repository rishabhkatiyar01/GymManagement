// Every request goes through here. Cookies carry the session (httpOnly, so page
// scripts can never read the tokens); this file only adds the CSRF header and
// quietly renews the 15 minute access token when it runs out.
export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let refreshing = null;
function refresh() {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'gym-web' },
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export function goLogin() {
  const next = encodeURIComponent(location.pathname + location.hash);
  location.replace(`/login?next=${next}`);
}

// quiet: on a 401, throw instead of redirecting to the sign-in page (used by the sign-in page itself).
export async function api(path, { method = 'GET', body, form, retry = true, quiet = false } = {}) {
  const opts = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'gym-web' } };
  if (form) opts.body = form;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`/api${path}`, opts);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', 'NETWORK');
  }

  const skip = path.startsWith('/auth/login') || path.startsWith('/auth/refresh');
  if (res.status === 401 && retry && !skip) {
    if (await refresh()) return api(path, { method, body, form, retry: false, quiet });
    if (!quiet) goLogin();
    throw new ApiError(401, 'Please sign in.', 'NO_TOKEN');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.code === 'PASSWORD_CHANGE_REQUIRED' && location.hash !== '#/account') location.hash = '#/account';
    throw new ApiError(res.status, data.error || 'Something went wrong. Try again.', data.code);
  }
  return data;
}

// Chart files open in a new tab. The tab is opened first (so pop-up blockers allow it),
// the session is renewed if needed, then the tab is pointed at the file.
export async function openFile(url) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    await api('/auth/me');
  } catch {
    if (tab) tab.close();
    return;
  }
  if (tab) tab.location.href = url;
  else location.href = url;
}
