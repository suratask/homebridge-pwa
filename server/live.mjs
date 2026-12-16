// Keeps the open garage door on the Lock Screen of iPhones with the app: starts it, refreshes it and ends it.
const FRESH = 60_000; // a door that wasn't read for longer than this is unknown
const REFRESH = 10 * 60_000;
const TRUSTED = 20 * 60_000; // after this without news the phone says when it last looked
const SETTLE = 120_000; // a door opened from the phone may still read as closed at first
// The app reads dates as seconds since 2001.
const date = (ms) => ms / 1000 - 978_307_200;
const seconds = (ms) => Math.floor(ms / 1000);

export class Live {
  constructor({ store, api, apns, watcher, now = Date.now }) {
    Object.assign(this, { store, api, apns, watcher, now });
    this.wasOpen = store.read('garage-open.json', null); // survives a restart, so that isn't taken for an opening
    this.pending = false;
  }

  state(phase, since) { return { phase, since: date(since), checked: date(this.now()), failed: false }; }

  async tick() {
    const doors = [...this.watcher.doorStates.values()];
    // Nothing is said about a door that can't be read.
    if (!doors.length || doors.some((d) => this.now() - d.at > FRESH)) return;
    const open = doors.filter((d) => d.open).sort((a, b) => a.since - b.since)[0];
    const phones = this.api.phones.filter((p) => p.app);

    // Waits for a second look, which also gives a phone that opened the door itself time to say it is already showing it.
    const opened = open && this.pending;
    this.pending = !!open && this.wasOpen === false;
    if (this.wasOpen !== !!open) { this.wasOpen = !!open; this.store.write('garage-open.json', this.wasOpen); }

    await Promise.all(phones.map(async (p) => {
      if (p.activity) return open ? this.refresh(p) : this.end(p);
      if (opened && p.prefs.live && p.app.startToken) {
        const { result } = await this.apns.live(p.app, p.app.startToken, {
          event: 'start', 'attributes-type': 'GarageActivityAttributes', attributes: { name: open.name },
          'content-state': this.state('open', open.since), 'stale-date': seconds(this.now() + TRUSTED),
          alert: { title: `${open.name} is open`, body: 'It shows here until it is closed.' }
        });
        if (result === 'gone') { const { startToken, ...app } = p.app; this.api.changePhone(p.id, { app }); }
      }
    }));
  }

  async refresh(p) {
    const a = p.activity;
    a.seen = true;
    if (this.now() - (a.told ?? a.at) < REFRESH) return;
    a.told = this.now();
    // Low priority: it only moves the moment it was last checked.
    const { result } = await this.apns.live(p.app, a.token, { event: 'update', 'content-state': this.state('open', a.since), 'stale-date': seconds(this.now() + TRUSTED) }, 5);
    if (result === 'gone') this.forget(p.id, a);
  }

  async end(p) {
    const a = p.activity;
    if (!a.seen && this.now() - a.at < SETTLE) return;
    const { result } = await this.apns.live(p.app, a.token, { event: 'end', 'content-state': this.state('closed', a.since), 'dismissal-date': seconds(this.now() + 120_000) });
    // Tried again next time if Apple couldn't be reached, but not forever.
    if (result !== 'failed' || (a.tries = (a.tries ?? 0) + 1) >= 20) this.forget(p.id, a);
  }

  /** Unless the phone has shown a new one in the meantime. */
  forget(id, a) { if (this.api.phones.find((p) => p.id === id)?.activity?.token === a.token) this.api.changePhone(id, { activity: null }); }
}
