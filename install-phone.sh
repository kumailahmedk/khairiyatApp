#!/usr/bin/env bash
# Installs Khairiyat.apk by USB cable on every connected Android phone, over the old app (nothing is lost),
# and allows the emergency SMS. Android blocks that permission for an APK opened on the phone itself.
#   bash install-phone.sh
cd "$(dirname "$0")" || exit 1
PKG=com.khairiyat.app
ADB="$(command -v adb || true)"
[ -n "$ADB" ] || ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
[ -x "$ADB" ] || { echo "adb nahi mila. Android Studio > SDK Manager > SDK Tools > Android SDK Platform-Tools install karein."; exit 1; }
[ -f Khairiyat.apk ] || { echo "Khairiyat.apk nahi hai. Pehle: bash build.sh"; exit 1; }
"$ADB" start-server >/dev/null 2>&1
LIST="$("$ADB" devices | tail -n +2)"
if echo "$LIST" | grep -q unauthorized; then echo "Phone ki screen dekhein: 'Allow USB debugging' par Allow dabayein, phir yeh command dobara chalayein."; fi
PHONES="$(echo "$LIST" | awk '$2=="device"{print $1}')"
[ -n "$PHONES" ] || { echo "Koi phone nahi mila. Cable lagayein aur phone mein USB debugging on karein."; exit 1; }
BAD=0
for P in $PHONES; do
  a() { "$ADB" -s "$P" "$@" </dev/null; }
  echo; echo "===== $(a shell getprop ro.product.manufacturer | tr -d '\r') $(a shell getprop ro.product.model | tr -d '\r'), Android $(a shell getprop ro.build.version.release | tr -d '\r') ====="
  if ! OUT="$(a install -r Khairiyat.apk 2>&1)"; then
    BAD=1; echo "$OUT" | tail -2
    case "$OUT" in
      *USER_RESTRICTED*) echo "Phone ne roka. Developer options mein 'Install via USB' on karein, aur phone par poochay to Install dabayein.";;
      *UPDATE_INCOMPATIBLE*) echo "Phone par app kisi aur key se bani hui hai. Kuch delete na karein, pehle yeh lines Claude ko dikhayein.";;
    esac
    continue
  fi
  echo "App: install ho gayi"
  a shell cmd appops set $PKG ACCESS_RESTRICTED_SETTINGS allow >/dev/null 2>&1 # the same as "Allow restricted settings"
  OUT="$(a shell pm grant $PKG android.permission.SEND_SMS 2>&1)"
  if a shell dumpsys package $PKG | grep -q "android.permission.SEND_SMS: granted=true"; then echo "SMS: ALLOW HO GAYA"
  else BAD=1; echo "SMS: abhi band hai. $(echo "$OUT" | grep -v '^$' | head -1)"; echo "Xiaomi/Redmi/Poco ho to Developer options mein 'USB debugging (Security settings)' bhi on karein, phir dobara chalayein."; fi
  a shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
done
exit $BAD
