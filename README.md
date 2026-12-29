# Darts Scorer

A phone-first scorer for 301, 501 and 701, with big touch keys and voice entry.

## Run it

```bash
npm install
npm run dev      # this computer: http://localhost:3100
npm run phone    # your phone, on the same wifi: https, port 3101
npm test         # scoring rules and voice phrases
```

`npm run phone` prints a "Network" address to open on the phone. The browser
warns about the certificate because it's made locally: choose to visit anyway.
It has to be https, because phones only allow the microphone on a secure page.

## Voice

Hold **Hold to speak**, say the score once the screen has a green frame, then let
go. It bings as the microphone closes, and enters the score. It only listens
while the button is held.

| Say | Scores |
| --- | --- |
| "one forty", "ton forty", "twenty six" | the total |
| "treble twenty, five, one", "double sixteen" | each dart |
| "bust", "no score" | nothing |
| "undo" | takes back the last visit |
| "correction, sixty" | replaces the last visit |

Anything that isn't clearly a score, or is over 180, isn't scored: a large red
message shows what was heard, with a low buzz.
Recognition is the browser's own (Safari on iPhone, Chrome on Android), so
audio may be handled by Apple or Google and may need an internet connection.

## How it's put together

- `src/engine.js`: the rules. A match is its settings and a list of visits; everything else is worked out by replaying them.
- `src/voice-parse.js`: heard words to a score. `src/voice.js`: microphone and caller.
- `src/store.js`: saving, in this phone's browser for now. Replace this file to move matches to AWS.
- `src/main.js`, `src/style.css`: the screens.

## AWS Amplify, later

`amplify.yml` is ready for Amplify Hosting: connect the repository and it tests,
builds and publishes the site. There is no AWS backend yet; one is only needed
for sign-in, shared matches or history across phones.
