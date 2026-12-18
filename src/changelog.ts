// Shown under "What's new". The newest version must match package.json (a test checks this).
export interface Release { version: string; date: string; items: string[] }

export const releases: Release[] = [
  { version: '1.16.0', date: '2026-12-18', items: [
    'The iPhone app can manage Alexa alarms: switch them on or off and move a one-time alarm. It needs version 0.14.0 of the Echo Show plugin.'
  ] },
  { version: '1.15.0', date: '2026-12-18', items: [
    'The iPhone app can add Alexa reminders, so they can be kept in step with Apple Reminders. It needs version 0.12.0 of the Echo Show plugin.'
  ] },
  { version: '1.14.0', date: '2026-12-18', items: [
    'The iPhone app can check off Alexa reminders. It needs version 0.11.0 of the Echo Show plugin.'
  ] },
  { version: '1.13.0', date: '2026-12-18', items: [
    'The iPhone app can show your upcoming Alexa reminders. It needs version 0.10.0 of the Echo Show plugin.'
  ] },
  { version: '1.12.0', date: '2026-12-18', items: [
    'The iPhone app can show the Alexa shopping list, add to it and check items off. It needs version 0.9.0 of the Echo Show plugin.'
  ] },
  { version: '1.11.0', date: '2026-12-18', items: [
    'The iPhone app can set an Alexa timer and add time to one. It needs version 0.8.0 of the Echo Show plugin.'
  ] },
  { version: '1.10.0', date: '2026-12-17', items: [
    'The iPhone app can show Alexa timers and alarms and what each Echo plays, and send announcements. It needs version 0.6.0 of the Echo Show plugin.'
  ] },
  { version: '1.9.0', date: '2026-12-16', items: [
    'The server can send notifications to the iPhone app, and show an open garage door on its Lock Screen. This needs a key from your Apple developer account.'
  ] },
  { version: '1.8.1', date: '2026-12-16', items: [
    "An Echo Show says Screen off when its screen was turned off from Apple Home, instead of Not responding. It needs version 0.4.0 of the Echo Show plugin."
  ] },
  { version: '1.8.0', date: '2026-12-16', items: [
    "A TV or monitor and its volume slider are one tile. Tap it for power, volume, mute and the remote.",
    'A volume slider no longer counts as a light, so All off in a room and the night check leave it alone.'
  ] },
  { version: '1.7.0', date: '2026-12-15', items: [
    'Safer updates: the app saves a backup first, and after the restart it checks that every device came back. Homebridge itself can be updated here too.',
    'Night check on Home: what is still open, unlocked or on, with a button to settle each one. Choose what to check, and get a reminder at bedtime if you like.',
    'Plugin settings: the gear on Plugins changes simple settings, such as Echo shortcuts. Passwords stay on the Homebridge website.',
    'A recent picture from your cameras on Home.',
    'Notifications when Homebridge or a plugin has an update.'
  ] },
  { version: '1.6.0', date: '2026-12-15', items: [
    "Do Not Disturb is in each Echo Show's remote. It needs version 0.3.0 of the Echo Show plugin."
  ] },
  { version: '1.5.1', date: '2026-12-15', items: [
    'Dust (PM10) and chemical vapors no longer show as 0 on purifiers that cannot measure them.'
  ] },
  { version: '1.5.0', date: '2026-12-15', items: [
    'Room pages: tap a room name to see just that room, with its temperature and an All off button. The arrow on the right still folds a room up.',
    'A thermometer that also measures humidity is one tile, and so is a purifier whose air sensor was listed separately.',
    'Details are in plain words.',
    'A starred garage door sensor is back in Favorites, as the garage door it now belongs to.'
  ] },
  { version: '1.4.0', date: '2026-12-15', items: [
    'An air purifier is now one tile. Touch and hold it for Auto, speed, the display light, Night Mode, child lock, air quality and filter life.',
    'The tile shows the speed, and says so when the filter needs changing.'
  ] },
  { version: '1.3.0', date: '2026-12-15', items: [
    'A garage door opener and the separate sensor on the same door are now one garage door, with one alert. It shows as open if either says so.',
    'A warning if the opener and the sensor disagree for 3 minutes.'
  ] },
  { version: '1.2.1', date: '2026-12-15', items: [
    'The Inside temperature leaves out sensors outdoors and in the garage. It goes by their name or room.'
  ] },
  { version: '1.2.0', date: '2026-12-15', items: [
    'Shortcuts and Mute on the Echo Show remote. Add shortcuts in the Echo Show plugin settings.',
    'Inputs on the remote of other TVs.',
    'A notification when the Echo Shows need a new Amazon sign-in.'
  ] },
  { version: '1.1.0', date: '2026-12-15', items: [
    'Trends: charts of temperature, humidity and air quality over a day, week or month, under Activity.',
    'Light mode. It follows your device, or choose one under Home → ⋯.',
    "Text follows your device's text size, and colors are easier to read.",
    'Only Homebridge administrators can clear activity.',
    "This list, so you can see what changed."
  ] },
  { version: '1.0.0', date: '2026-12-15', items: [
    'Activity list, and notifications for a garage left open, low batteries and stopped plugins.',
    'Asks first before sirens, unlocking, opening garage doors and changing the alarm.',
    'Remote for TVs and Echo Shows, and alarm controls.',
    'The same arrangement on all your devices.',
    'Backups, plugin restart, and log filtering and download.'
  ] }
];

const KEY = 'hb.seenVersion';
export const version = releases[0].version;
export const markSeen = () => localStorage.setItem(KEY, version);
export const isUnseen = () => localStorage.getItem(KEY) !== version;
/** Someone who has never signed in here has nothing to compare with, so don't announce anything. */
export function startVersion() {
  if (localStorage.getItem(KEY) === null && !localStorage.getItem('hb.token')) markSeen();
}
