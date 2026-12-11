// See app.ts: the embed's stand-in for the Wails runtime.

export const BrowserOpenURL = (url: string) => { window.open(url, "_blank", "noopener"); };
export const ClipboardSetText = (_: string) => Promise.resolve(false);
export const EventsOff = (..._names: string[]) => {};
export const EventsOn = (_name: string, _cb: (...data: unknown[]) => void) => () => {};
