// Where matches are kept: this phone's browser, for now. Every call is async so
// an AWS version (Amplify Data) can replace this file without touching the app.
const KEYS = { current: 'darts.current', history: 'darts.history', settings: 'darts.settings' };

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn('Could not save', e); }
};

export const store = {
  async getCurrent() { return read(KEYS.current, null); },
  async saveCurrent(match) { match ? write(KEYS.current, match) : localStorage.removeItem(KEYS.current); },
  async getHistory() { return read(KEYS.history, []); },
  /** Adds a finished match, or updates it if it's already there. */
  async saveFinished(match) {
    write(KEYS.history, [match, ...read(KEYS.history, []).filter((m) => m.id !== match.id)].slice(0, 200));
  },
  async removeFinished(id) { write(KEYS.history, read(KEYS.history, []).filter((m) => m.id !== id)); },
  async getSettings() { return read(KEYS.settings, {}); },
  async saveSettings(settings) { write(KEYS.settings, settings); },
};
