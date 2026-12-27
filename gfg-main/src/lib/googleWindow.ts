/**
 * Where Google's Connect Gmail pages open. Computers: a window of its own over
 * the app. Phones and the installed app: this same tab, because a second one
 * is easy to get lost in there.
 *
 * Call open() straight from the click, so pop-up blockers allow it.
 */
export interface GoogleWindow {
  /** Goes to Google. False if the person closed the window meanwhile. */
  go: (url: string) => boolean;
  close: () => void;
}

const WAITING = `<!DOCTYPE html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Gmail</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:17px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}</style></head>
<body><p role="status">Opening Google…</p></body></html>`;

export function openGoogleWindow(): GoogleWindow {
  const sameTab = window.matchMedia('(max-width: 767px), (display-mode: standalone)').matches;
  const [width, height] = [500, 680];
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const popup = sameTab ? null : window.open('', 'connect-gmail', `popup,width=${width},height=${height},left=${left},top=${top}`);

  if (popup) {
    try {
      const dark = document.documentElement.classList.contains('dark');
      popup.document.open();
      popup.document.write(WAITING);
      popup.document.close();
      popup.document.body.style.cssText = dark ? 'background:#000;color:#fff' : 'background:#f2f2f7;color:#000';
      popup.focus();
    } catch { /* still on Google from an earlier try: go() moves it on */ }
  }

  return {
    go(url) {
      if (!popup) { window.location.assign(url); return true; }
      if (popup.closed) return false;
      popup.location.href = url;
      return true;
    },
    close() { if (popup && !popup.closed) popup.close(); },
  };
}
