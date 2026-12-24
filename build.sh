#!/usr/bin/env bash
# APK and IPA with one command, on a Mac:
#   bash build.sh            both
#   bash build.sh TEAMID     the IPA signed for a paid Apple team
# If one of them fails, the other is still built.
cd "$(dirname "$0")" || exit 1
TEAM="${1:-}"
APK="NAHI BANI"; IPA="NAHI BANI"

echo "===== 1/2 Android APK ====="
rm -f Khairiyat.apk
if bash build-apk.sh --clean && [ -f Khairiyat.apk ]; then APK="BAN GAYI  $PWD/Khairiyat.apk"; fi

echo; echo "===== 2/2 iPhone IPA ====="
rm -f Khairiyat.ipa
if bash build-ipa.sh ${TEAM:+"$TEAM"} && [ -f Khairiyat.ipa ]; then IPA="BAN GAYI  $PWD/Khairiyat.ipa"; fi

echo; echo "=============================="
echo "APK: $APK"
echo "IPA: $IPA"
echo "=============================="
if [ -f Khairiyat.apk ] || [ -f Khairiyat.ipa ]; then open . 2>/dev/null; fi
[ -f Khairiyat.apk ] && [ -f Khairiyat.ipa ]
