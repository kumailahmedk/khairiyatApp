#!/usr/bin/env bash
# Builds an iPhone app file on a Mac with Xcode.
#   bash build-ipa.sh            unsigned Khairiyat.ipa. Sign and install it with Sideloadly and your Apple ID.
#   bash build-ipa.sh TEAMID     signed, for a paid Apple Developer team (10 letters and digits), with push.
set -euo pipefail
cd "$(dirname "$0")"
TEAM="${1:-}"
[ "$(uname)" = Darwin ] || { echo "IPA sirf Mac par banti hai."; exit 1; }
[ -z "$TEAM" ] || [[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]] || { echo "Team ID 10 huroof ki hoti hai."; exit 1; }
xcodebuild -version >/dev/null 2>&1 || { echo "Xcode tayyar nahi. Chalayein: sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"; exit 1; }
command -v pod >/dev/null || { echo "CocoaPods chahiye. Chalayein: brew install cocoapods"; exit 1; }
[ -f .env ] || { echo ".env nahi hai. Pehle Supabase setup chalayein."; exit 1; }

good() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===22&&b>=13)||(a===24&&b>=3)||a>=26?0:1)' 2>/dev/null; }
NODE=""
for n in "${NVM_DIR:-$HOME/.nvm}"/versions/node/v2[2-9]*/bin/node "$(command -v node || true)"; do
  if good "$n"; then NODE="$n"; break; fi
done
[ -n "$NODE" ] || { echo "Node 22.13 ya naya chahiye. Chalayein: nvm install 22"; exit 1; }
export PATH="$(dirname "$NODE"):$PATH" LANG=en_US.UTF-8
echo "Node: $(node -v)   $(xcodebuild -version | head -1)"
npm install --no-audit --no-fund --loglevel=error # new packages, if package.json changed

# Push needs a paid team. With a free Apple ID the app cannot be signed if it asks for push.
if [ -n "$TEAM" ]; then export IOS_PUSH=1; else unset IOS_PUSH || true; fi
CI=1 npx expo prebuild -p ios --clean
[ -d ios/Khairiyat.xcworkspace ] || (cd ios && pod install)
echo "export NODE_BINARY=\"$NODE\"" > ios/.xcode.env.local # Xcode does not see nvm

OUT="$PWD/ios/build"; LOG="$OUT/xcode.log"; mkdir -p "$OUT"
run() { # full log in a file, only errors on screen
  if ! xcodebuild "$@" > "$LOG" 2>&1; then
    echo; echo "BUILD FAILED. Yeh lines Claude ko bhejein:"
    grep -E "error:|fatal error|requires a provisioning|No Account" "$LOG" | sort -u | head -20 || tail -30 "$LOG"
    echo "Poora log: $LOG"; exit 1
  fi
}
rm -f Khairiyat.ipa
echo "Xcode build chal raha hai, is mein waqt lagta hai..."
if [ -z "$TEAM" ]; then
  run -workspace ios/Khairiyat.xcworkspace -scheme Khairiyat -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
    -derivedDataPath "$OUT/dd" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
  rm -rf "$OUT/Payload"; mkdir "$OUT/Payload"
  cp -R "$OUT/dd/Build/Products/Release-iphoneos/Khairiyat.app" "$OUT/Payload/"
  (cd "$OUT" && zip -qry "../../Khairiyat.ipa" Payload)
  echo; echo "BAN GAYI: $PWD/Khairiyat.ipa (abhi sign nahi, Sideloadly se install karein)"
else
  run -workspace ios/Khairiyat.xcworkspace -scheme Khairiyat -configuration Release -destination 'generic/platform=iOS' \
    -archivePath "$OUT/Khairiyat.xcarchive" -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic archive
  cat > "$OUT/export.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>release-testing</string><key>teamID</key><string>$TEAM</string><key>signingStyle</key><string>automatic</string></dict></plist>
P
  run -exportArchive -archivePath "$OUT/Khairiyat.xcarchive" -exportPath "$OUT/export" -exportOptionsPlist "$OUT/export.plist" -allowProvisioningUpdates
  cp "$OUT"/export/*.ipa Khairiyat.ipa
  echo; echo "BAN GAYI: $PWD/Khairiyat.ipa"
fi
