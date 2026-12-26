# CharacterBazaar Studio: app plan

> Yeh poori file `docs/APP_PLAN.md` mein save hogi (Step 0), taaki baad mein dekh sako.
> **Part A** = abhi is round mein kya banega. **Part B** = poora lamba plan (reference ke liye).

---

# PART A: Is round ka kaam: React Native mobile app v1 (offline, bina login)

## A1. Aapke faisle (19 Dec 2026)

| Sawal | Faisla |
|---|---|
| App kis mein | **React Native (Expo + TypeScript)**, iOS + Android ek code se |
| Folder | **`cb-studio/mobile/`**: alag folder, isi repo mein |
| Login | **Abhi nahi.** Login, store, payment, cloud sync aur AI baad wale round mein. |
| Pehli version | **Pura offline:** starter characters app ke andar, aur pack file se import |
| Is round mein | **Sirf mobile app.** Windows, security safai aur server baad mein. |
| Test device | **Android phone** pehle. iOS ka code compatible rahega, testing baad mein. |
| Kaam ka tarika | **Har step se pehle aapse poochna**, aur step ke baad phone par dikhana |

## A2. Kaise banega (technical)

```
mobile/ (Expo app)
├── Native screens (React Native): Projects, Library, Settings, Export/Share
├── WebView ──► bundled editor (frontend ka "mobile" static build)
│                 └─ api.ts mobile adapter ──postMessage──► RN bridge
├── Local static server (app ke andar, http://localhost)
│     serve karega: editor build + packs + project media (offline)
└── Storage: expo-file-system (projects/packs) + expo-sqlite (index)
```

- **Editor reuse hoga, dobara nahi likha jayega.** `frontend` mein ek **mobile build** jodenge: `CB_TARGET=mobile` ke saath `output: "export"`. Iska default desktop build (`standalone`) bilkul nahi badlega.
- Static export mein `editor/[id]` aur `app/api/*` nahi chalte. Isliye mobile ke liye ek naya page `/m/editor?id=...` banega.
- `frontend/lib/api.ts` mein mobile adapter banega: `/api/...` calls ki jagah bridge se RN ko message jayega. Pictures aur character players (`/media/...`) app ka local server serve karega.
- **Character packs (offline):** desktop app pehle se packs install aur index karta hai (`frontend/lib/server/localCharacterLibrary.ts`). Wahan se ek tayyar **`.cbpack`** (indexed folder + catalog JSON ka zip) banega, jise phone sirf unzip karega. Isse 873 lines ka importer phone par port nahi karna padega. Starter characters bhi `.cbpack` ke roop mein app mein bundled honge.
  - *Note:* yeh packs CreateJS JS hain. Android par yeh theek hai. iOS release se pehle data-pack converter chahiye (Part B, section 3.4).
- **Expo Go ki limit:** local server native module hai, isliye Step 3 se **development build** chahiye. Uske liye do raaste hain: EAS Build (cloud, free Expo account) ya Mac par Android Studio. Aapke Mac par abhi Android SDK aur Xcode nahi hain, isliye Step 3 se pehle poochunga.

## A3. Steps (har step se pehle aapse confirm karunga)

| Step | Kya banega | Aapse kya poochna hai | Phone par kya dikhega |
|---|---|---|---|
| **0. Plan save** | Yeh file → `docs/APP_PLAN.md`. Memory mein note. | — | — |
| **1. App skeleton** | `mobile/` mein Expo app (expo-router, TypeScript), tabs: Projects, Library, Settings. App ka naam aur icon. | App ka naam/icon; phone par **Expo Go** install karna | App khulti hai, 3 tabs dikhte hain |
| **2. Projects (native)** | Naya project (16:9, 9:16, 1:1), list, rename, duplicate, delete, thumbnails. `expo-file-system` + `expo-sqlite` mein save. | Project ke default sizes/fps | Projects bante hain aur app band karke kholne par bhi rehte hain |
| **3. Editor in WebView** | `frontend` mobile build + `/m/editor` page + api mobile adapter + bridge + local server; build script `npm run build:mobile`, jo output `mobile/assets/editor/` mein copy karega | Dev build: EAS ya Android Studio? | Project kholne par editor canvas khulta hai, offline bhi |
| **4. Character packs** | Starter packs bundled; Library tab mein `.cbpack` import (`expo-document-picker`); desktop app mein chhota sa "Export for mobile" button | Kaunse characters starter mein jayenge; desktop mein button jodne ki permission | Character list dikhti hai, canvas par add hota hai |
| **5. Touch editor** | Editor mein `mode=mobile`: desktop tools chhupe, bade buttons, pinch/drag, action/pose chunna, simple timeline, text, background, music | Kaunse tools phone par zaroori hain (list dikhaunga) | Ungli se character animate kar sakte ho |
| **6. Export + share** | MP4 export (WebCodecs; na chale to native fallback), Gallery mein save, WhatsApp/Instagram share | Export quality options, watermark chahiye ya nahi | 30 sec video banta hai aur share hota hai |
| **7. Test APK** | EAS se Android APK/AAB, sasta phone test, crash/performance fix | Play Store account abhi banana hai ya baad mein | APK install karke kisi ko bhi de sakte ho |

## A4. Is round mein NAHI hoga
- ❌ Login/account, cloud sync, store, payment, AI (baad wala round)
- ❌ Windows app, security safai, server ka kaam. **Dhyan rahe:** admin password (`frontend/lib/server/adminAuth.ts`) aur `.env` git wali dikkat abhi bhi baaki hai. Public release se pehle theek karni hogi.
- ❌ Desktop editor ke behaviour mein badlav. Sirf mobile build mode aur ek "Export for mobile" button (Step 4, poochkar).
- ❌ iOS build/App Store (code compatible rahega)
- ❌ Editor ko React Native mein dobara likhna, ya WebView mein live website load karna

## A5. Verification (Part A)
- Har step ke baad Android phone par chalakar dikhana (Expo Go, Step 3 se dev build).
- **Desktop safe:** Steps 3–5 ke baad `cd frontend && npm run build` aur Mac app (`npm run desktop:dev`) pehle jaise chalein. Mobile mode desktop mein na aaye.
- **Offline:** airplane mode mein app kholo, project banao, character lagao, MP4 export karo. App band karke kholne par sab wapas mile.
- **Storage:** 10 projects + 3 packs ke baad app ka size aur load time note karo.
- **Sasta phone:** 3–4 GB RAM wale Android par editor smooth chale aur export crash na ho.

---

# PART B: Poora plan (reference, baad ke rounds ke liye)

> Part A ke faislon ke hisaab se: login aur online features baad mein aayenge, aur mobile ki pehli version offline hogi.

## Ek nazar mein

| | Faisla |
|---|---|
| **Kis ke liye** | Public users: website aur App Store/Play Store se download |
| **Mac + Windows** | Abhi wala Electron app (full pro editor). Windows ka .exe naya banega. |
| **iOS + Android** | Ek **React Native (Expo)** app, **hybrid**: login, store, projects aur payment native screens mein; editor canvas app ke andar bundled WebView mein (wahi editor code, simple touch UI ke saath) |
| **Offline / Online** | **Local-first:** editing aur export bina internet ke. Login, cloud sync, store, AI aur payment ke liye internet. |
| **Server** | Django (`backend/`): accounts, license, sync, packs, payments, admin panel. AI (`ai_service/`) sirf server par. |
| **Kul time (andaza)** | ~5 mahine, 2 developers ke saath (section 6) |

---

## 1. Context: abhi kya hai, aur kya kami hai

**Abhi ke paas yeh hai:**
- Next.js + React editor (~54k lines): canvas, timeline, poses, pen/brush tools, FLA import, aur WebCodecs se MP4/GIF export (`frontend/lib/export/exportHere.ts`).
- Mac Electron app v0.1.14: notarized DMG, signed auto-updater (`frontend/electron/`).
- Projects aur library device par save hote hain (`frontend/lib/server/localStore.ts`).
- Django backend aur AI service, lekin public use ke liye taiyaar nahi.

**Public launch se pehle kami yeh hai:**
- Login nahi hai: `/login` seedha dashboard par redirect karta hai.
- Payment nahi hai.
- Admin password code mein likha hai: `frontend/lib/server/adminAuth.ts`.
- `.env` file git mein commit hai.
- Django ke API bina auth ke khule hain.
- Windows build nahi hai.
- Mobile app nahi hai.

---

## 2. Feature matrix: kahan kya milega

✅ = milega · ⚪ = simple version · ❌ = nahi milega · 🌐 = internet chahiye

| Feature | Mac / Windows | iPad / Android tablet | Phone | Offline? |
|---|---|---|---|---|
| Projects: banana, kholna, autosave, duplicate | ✅ | ✅ | ✅ | ✅ |
| Templates se shuru karna | ✅ | ✅ | ✅ | ✅ (bundled) |
| Character add karna, action/pose chunna | ✅ | ✅ | ✅ | ✅ (downloaded packs) |
| Move/scale/rotate (mouse ya pinch) | ✅ | ✅ | ✅ | ✅ |
| Timeline, keyframes | ✅ full | ⚪ scenes + clips + keys | ⚪ scenes + clips | ✅ |
| Color change, part replacement | ✅ | ✅ | ⚪ presets | ✅ |
| Text, background, music/SFX | ✅ | ✅ | ✅ | ✅ |
| Pen, Pencil, Brush, Direct Selection, Expand, Align | ✅ | ❌ | ❌ | ✅ |
| FLA / Animate pack import | ✅ | ❌ | ❌ | ✅ |
| Keyboard shortcuts | ✅ (Mac ⌘, Windows Ctrl) | ⚪ (keyboard lagaya ho to) | ❌ | ✅ |
| MP4 export | ✅ | ✅ | ✅ (720p/1080p) | ✅ |
| GIF export | ✅ | ✅ | ⚪ | ✅ |
| Share (WhatsApp, Instagram, Gallery) | ⚪ (file save) | ✅ | ✅ | ✅ |
| Login, account | ✅ | ✅ | ✅ | 🌐 (pehli baar) |
| Cloud backup + sync across devices | ✅ | ✅ | ✅ | 🌐 |
| Character Store, pack download | ✅ | ✅ | ✅ | 🌐 (download ke baad offline) |
| AI background, prompt se animation | ✅ | ✅ | ✅ | 🌐 |
| Plan kharidna | Razorpay | Apple/Google IAP | Apple/Google IAP | 🌐 |

---

## 3. Architecture

```
            ┌──────────── Django server (HTTPS) ────────────┐
            │ Accounts · License · Sync · Packs (R2/S3)      │
            │ Payments (Razorpay + RevenueCat webhooks)      │
            │ Admin panel (sirf web) · AI service (proxy)    │
            └───────────────▲───────────────▲───────────────┘
                            │ CloudAdapter  │
   ┌────────────────────────┴──┐       ┌────┴─────────────────────────────┐
   │ Electron (Mac/Windows)    │       │ React Native / Expo (iOS/Android)│
   │  Next.js editor (full)    │       │  Native screens: login, projects,│
   │  LocalAdapter = Next API  │       │  store, payment, share           │
   │  routes + userData folder │       │  WebView: bundled editor (touch) │
   └───────────────────────────┘       │  LocalAdapter = bridge → RN files│
                                       └──────────────────────────────────┘
```

### 3.1 Storage adapter: sabse zaroori code change
`frontend/lib/api.ts` abhi seedha `/api/...` ko fetch karta hai. Iske peeche ek interface banega:
- **`LocalAdapter`**
  - Desktop par: abhi wale Next route handlers (`frontend/app/api/*`) aur `localStore.ts`.
  - Mobile par: WebView `postMessage` bridge se React Native ko request jayegi, aur RN file system/SQLite mein save karega.
- **`CloudAdapter`**: Django API, login token ke saath.
- **Rule:** save hamesha pehle local mein hoga. Online hone par background sync queue cloud par bhejegi.

### 3.2 Sync ke rules
- Har project ka `version` number aur `updatedAt` hoga.
- Assets (pictures, audio) content-hash se upload honge, taaki ek file dobara upload na ho.
- Conflict ho (dono devices par offline edit hua) to **dono copies rakho**: "Project (Mac copy)". Chupchaap overwrite kabhi nahi.

### 3.3 Offline license
- Login par server ek **signed license token** dega: plan, expiry, device id.
- Signature Ed25519 se hoga, wahi tarika jo updater mein hai (`frontend/electron/update-key.cjs`).
- App token ko offline verify karegi. **14 din** bina internet chalegi, uske baad ek baar online aana hoga.
- Plan khatam ho jaye to bhi app khulegi aur purane projects dikhenge (free plan ki limits ke saath). Data kabhi lock nahi hoga.

### 3.4 Mobile app (React Native, hybrid): detail
**Hybrid kyun:** editor canvas 2D, CreateJS aur WebCodecs par chalta hai. React Native mein DOM/canvas nahi hota, isliye pura rewrite 6+ mahine ka kaam hai aur do editors maintain karne padenge. Yeh faisla aap le chuke ho.

| Hissa | Kaise |
|---|---|
| Project folder | Repo mein naya `mobile/` (Expo + TypeScript). Shared types `frontend/types` se (npm workspaces). |
| Native screens | Login, onboarding, projects grid, store, library, settings, paywall |
| Editor | `frontend` ka **mobile build** (`output: "export"`, static). App ke andar bundled, aur ek chhote local server se `http://localhost` par serve hoga (`file://` par WebCodecs, workers aur fetch theek nahi chalte; localhost secure context hai). |
| Editor route | Static export mein `editor/[id]` dynamic route aur `app/api/*` nahi chalte. Mobile ke liye `/m/editor?id=` jaisa ek page, aur saara data bridge se. |
| Touch UI | Editor mein `mode=mobile`: desktop tools chhupe, bade buttons, pinch/drag gestures, bottom sheets |
| Bridge | Typed messages, ek shared file mein: `project.save/load/list`, `library.list/readFile`, `export.frame/done`, `store.open`, `share.video` |
| Storage | `expo-file-system` (project JSON + assets), `expo-sqlite` (index, sync queue) |
| Export | Pehle WebView WebCodecs. Support na ho to frames RN ko jayenge aur native encoder (AVFoundation / MediaCodec module) MP4 banayega. |
| Payment | `react-native-purchases` (RevenueCat): Apple IAP + Google Play Billing |
| Share | `expo-sharing`, `expo-media-library` |
| Updates | Store releases. Sirf JS/UI ke chhote fixes Expo EAS Update se. |

**Character packs mobile ke liye:** Animate packs JavaScript (CreateJS) hote hain, aur Apple guideline 2.5.2 baad mein code download karne nahi deti. Isliye **server par packs ko data format mein convert** kiya jayega (native doc JSON + SVG/PNG, jo `frontend/lib/native/loadDoc.ts` aur `render.ts` padhte hain). Mobile sirf yeh data packs download karega. Desktop par purane packs waise hi chalte rahenge.

---

## 4. App mein kya HONA CHAHIYE (checklist)

**Product**
- [ ] Offline editing + export har platform par
- [ ] Login: email OTP + Google + **Sign in with Apple** (Google login diya to iOS par Apple login zaroori hai)
- [ ] Cloud backup/sync, "dono copies rakho" conflict rule ke saath
- [ ] Character Store: packs ka preview, download, "Downloaded" tab, storage size dikhe
- [ ] Free aur Pro plan; ek account ka plan sab devices par
- [ ] Autosave, crash recovery, project file export/import (`frontend/lib/projectFile.ts`)
- [ ] Onboarding: 3 screen tutorial + 3–5 ready templates
- [ ] Hindi + English UI (target users ke hisaab se)

**Server**
- [ ] Models: User, Device, Plan, Subscription, License, Pack, Purchase, ProjectSync (naya `accounts` app + `backend/projects/models.py`)
- [ ] JWT access + refresh tokens, har API par auth, rate limit
- [ ] Pack storage Cloudflare R2/S3 par, signed download URLs
- [ ] Razorpay + RevenueCat webhooks se plan update
- [ ] Admin panel (sirf web): pack upload/convert, users, plans, refunds
- [ ] HTTPS, rozana DB backup, Sentry error logging

**Release aur legal**
- [ ] Mac: notarized DMG (pehle se hai: `frontend/electron/notarize.cjs`)
- [ ] Windows: code-signing certificate ke saath signed .exe (warna SmartScreen warning aayegi)
- [ ] iOS: TestFlight → App Store, privacy label
- [ ] Android: AAB (EAS Build), upload keystore safe jagah, Data Safety form
- [ ] Privacy Policy, Terms, Refund Policy, aur **app ke andar account delete** (Apple aur Google dono ka rule)

---

## 5. App mein kya NAHI HONA CHAHIYE

### 5.1 Security: Phase 0 mein hi theek karna hai
| ❌ Nahi hona chahiye | Abhi kahan hai | Kya karna hai |
|---|---|---|
| Code mein admin password `admin / CBStudio@2026` | `frontend/lib/server/adminAuth.ts:4-5` | `/admin` page aur admin APIs public build se hatao. Admin sirf server par. |
| `.env` git mein | repo root (`git ls-files` mein dikhta hai) | `git rm --cached .env`. Jo bhi key kabhi asli rahi ho, use badal do. |
| App build mein secrets (Cloudflare/OpenAI keys, Django secret, DB password, release private key) | `.env`, `NEXT_PUBLIC_*` | Secrets sirf server par. `NEXT_PUBLIC_*` mein jo jata hai, wo sab public hota hai. |
| Bina auth ke server API | `backend/projects/views.py` | Har endpoint par token check |
| Electron mein `nodeIntegration` ON | abhi sahi hai (`frontend/electron/main.cjs:227-231`) | Aise hi rakhna hai |

### 5.2 Build/package mein nahi jaana chahiye
- ❌ Docker, Postgres, Redis, Python, Celery: kisi bhi app ke andar nahi. Yeh sab sirf server par.
- ❌ Dev pages: `/native-lab`, `/login` aur `/signup` ke fake redirect, dummy `/pricing`. (`/stage-c/render` export ke liye zaroori hai, use rakhna hai.)
- ❌ `samples/Kallu Character.fla.zip`, `tools/` ke test scripts, root ki ~100 `V*.md` files. Notes `docs/` mein jayenge.
- ❌ LAN scripts (`start-lan.*`) aur `frontend/next.config.ts` ke `allowedDevOrigins` IP addresses
- ❌ Paid packs app ke andar bundled. Sirf free starter pack bundled hoga.

### 5.3 Product mein nahi
- ❌ Phone par Pen/Expand/FLA import jaise desktop tools. Touch par yeh kaam ke nahi hain.
- ❌ Pura editor React Native/Skia mein dobara likhna
- ❌ WebView mein live website (`https://...`) load karna. Isse offline nahi chalega, aur Apple "website wrapper" bol kar reject karta hai.
- ❌ Mobile par raw CreateJS/JS packs download karna (Apple 2.5.2)
- ❌ Mobile app ke andar Razorpay ya "website par sasta kharido" link. Apple/Google reject karenge.
- ❌ Internet na ho to app band ho jana, ya plan khatam hone par user ke projects lock ho jana
- ❌ Server render ko zaroori banana. Export device par hi hoga.
- ❌ Bina permission ke tracking/analytics
- ❌ Unsigned builds public ko dena

---

## 6. Kaam ka order

Andaza 2 developers ka hai (ek web/desktop + server, ek mobile). Ek developer ho to time lagbhag dugna samjho.

| Phase | Kaam | Time | Done kab maana jaye |
|---|---|---|---|
| **0. Safai + security** | `.env` git se bahar, keys badlo, admin password aur admin page hatao, dev pages aur notes hatao. `package.json` ka `electronVersion: 32.3.3` vs `electron ^39` mismatch theek karo. | 1–2 hafte | DMG mein secret scan saaf aaye |
| **1. Server** | `accounts` app, JWT, devices, signed license, plans, packs R2/S3 par, admin panel, production deploy (HTTPS, backup, Sentry) | 4 hafte | Bina token 401; login karke license token mile |
| **2. Storage adapter + sync** (desktop) | `frontend/lib/api.ts` ke peeche Local/Cloud adapter, login screen, offline banner, sync status, Store tab | 3 hafte | Mac par offline edit → online hote hi cloud mein |
| **3. Windows** (Phase 1 ke saath parallel) | `nsis` target + signing. Windows log path (abhi `~/Library/Logs` hardcoded hai: `frontend/electron/main.cjs:19`). `desktop:prepare` ke `rm/cp` ko Node script mein badlo. Updater Windows par bhi (`frontend/electron/updater.cjs:210` abhi sirf darwin). Ctrl shortcuts. GitHub Actions par Mac + Windows builds. | 2–3 hafte | Saaf Windows 10/11 par install, update, export |
| **4a. Mobile shell** | `mobile/` Expo app, login, projects grid, local storage, sync queue | 2 hafte | Phone par login + projects sync |
| **4b. Mobile editor** | `frontend` mobile static build, localhost serve, typed bridge, touch UI | 3–4 hafte | Phone par character lagao, animate karo, save karo, offline bhi |
| **4c. Packs for mobile** | Server par Animate → data pack converter, Store screen, downloads | 2 hafte | Top 20 characters mobile par desktop jaise dikhen |
| **4d. Export + payment** | WebCodecs + native fallback encoder, share, RevenueCat paywall, TestFlight + Play internal testing | 2–3 hafte | 30 sec video sasta Android aur iPhone par export ho |
| **5. Launch** | Razorpay (desktop/web), plan limits, 50–100 beta users, store listings, public launch | 2–3 hafte | Store approval + 1 hafta beta bina bade crash ke |

Phase 0 → 1 → 2 order mein honge. Phase 3 (Windows), Phase 1 ke saath parallel chalega. Phase 4 tab shuru hoga jab Phase 1 ke APIs ready hon.

---

## 7. Risks aur bachav

| Risk | Asar | Bachav |
|---|---|---|
| Saste Android par WebView editor slow | Lag, crash | Phase 4b ki shuruat mein hi ek sasta phone (3–4 GB RAM) par test. Phone par character count aur resolution ki limit. |
| iOS WebView mein WebCodecs na chale | Export fail | Native encoder fallback (4d). iOS 16+ minimum rakho. |
| Pack converter har Animate pack sahi convert na kare | Mobile par character galat dikhe | Har pack ko admin panel mein preview karke approve karo. Fail hua pack mobile par na dikhe. |
| Apple review reject (2.5.2, 4.2 wrapper, IAP) | Launch late | Bundled editor, sirf data packs, native screens, IAP. 4d mein jaldi TestFlight review. |
| Sync conflict mein kaam kho jaye | User ka bharosa jaye | "Dono copies rakho" rule, local backup 30 din tak |
| Do platforms par editor alag chalne lage | Bugs double | Ek hi `frontend` code; mobile sirf ek `mode`. CI mein dono builds har commit par. |

---

## 8. Kharche (lagbhag)

- Apple Developer: $99/saal
- Google Play: $25 ek baar
- Windows code-signing certificate: ~$200–400/saal
- Server (VPS + Postgres + R2): shuru mein ~$30–60/mahina
- RevenueCat: shuru mein free (kamai ki ek seema tak)
- Store fees: Apple/Google 15% (chhote developer program mein), Razorpay ~2%

---

## 9. Faisle jo aapko Phase 1 se pehle lene hain (mera suggestion bracket mein)

1. **Free plan mein kya milega?** (Suggestion: 5 projects, starter characters, 720p export watermark ke saath, 10 AI credits/mahina)
2. **Pro plan ki keemat aur type?** (Suggestion: monthly + yearly subscription; packs alag se bhi kharid sakein)
3. **Login ka tarika?** (Suggestion: email OTP + Google + Apple. Phone OTP baad mein, kyunki SMS ka kharcha hai.)
4. **Cloud storage?** (Suggestion: Cloudflare R2. Sasta hai, download ka charge nahi, aur aap pehle se Cloudflare use karte ho.)
5. **Mobile par minimum version?** (Suggestion: iOS 16+, Android 9+)

---

## 10. Verification: har phase ke baad check

- **Offline:** internet band karo. Project banao, character lagao, MP4 export karo. App band karke kholo, sab wapas mile. Mobile par yahi airplane mode mein.
- **Sync:** Mac par project banao, Windows aur phone par login karo, wahi project dikhe. Dono jagah offline edit karke conflict par do copies banen.
- **License:** device ki date 15 din aage karo, app online aane ko bole. Plan khatam hone par purane projects khulen.
- **Secret scan:** DMG/EXE/APK/IPA unzip karke `CBStudio@2026`, `CLOUDFLARE`, `SECRET_KEY`, `PRIVATE KEY` search karo. Kuch nahi milna chahiye.
- **API security:** bina token ke Django API call karo, 401 aaye. Doosre user ka project id try karo, 403/404 aaye.
- **Install/update:** saaf Mac (10.15+), Windows 10/11, 2–3 Android (ek sasta), iPhone + iPad (TestFlight) par install karke purani version se update karo.
- **Mobile export:** 30 sec ka 1080p MP4. Time, memory aur battery check karo. WebCodecs band karke native fallback test karo.
- **Payment:** Razorpay test mode, Apple sandbox, Google test track. Kharido, cancel karo, refund karo, aur plan teeno platforms par sahi dikhe.
- **Existing checks:** `backend/projects/tests.py` aur `tools/desktop/release.cjs` har release se pehle.
