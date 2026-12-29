/** Hands a mail link to the device. Its mail app opens with the email written. */
export function openMail(link: string) {
  window.location.href = link;
}

/** Calls back whether the screen went to another app soon after. If not, the mail app probably never opened. */
export function whenLeft(back: (left: boolean) => void, within = 3000): () => void {
  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener('blur', left);
    document.removeEventListener('visibilitychange', left);
  };
  const left = () => { stop(); back(true); };
  const timer = setTimeout(() => { stop(); back(false); }, within);
  window.addEventListener('blur', left);
  document.addEventListener('visibilitychange', left);
  return stop;
}
