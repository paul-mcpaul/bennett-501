# Frankies 501

A phone-first darts scorer for 301, 501, 701 and Cricket, with big touch keys and voice entry.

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
go. Words reach the page a little after they're spoken, so it keeps listening for
up to a couple of seconds until they settle, then bings and enters the score.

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

## Cricket

Standard scoring Cricket: 15 to 20 and the bull, three marks to close, extra
marks score until every opponent has closed the number, and the winner must have
closed everything without being behind on points. Say or tap every dart.

## Caller

The phone's own text to speech. **Caller's voice** on the first screen picks the
voice and speed; until then it uses the best British one the phone offers.

## How it's put together

- `src/engine.js`: the 301/501/701 rules; `src/cricket.js`: the Cricket rules. A match is its settings and a list of visits; everything else is worked out by replaying them.
- `src/voice-parse.js`: heard words to a score. `src/voice.js`: microphone and caller.
- `src/store.js`: saving, in this phone's browser for now. Replace this file to move matches to AWS.
- `src/main.js`, `src/style.css`: the screens.

## Publishing and the version number

`npm run release` runs the tests, raises `version.json` by 0.01 and pushes to
`main`. The number shows on the main screen. Use it instead of `git push`,
which publishes without raising the number.

## iPhone app (trial)

The same app in a native shell (Capacitor), in `ios/`. `ios-voice/` is a small
Swift plug-in for what Safari does badly: speech recognition told which scores
to expect, the iPhone's better caller voices, vibration and keeping the screen
on. `src/native.js` is the app's side of it, and does nothing in a browser.

`npm run ios` builds the web app and copies it into the iPhone project; then
open `ios/App/App.xcodeproj` in Xcode (27 or newer) and run it.

`npm run iphone` does all of that and installs it on an iPhone plugged into this
Mac. With a free Apple ID it needs doing again every 7 days.

## Link-sharing picture

`public/share.jpg` is what shows when the link is shared. Change
`design/share.html`, then `npm run share` (needs Chrome) to remake it.

## Hosting

`.github/workflows/pages.yml` tests, builds and publishes to GitHub Pages on
every push to `main`. `amplify.yml` does the same on AWS Amplify Hosting, if
that's ever wanted. There's no backend: one is only needed for sign-in, shared
matches or history across phones.
