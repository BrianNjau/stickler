// Settings copy for the 0–3 mascot dials. Index = the stored value.

export const snitchLevels = [
  {
    short: 'Off',
    name: 'Off. Truly off.',
    about: 'No bubbles, no infractions, no notifications. The camera is unplugged and facing the wall.',
  },
  { short: 'Quiet', name: 'Quiet', about: 'Files the paperwork, rarely reads it aloud.' },
  { short: 'Normal', name: 'On duty', about: 'Notices drifts and says so, briefly and bureaucratically.' },
  { short: 'Relentless', name: 'Relentless', about: 'Treats your to-do list like a federal investigation. You asked for this.' },
] as const;

export const humourLevels = [
  { short: 'Plain', name: 'Plain', about: 'Short, plain status lines. No jokes, no cheering.' },
  { short: 'Light', name: 'Light', about: 'Dry. The odd strange remark from a cloud.' },
  { short: 'Silly', name: 'Silly', about: 'The house style. Cartoon absurdity, delivered with a straight face.' },
  { short: 'Unhinged', name: 'Unhinged', about: 'Parallel universes, the heat death of the sun, and a tribunal you have never seen.' },
] as const;

// WP9: places and travel. Free by default; Google only when asked.
export const placesCopy = {
  title: 'Places and travel',
  body: 'Save the places your day happens in. A commitment at one of them gets the travel to it worked out, so the study time left is honest.',
  none: 'No places yet. Home is a good first one: the day starts there.',
  home: 'Day starts here',
  placeHint: 'Make it where the day starts, or remove it',
  add: 'Save a place',
  addTitle: 'Save a place',
  label: 'Name',
  labelPlaceholder: 'Home, Office, Gym',
  useHere: 'Use where I am now',
  located: 'Got it: using where you are',
  pinLabel: 'Or paste a pin',
  pinHint: 'Coordinates, or a Google Maps link to the place.',
  badPin: 'That isn’t a location. Try “-1.2921, 36.8219” or a maps link.',
  at: (lat: number, lng: number) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
  denied: 'Location is off for Stickler. Paste a pin instead, or allow it in Settings.',
  noFix: 'Couldn’t get a fix on where you are. Paste a pin instead.',
  save: 'Save the place',
  offline: 'Saving needs a connection. Try again when you’re back.',
  failed: 'That didn’t save. Try again.',
  makeHome: 'Start my day here',
  remove: 'Remove this place',
  removeLabel: (label: string) => `Remove ${label}`,
  usual: 'Usual travel time',
  usualHint: 'Used for any trip you haven’t timed yourself. Tap a journey on Today to set your own time for that route.',
  assist: 'Traffic-aware travel times',
  assistHint: 'Asks Google for the time with traffic at that hour. Off by default; at most eight lookups a day, and your own times are used whenever it can’t answer.',
} as const;
