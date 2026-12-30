# Khairiyat — Status aur Checklist

_Family safety app ("Beta kahan ho" se behtar). Free, bina ads, sirf logon ki madad ke liye._

Aakhri update: 30 Dec 2026

Nishaniyan: `[x]` = ho gaya · `[~]` = bana hai, test baaki · `[ ]` = baaki / nahi hua

---

## ✅ Core (ban gaya, chal raha hai)

- [x] **Family setup** — parent account, bachay/parent ko **code se jodna**, parent-locked child settings
- [x] **Location** — parent bachay ki location kabhi bhi dekhe, screen par **address**, battery ke sath update, **timeline/logs**
- [x] **Help / SOS** — bacha ek tap → parent ko alert + **emergency contacts ko SMS** (location + Google Maps link)
- [x] **Accident / jhatka detection** — crash par khud alert (har waqt ya sirf sawari mein)
- [x] **Emergency contacts**
- [x] **Alerts ke raaste** — Expo push (Android), SIM SMS, Twilio, WhatsApp
- [x] **Background mein chalna** — Android solid
- [x] **Multiple children** + **sibling watchers**
- [x] **3 zabaanein** — English, Urdu, Roman Urdu

## ✅ Communication

- [x] **Chat** — private + group
- [x] **Calling** — SIM aur WhatsApp call _(in-app WebRTC bhi hai, par connect hona confirm nahi)_
- [x] **Voice message** — bacha awaz bheje, parent sune

## 🔧 Video message (bana hai, aakhri test baaki)

- [x] Record + upload — **confirmed chal raha hai (1 clip server par aayi)**
- [~] Parent playback — fix diya, test baaki
- [ ] Android build chala kar aakhri test

## ⏸️ Rok diya / paused

- [ ] **Live video (CCTV-style)** — band _(free mein TURN server ke baghair reliable nahi; code comment mein mehfooz)_
- [ ] **Web push (band iPhone par alert)** — hata diya _(Apple push $99 wala raasta chuna gaya)_

## ❌ Abhi nahi bana

- [ ] **Voice se secret word** (mic se sun kar) — background listening free mein mushkil

## 📱 iPhone

- [~] Background watch — test baaki (lock karein, swipe na karein)
- [ ] Band/swiped app par alert — sirf **Apple $99 account** se mumkin

## 🧹 Haal hi mein

- [x] **Police 15 / Rescue 1122** hata diye (alert SMS aur buttons dono se)
- [x] Secret word silent alert, highlighted replies, return timer / outings, home-school places — **maujood**

---

## 📋 Agla kaam (To-do)

- [ ] **Android build** — `nvm use 22` → `cd android && ./gradlew --stop && cd ..` → `bash build-apk.sh --clean`
- [ ] Video message ka **aakhri test** (bacha bheje → iPhone par chale)
- [ ] In-app call ki awaz dono taraf confirm karna — ya sirf SIM/WhatsApp par rehna
- [ ] (Optional) iPhone ke liye Apple Developer account → push + band-app ghanti

## 🛠️ Build / run notes

- **Node 22.13+ zaroori** — `nvm use 22` (project `.nvmrc` = 22)
- **APK banayein:** `bash build-apk.sh --clean` → `Khairiyat.apk` → `bash install-phone.sh`
- **Database setup:** `npm run supabase:setup -- iikzihmzhiimvhnlqkjt`
- **Alert/push health check:** `npm run check -- iikzihmzhiimvhnlqkjt`
- Gradle "Node 20" error aaye → daemon purana hai: `cd android && ./gradlew --stop` phir Node 22 se build
