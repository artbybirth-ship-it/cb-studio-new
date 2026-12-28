# Editor ka phone wala hissa

Phone app ke andar wahi editor chalta hai jo desktop par hai. Is folder ki files use ungli aur chhoti screen ke layak
banati hain.

## Do "mobile" folder kyun hain

| Folder | Kya hai |
|---|---|
| `mobile/` (repo mein sabse upar, `frontend/` ke barabar mein) | Phone app: Home, projects ki list, phone mein save, `.cb` file banana aur kholna (React Native / Expo) |
| `frontend/lib/mobile/` (yeh folder) | Editor ka phone wala layout, ungli ka kaam, aur phone app se baat-cheet (web code) |

Phone app editor ko WebView mein dikhati hai.

## Files

| File | Kaam | Desktop editor bhi import karta hai? |
|---|---|---|
| `phone.css` | Phone ka layout: tool bar, menus, landscape ki patli patti. Sab kuch `html.cb-phone` ke andar | Nahi |
| `PhoneControls.tsx` | Undo, redo, delete, copy/paste aur Library ke buttons; timeline par ungli se scroll aur zoom; `cb-phone` class lagata hai | Nahi |
| `canvasTouch.ts` | Canvas par do ungli se zoom; kone se kheenchne par shape barabar rehna | Nahi |
| `timelineHandle.ts` | Timeline ke upar ka handle: kheenchne se height, tap se band ya khula | Nahi |
| `stageView.ts` | Canvas ka zoom aur "abhi gesture chal raha hai" ka nishaan, ungli wale code ke liye | **Haan** |
| `bridge.ts` | Editor ki `/api` requests phone app ko bhejta hai (server ki jagah) | **Haan** |
| `appRouter.ts` | Home dabane par phone app ki projects list; desktop par Next ka router | **Haan** |

**Haan** wali files ko hatane ya move karne se desktop app ka build toot jaata hai.

Phone ka kuch code is folder ke bahar bhi hai:

- `app/m/editor/page.mobile.tsx`: phone app mein khulne wala editor ka page
- `app/layout.mobile.tsx`: us page ka root layout (desktop wala hi)
- `lib/scene/sprites.ts`: drag, zoom aur Play ko phone par smooth rakhta hai
- `next.config.ts`: `CB_TARGET=mobile` par sirf `*.mobile.tsx` pages banate hain

## Editor app tak kaise pahunchta hai

```
frontend/  →  npm run build:editor  →  mobile/assets/editor/editor.zip  →  phone app
```

`frontend/` mein kuch bhi badalne ke baad `mobile/` folder mein yeh chalao:

```
npm run build:editor
```

Phir phone app mein Home par jaakar Metro mein `r` dabao. Bina Metro wale APK mein badlav ke liye naya APK banana padta hai.

## Badlav karte waqt

- Sirf phone wala style `phone.css` mein likho, hamesha `.cb-phone` ke saath, taaki desktop par asar na ho.
- Editor ke kisi button ya class ka naam badlo to `phone.css` aur `PhoneControls.tsx` mein bhi dekho; dono unhi naamon ko use karte hain.
- Phone seedha aur aada, dono tarah se check karo.
