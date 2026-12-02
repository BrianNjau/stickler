// The destination: what finishing the goal actually gets the user, in their own words. Asked once at
// intake, or once in place on the Path for a goal made before the question existed.
export const destinationCopy = {
  eyebrow: 'Where this goes',
  title: 'What does finishing this actually get you?',
  body: 'In your own words. It goes at the top of your Path, and every track in your plan feeds into it.',
  label: 'What you get at the end',
  placeholder: 'e.g. A job where I build things instead of fixing spreadsheets.',
  examplesLabel: 'Or start from one of these, and make it yours',
  examples: [
    'A job I actually want, and the pay that comes with it',
    'My own business paying my rent',
    'The certificate, and never sitting that exam again',
    'Crossing the finish line without walking',
    'A finished book I can put in someone’s hands',
    'My evenings back',
  ],
  useExample: (e: string) => `Use “${e}”`,
  tooShort: 'A few words, at least: this is your answer to “why am I doing this”.',
  // On the Path
  card: 'Where this goes',
  feeds: (tracks: number) => (tracks === 1 ? 'Your track feeds into it' : `All ${tracks} tracks feed into it`),
  toward: (done: number, of: number) => `${done} of ${of} stages toward it`,
  askEyebrow: 'One question, once',
  askBody: 'Your plan has tracks but nothing at the end of them yet. Say what finishing gets you, and every track points at it.',
  save: 'Put it at the top',
  saveFailed: 'That didn’t save. Check your connection and try again: what you typed is still here.',
} as const;
