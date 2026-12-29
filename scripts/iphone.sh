#!/bin/sh
# npm run iphone: builds the app and installs it on the iPhone plugged into this Mac.
# A free Apple ID signs it for 7 days; run this again to renew it. Matches on the phone are kept.
# ios/team.local holds your Apple team ID. It stays on this Mac.
set -e
cd "$(dirname "$0")/.."
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
[ -s ios/team.local ] || { echo "Put your Apple team ID in ios/team.local first."; exit 1; }
npm run -s ios
out=ios/App/build/phone
xcodebuild -quiet -project ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS' \
  -derivedDataPath "$out" -allowProvisioningUpdates DEVELOPMENT_TEAM="$(cat ios/team.local)" build
json=$(mktemp)
xcrun devicectl list devices --json-output "$json" >/dev/null
id=$(node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1])).result.devices.find(d=>d.hardwareProperties?.platform==="iOS"&&d.hardwareProperties?.reality==="physical"&&d.connectionProperties?.transportType==="wired");console.log(d?.identifier??"")' "$json")
rm -f "$json"
[ -n "$id" ] || { echo "No iPhone found. Plug it in and unlock it."; exit 1; }
xcrun devicectl device install app --device "$id" "$out/Build/Products/Debug-iphoneos/App.app"
