// Light or dark (following the device until the person chooses), and the device's text size.
export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'hb.theme';
const system = matchMedia('(prefers-color-scheme: light)');

export const getTheme = (): Theme => {
  const t = localStorage.getItem(KEY);
  return t === 'light' || t === 'dark' ? t : 'auto';
};

function applyTheme() {
  const t = getTheme();
  const shown = t === 'auto' ? (system.matches ? 'light' : 'dark') : t;
  document.documentElement.dataset.theme = shown;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', shown === 'light' ? '#f2f2f7' : '#000000');
}
export function setTheme(t: Theme) {
  if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t);
  applyTheme();
}

/** iPhones and iPads only tell web pages their text size through a special font. Other browsers scale rem by themselves. */
function applyTextSize() {
  const root = document.documentElement;
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
    const probe = document.body.appendChild(Object.assign(document.createElement('span'), { style: 'font: -apple-system-body; position: absolute; visibility: hidden' }));
    const size = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    if (size) root.style.fontSize = `${Math.round(Math.min(2, Math.max(0.85, size / 17)) * 100)}%`;
  }
  root.classList.toggle('large-text', parseFloat(getComputedStyle(root).fontSize) >= 20);
}

export function startAppearance() {
  applyTheme();
  applyTextSize();
  system.addEventListener('change', applyTheme);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) applyTextSize(); });
}
