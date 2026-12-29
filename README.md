# Khairiyat

Family check-in app: React Native (Expo SDK 58) + Supabase. Pehle Android.

## Chalane ka tareeqa

1. **Install:** `npm install`
2. **Supabase:** supabase.com par free project banayein. Dashboard ke address mein `/project/` ke baad 20 huroof us ka ref hain. Phir:

   ```
   npm run supabase:setup -- <project-ref>
   ```

   Yeh login karata hai, anonymous sign-in on karta hai, saari SQL files tarteeb se chalata hai, push function aur us ka secret lagata hai, aur `.env` banata hai. Dobara chalana mehfooz hai.
3. **Keys:** `.env` GitHub par nahi jati. `service_role` / `sb_secret_` key app ya repo mein kabhi na daalein.
4. **Push (Expo aur Firebase, dono muft):**
   - `npx eas-cli@latest login`, phir `npx eas-cli@latest init`. Yeh `app.json` mein project id likhta hai.
   - Firebase console mein project aur us mein Android app `com.khairiyat.app` banayein. `google-services.json` is folder mein rakhein.
   - Firebase > Project settings > Service accounts > Generate new private key. Phir `npx eas-cli@latest credentials`: Android > Google Service Account > FCM V1 mein yeh file dein. **Yeh file asli raaz hai, GitHub par kabhi na daalein.**
5. **APK (Mac par):**

   ```
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
   npx expo prebuild -p android --clean
   cd android
   ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
   ```

   APK: `android/app/build/outputs/apk/release/app-release.apk`. Expo Go mein yeh app poori nahi chalti.
6. **Twilio (marzi hai, paid):** dashboard > Edge Functions > Secrets mein `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` daalein.

### SQL files pehle se chala chuke hain?

Setup khud pehchan leta hai aur unhein dobara nahi chalata. Adhoori chali hon to ruk jata hai.

## APK aur IPA aik saath

`bash build.sh`. Aik fail ho to doosri phir bhi banti hai.

## iPhone (.ipa)

- **Muft:** `bash build-ipa.sh` se bina sign ki `Khairiyat.ipa` banti hai. Sideloadly se apni Apple ID ke saath install karein. 7 din baad dobara install karni parti hai, aur push nahi chalti.
- **Paid Apple team:** `bash build-ipa.sh TEAMID`. Push ke saath, registered phones par.
- iPhone par accident detection aur khud SMS nahi chalte. Parent ko Settings mein yeh nazar aata hai.

## Kaun kya dekh sakta hai

| | Location aur alert | Settings badalna | SOS "sambhal raha hoon" |
|---|---|---|---|
| Parent | Sab bachay | Haan | Haan |
| Bhai/behan 18 se kam, parent ki ijazat se | Sirf chune hue bachay | Nahi | Nahi, warna SMS ruk jate |
| Bara bhai/behan ya rishtedar ("helper" code) | Sirf chune hue bachay | Nahi | Haan |

Bachay ko hamesha bataya jata hai ke kaun dekh sakta hai.

## Emergency SMS: do raaste

1. **SIM (muft, sirf SIM ka rate):** SOS par server har minute agla contact batata hai aur bachay ka phone apni SIM se SMS bhejta hai. Internet na ho to phone sab contacts ko foran SMS karta hai.
2. **Twilio (backup):** phone 40 second tak SMS na bheje (phone toota, balance khatam) to server Twilio se bhejta hai. Checks har minute chalte hain, is liye takreeban 1 se 2 minute lagte hain. **Twilio set na ho to yeh backup nahi hai.**

**SMS ki ijazat "blocked" ya grey ho (Android 15+):** yeh sirf APK se install hui apps par hota hai. App info > ⋮ > "Allow restricted settings", phir Permissions > SMS > Allow. Ya USB se install karein: `~/Library/Android/sdk/platform-tools/adb install -r Khairiyat.apk`.

3. **WhatsApp (khud jata hai, paid):** har contact ko SMS ke saath WhatsApp bhi, un phones ke liye jin mein SIM nahi chalti. Bachay ke phone par internet hona chahiye. Meta Business mein:
   - WhatsApp app banayein aur aik number register karein jo aam WhatsApp par na chal raha ho.
   - Template banayein: naam `emergency_alert`, category **Utility**, language **English**, body: `Khairiyat emergency alert: {{1}} Please call them now.`
   - Supabase > Edge Functions > Secrets: `WHATSAPP_TOKEN` (permanent system user token), `WHATSAPP_PHONE_ID`. Set na hon to WhatsApp nahi jata, baqi sab chalta hai.
4. **Muft raasta:** contact ko app mein "helper" banayein. Us ko push alert internet par muft milta hai.

Parents apna number bhi contacts mein daalein, warna internet na hone par unhein kuch nahi milega.

## Background aur battery

Accident detection ek alag Android service hai (`modules/crash-detector`). App band ho, screen band ho, ya phone restart ho, yeh phir bhi chalti hai:

1. **Sawari pehchanna:** Google Play services gaari, bike ya cycle ka safar pehchan kar service jagata hai (1 se 2 minute lag sakte hain). "Safar shuru" dabane par foran chalti hai. Sawari ke 5 minute baad band.
2. **Jhatka:** alarm ke saath 15 second "Kya tum theek ho?".
3. **Jawab nahi:** server ko khabar. 20 second mein server na mile to phone khud SIM se sab contacts ko SMS karta hai.

Parent "Har waqt" bhi chun sakta hai, battery zyada lagegi. Android 8 ya naya chahiye. Service chalte waqt notification hamesha nazar aati hai, yeh Android aur Play Store dono ki shart hai.

**Yeh isay band kar sakta hai:** Settings se Force stop, ya Xiaomi/Oppo/Vivo/Infinix/Tecno ka battery saver jab tak Autostart on na ho.

| Halat | GPS | Motion sensor |
|---|---|---|
| Safar nahi | Har 5 minute (battery 20% se kam: 15 minute), Wi-Fi/network se andaza. Parent band kare to sirf geofence | Band ("Har waqt" ke siwa) |
| Safar | Har 45 second / 75 m, 2 minute ke batch mein | On, 4 second ke batch mein |
| Safar, battery 20% ya kam | Har 3 minute / 200 m, kam accuracy | On |
| "Kahan ho?" | Ek location, 2 minute mein ek dafa | Waisa hi |
| SOS | Poori accuracy, har 10 second | On |

GPS ke rules `src/policy.ts` mein, sensor ke `Safety.kt` mein hain.

## Parent lock

- Lock server par hai (`001_init.sql`), sirf button chhupaya nahi gaya. Bachay ka account settings badalne ki request bheje to database mana kar deta hai.
- Android kisi aam app ko yeh ikhtiyar nahi deta ke bacha usay uninstall, force stop, ya permission band na kar sake. In soorton mein parent ko alert jata hai: permission band ho to agle check par, app ya phone band ho to takreeban 90 minute mein.
- Sakht lock ke liye Google Family Link se app hatana band karein.
- Lock sirf 18 saal se kam ke liye hai, aur bachay ko hamesha nazar aata hai ke kya on hai. Google Play yahi mangta hai; baray logon ki tracking ki ijazat nahi.

## Tests

- `npm test`: database rules (asli Postgres engine, memory mein) aur battery rules
- `npm run test:kotlin`: accident detector (Java chahiye)
- `npm run typecheck`

## Abhi baqi

- [x] Pehla asli APK build
- [ ] Background service ka test: app band, screen band, restart, phir bike ya gaari
- [ ] Do asli phones par test: screen band, Doze, Xiaomi/Oppo/Vivo/Infinix ki battery settings, reboot
- [ ] Asli battery napna (ek din, safar ke saath aur baghair)
- [ ] Accident ki limits asli bike, rickshaw aur gaari ke data par set karna. Abhi yeh andazay hain.
- [ ] SIM SMS ka test: dual SIM, balance khatam, airplane mode, internet band
- [ ] Play Console mein SMS permission ka declaration form
- [ ] Account aur data delete ka button, privacy policy (Play Store ke liye zaroori)
- [ ] App icon, iPhone par accident detection

## Calls aur awaz wala alert

- **App se call**: WebRTC, awaz seedhi phone se phone (encrypted). Server sirf jorta hai (`calls` table). Seedha raasta na mile (kuch mobile networks par) to awaz Supabase Realtime ke zariye jati hai: 5 messages har second, aam phone call jaisi quality.
- App band ho to ghanti push se aati hai. iPhone par is ke liye paid Apple team chahiye.
- **Awaz bhejo**: 10 second ki recording, alert ke saath. `voices` table, 30 din baad delete.
- Naye sounds ke liye `supabase:setup` dobara chalana zaroori hai (push function badla hai).

## SMS ki ijazat nahi mil rahi

Phone USB se lagayein (USB debugging on) aur `bash install-phone.sh` chalayein. App purani ke upar install hoti hai aur SMS allow ho jata hai.

## Code ka naqsha

| Jagah | Kaam |
|---|---|
| `App.tsx` | Login, tabs, aur poori screen wali cheezein (call, emergency) |
| `src/background.ts` | Location, battery, geofence, SOS, app band hone par bhi |
| `src/policy.ts` | Chote hisab, bina React Native ke. In ke tests `tests/policy.test.ts` mein |
| `src/ui.tsx` | Button, AppText, ListItem, rang aur icon |
| `src/i18n.ts` | `translate(english, urdu, romanUrdu)` |
| `src/useFamily.ts` | Server se family ka data, live |
| `src/voice.ts`, `src/callPage.ts` | Awaz, ghanti aur call |
| `src/screens/` | Har screen ki aik file |
| `src/screens/parent/`, `src/screens/settings/` | Bari screens ke hisse |
| `modules/crash-detector/` | Accident detection aur SIM SMS (Kotlin) |
| `supabase/migrations/` | Database. Chali hui file ko na badlein, nayi file banayein |

Code ek jaisa rakhne ke liye: `npm run format`.

## iPhone, background mein

Paid Apple account ke baghair push nahi hota. `src/iphoneWatch.ts` app ko background mein jagaye rakhta hai aur har 6 second mein server se poochta hai. App ko swipe kar ke band karne se yeh ruk jata hai. Paid account par (`bash build.sh TEAMID`) push khud lag jata hai aur yeh band ho jata hai.
