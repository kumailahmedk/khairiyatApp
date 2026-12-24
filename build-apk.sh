#!/usr/bin/env bash
# Builds the APK on a Mac:  bash build-apk.sh
# After changes to app.json, plugins/ or google-services.json:  bash build-apk.sh --clean
set -euo pipefail
cd "$(dirname "$0")"

good() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===22&&b>=13)||(a===24&&b>=3)||a>=26?0:1)' 2>/dev/null; }
NODE=""
for n in "${NVM_DIR:-$HOME/.nvm}"/versions/node/v2[2-9]*/bin/node "$(command -v node || true)"; do
  if good "$n"; then NODE="$n"; break; fi
done
[ -n "$NODE" ] || { echo "Node 22.13 ya naya chahiye. Chalayein: nvm install 22"; exit 1; }
# First in PATH, so Gradle finds this one and not an older Node.
export PATH="$(dirname "$NODE"):$PATH"
export NODE_BINARY="$NODE"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
STUDIO="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
if [ -d "$STUDIO" ]; then export JAVA_HOME="$STUDIO"; fi
[ -d "$ANDROID_HOME" ] || { echo "Android SDK nahi mila: $ANDROID_HOME"; exit 1; }
[ -f .env ] || { echo ".env nahi hai. Pehle Supabase setup chalayein."; exit 1; }
echo "Node: $(node -v)   Java: ${JAVA_HOME:-system}"
npm install --no-audit --no-fund --loglevel=error # new packages, if package.json changed

if [ ! -d android ] || [ "${1:-}" = "--clean" ]; then CI=1 npx expo prebuild -p android --clean; fi
cd android
./gradlew --stop >/dev/null 2>&1 || true # an old Gradle process would keep the old Node
./gradlew assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
cd ..
cp android/app/build/outputs/apk/release/app-release.apk Khairiyat.apk
echo; echo "BAN GAYI: $(pwd)/Khairiyat.apk"
