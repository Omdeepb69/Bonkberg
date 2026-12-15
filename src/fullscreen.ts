// Full screen on phones: hides the browser's address bar. Must start from a tap (browser rule).
// iPhone Safari has no page fullscreen; there "Add to Home Screen" (manifest) gives the same result.
const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> };

const touchDevice = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;
const standalone = () => window.matchMedia?.('(display-mode: fullscreen), (display-mode: standalone)').matches ?? false;

export const fullscreen = {
  get supported(): boolean { return !!(el.requestFullscreen || el.webkitRequestFullscreen) && !standalone(); },
  get active(): boolean { return !!(doc.fullscreenElement || doc.webkitFullscreenElement); },
  /** Go full screen if this is a phone/tablet and we are not already. Call from a tap handler. */
  auto(): void {
    if (!touchDevice() || this.active || !this.supported || sessionStorage.getItem('bonk_fs_off')) return;
    void this.enter();
  },
  async enter(): Promise<void> {
    try {
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
      else await el.webkitRequestFullscreen?.();
    } catch { /* refused (not from a tap, or not allowed): stay as we are */ }
  },
  async toggle(): Promise<void> {
    if (this.active) {
      sessionStorage.setItem('bonk_fs_off', '1'); // they chose to leave: don't force it back on
      try { await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.()); } catch { /* ignore */ }
    } else {
      sessionStorage.removeItem('bonk_fs_off');
      await this.enter();
    }
  },
};
