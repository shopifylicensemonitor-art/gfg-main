/**
 * lib/simplePage.js — the few pages the server shows itself: the end of
 * connecting Gmail, and Unsubscribe. One plain look in the app's colours
 * (DESIGN.md), light or dark.
 */
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A value for use inside a <script> on the page. */
const safeJson = (value) => JSON.stringify(value ?? '').replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

const ICONS = {
  done: '<svg class="done" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12.5 2.7 2.7L16 9.5"/></svg>',
  problem: '<svg class="problem" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
};

/**
 * title and text are escaped here; `html` (a form or a button) and `script`
 * are not. `appTheme`: follow the light or dark choice made in the app.
 */
function simplePage({ title, text, icon, html = '', script = '', appTheme = false }) {
  const theme = appTheme
    ? `<script>try{var t=localStorage.getItem('peak:theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
${theme}
<style>
:root{color-scheme:light;--bg:#f2f2f7;--text:#000;--muted:#5f5f64;--action:#0b3550;--on-action:#fff;--done:#13724a;--problem:#be1939}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#000;--text:#fff;--muted:#aeaeb2;--action:#6abacc;--on-action:#061f2b;--done:#2eb87b;--problem:#f43f5e}}
:root[data-theme=dark]{color-scheme:dark;--bg:#000;--text:#fff;--muted:#aeaeb2;--action:#6abacc;--on-action:#061f2b;--done:#2eb87b;--problem:#f43f5e}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:var(--bg);color:var(--text);font:17px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:360px;text-align:center}
svg{width:48px;height:48px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.done{color:var(--done)}.problem{color:var(--problem)}
h1{margin:16px 0 8px;font-size:28px;line-height:1.2;letter-spacing:-.02em;text-wrap:balance}
p{margin:0;color:var(--muted);overflow-wrap:anywhere}
form{margin:0}
.action{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;margin-top:32px;padding:0 24px;border:0;border-radius:999px;background:var(--action);color:var(--on-action);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.action:focus-visible{outline:2px solid var(--action);outline-offset:3px}
</style>
</head>
<body><main>${ICONS[icon] || ''}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${html}</main>${script ? `<script>${script}</script>` : ''}</body>
</html>`;
}

/**
 * The page Google sends people back to after Connect Gmail. In a window of its
 * own it tells the app and closes; in the same tab (phones) it goes back to
 * Sender Accounts, which says that it worked. A problem stays on screen until
 * it's been read.
 */
function gmailResultPage({ result, email, error }) {
  const app = process.env.FRONTEND_ORIGIN || '';
  const back = `${app}/accounts${result === 'connected' ? '?gmail=connected' : ''}`;
  const page = {
    connected: { title: 'Gmail connected', text: `${email} is ready to send.`, icon: 'done' },
    cancelled: { title: 'Gmail not connected', text: 'You stopped before finishing. Nothing was changed.' },
    failed: { title: 'Gmail not connected', text: error, icon: 'problem' },
  }[result];
  const message = result === 'connected'
    ? { type: 'GOOGLE_AUTH_SUCCESS', email }
    : result === 'failed' ? { type: 'GOOGLE_AUTH_ERROR', error } : { type: 'GOOGLE_AUTH_CANCELLED' };
  return simplePage({
    ...page,
    appTheme: true,
    html: `<a class="action" id="back" href="${escapeHtml(back)}">Back to Sender Accounts</a>`,
    script: `(function () {
var back = ${safeJson(back)}, own = false;
// Google's code works once: without it in the address, a reload goes back to the app instead of failing.
try { history.replaceState(null, '', location.pathname); } catch (e) {}
try {
  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(${safeJson(message)}, ${safeJson(app)} || location.origin);
    own = true;
  }
} catch (e) {}
function leave() {
  if (own) window.close();
  setTimeout(function () { location.replace(back); }, own ? 400 : 0);
}
document.getElementById('back').addEventListener('click', function (e) { e.preventDefault(); leave(); });
${result === 'failed' ? '' : 'leave();'}
})();`,
  });
}

module.exports = { simplePage, gmailResultPage };
