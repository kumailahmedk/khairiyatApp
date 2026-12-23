# Khairiyat

Family check-in app: React Native (Expo SDK 58) + Supabase. Pehle Android.

## Chalane ka tareeqa

1. **Install:** `npm install`
2. **Supabase:** supabase.com par free project banayein. Dashboard ke address mein `/project/` ke baad 20 huroof us ka ref hain. Phir:

   ```
   npm run supabase:setup -- <project-ref>
   ```

   Yeh login karata hai, anonymous sign-in on karta hai, chaaron SQL files tarteeb se chalata hai, push function aur us ka secret lagata hai, aur `.env` banata hai. Dobara chalana mehfooz hai.
3. **Keys:** `.env` GitHub par nahi jati. `service_role` / `sb_secret_` key app ya repo mein kabhi na daalein.
4. **Expo aur Firebase:**
   - `npx eas-cli@latest init`
   - Firebase mein `com.khairiyat.app` Android app banayein. `google-services.json` yahan rakhein aur `app.json` ke `android` mein `"googleServicesFile": "./google-services.json"` likhein.
   - `npx eas-cli@latest credentials` se FCM V1 service account key daalein.
   - `.env` ki dono values `npx eas-cli@latest env:create` se `preview` environment mein bhi daalein.
5. **APK:** `npx eas-cli@latest build -p android --profile preview`. Expo Go mein yeh app poori nahi chalti.
6. **Twilio (marzi hai, paid):** dashboard > Edge Functions > Secrets mein `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` daalein.

### SQL files pehle se chala chuke hain?

Setup "already exists" par rukega. Agar project mein koi asli data nahi to sab se aasan naya project hai. Warna jo files chal chuki hain unhein darj karein, misaal ke taur par 001 aur 003: `npx supabase@3.8.0 migration repair --remote --status applied 001 003`, phir setup dobara chalayein.

## Emergency SMS: do raaste

1. **SIM (muft, sirf SIM ka rate):** SOS par server har minute agla contact batata hai aur bachay ka phone apni SIM se SMS bhejta hai. Internet na ho to phone sab contacts ko foran SMS karta hai.
2. **Twilio (backup):** phone 40 second tak SMS na bheje (phone toota, balance khatam) to server Twilio se bhejta hai. Checks har minute chalte hain, is liye takreeban 1 se 2 minute lagte hain. **Twilio set na ho to yeh backup nahi hai.**

Parents apna number bhi contacts mein daalein, warna internet na hone par unhein kuch nahi milega.

## Battery

| Halat | GPS | Motion sensor |
|---|---|---|
| Safar nahi | Band. Sirf geofence | Band |
| Safar | Har 45 second / 75 m, 2 minute ke batch mein | On, 4 second ke batch mein |
| Safar, battery 20% ya kam | Har 3 minute / 200 m, kam accuracy | On (5% tak) |
| "Kahan ho?" | Ek location, 2 minute mein ek dafa | Band |
| SOS | Poori accuracy, har 10 second | Band |

Rules `src/policy.ts` mein hain. Live connection sirf tab hota hai jab app screen par ho.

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

- [ ] Pehla asli APK build. `CrashModule.kt` aur `SmsModule.kt` abhi Android SDK ke saath compile nahi hua.
- [ ] Do asli phones par test: screen band, Doze, Xiaomi/Oppo/Vivo/Infinix ki battery settings, reboot
- [ ] Asli battery napna (ek din, safar ke saath aur baghair)
- [ ] Accident ki limits asli bike, rickshaw aur gaari ke data par set karna. Abhi yeh andazay hain.
- [ ] SIM SMS ka test: dual SIM, balance khatam, airplane mode, internet band
- [ ] Play Console mein SMS permission ka declaration form
- [ ] Account aur data delete ka button, privacy policy (Play Store ke liye zaroori)
- [ ] App icon, iPhone par accident detection
