# CharacterBazaar Studio: mobile app (iOS + Android)

React Native (Expo) app. The plan, and which step is being built now, is in [`../docs/APP_PLAN.md`](../docs/APP_PLAN.md) (Part A).

Version 1 works offline with no login: projects and characters stay on the phone.

## How the editor gets into the app

The editor is the desktop app's editor (`frontend/`), not a copy of its code:

1. `npm run build:editor` builds `frontend/` for the phone (`CB_TARGET=mobile`: only the `*.mobile.tsx` pages, as static files) and packs it into `assets/editor/editor.zip`. The build runs in a copy of `frontend/` under `~/.cache/cb-studio/editor-build`, so `frontend/` itself is never touched by it.
2. On the phone, the app unpacks the zip into `<documents>/www` (`src/editor/editor-files.ts`). A small local web server (`src/editor/editor-server.ts`) serves it at `http://127.0.0.1:47321`.
3. A project opens in a WebView (`src/app/project/[id].tsx`). The editor's `/api` requests come to the app as messages (`frontend/lib/mobile/bridge.ts`), and `src/editor/api-router.ts` answers them from the phone's storage (`src/lib/project-store.ts`).

Run `npm run build:editor` again whenever `frontend/` changes.

## Characters (Library › Upload custom)

On the phone, the editor imports characters as the desktop app does: an Animate HTML5 Canvas export (ZIP), or an `.fla` that the editor reads itself and turns into one (`frontend/lib/fla`).

- The importer is the desktop app's own (`frontend/lib/server/localCharacterLibrary.ts`, `characterRig.ts`, `flaTimeline.ts`). It runs in the app's JavaScript, straight from `frontend/`. `metro.config.js` resolves `@frontend/...` and gives those files the phone's versions of Node's `fs`, `path`, `crypto` and `zlib`, the desktop app's store and unzip (`src/frontend-node/`).
- `src/editor/character-library.ts` does on the phone what `frontend/app/api/assets/character-library/route.ts` does on the desktop.
- Packages are listed in `<documents>/library/store.json`. Their files are in `<documents>/www/media/character_libraries/<id>`, served at `/media/...` like the desktop app.
- The phone has no Adobe Animate. An `.fla` the editor cannot read, or a ZIP holding only an `.fla`, gets a message saying to use the desktop app or an HTML5 export.
- EAS uploads only `mobile/`, so before a preview or production build run `npm run copy:frontend`. It copies the few `frontend/` files the app uses into `frontend-copy/` (not kept in git), and `metro.config.js` uses them when `../frontend` is missing. On the Mac, `npx expo start` always uses the real `frontend/`.

## First time: development build (EAS)

The local web server is native code, so the app no longer runs in Expo Go. It needs its own development build, made by EAS in Expo's cloud. No Android Studio is needed.

```bash
cd mobile
npm install
npm run build:editor                 # the editor zip; needed before every build
npx eas-cli@latest login             # your Expo account (you type the password)
npm run eas:android:dev              # build the development APK in the cloud (10–20 min)
```

- The first build asks to create the EAS project (it writes `extra.eas.projectId` into `app.json`) and to make an Android keystore. Answer yes to both.
- Only the `mobile/` folder is uploaded (`EAS_NO_VCS=1`, `EAS_PROJECT_ROOT`, `.easignore`). The rest of the repository, including `.env`, is never sent. To see exactly what would be uploaded: `npm run eas:inspect` (output in `eas-archive/`).
- When the build is done, open its link or QR code on the phone and install the APK. Android may ask to allow installs from the browser.

A new development build is needed only when native packages or `app.json` change. JavaScript changes come through the dev server.

## Every day

```bash
cd mobile
npx expo start
```

Open the installed **CharacterBazaar Studio** (development build) on the phone and scan the QR code, or pick the server it finds. The Mac and the phone must be on the same WiFi. If they cannot connect, use `npx expo start --tunnel`.

## Checks

```bash
npx tsc --noEmit
npx expo lint
npx expo-doctor
```

## Folders

- `src/app/`: screens (Expo Router). Each file is a screen. `_layout.tsx` is the stack, `(tabs)/` holds the three tabs, `new-project.tsx` is the New project screen, and `project/[id].tsx` is the editor.
- `src/editor/`: the editor on the phone. `editor-files.ts` unpacks it, `editor-server.ts` is the local web server, and `api-router.ts` answers the editor's requests.
- `src/editor/character-library.ts`: character import and the character list (see Characters above).
- `src/frontend-node/`: the phone's versions of Node modules and the desktop store, for the files used from `frontend/`.
- `src/lib/project-store.ts`: projects saved on the phone. Each one is `<documents>/projects/<id>/project.json` in the desktop app's Project shape, plus a SQLite index (`studio.db`) for the list.
- `src/lib/media.ts`: pictures, sounds and thumbnails, in `<documents>/www/media`, at `/media/...` like the desktop app.
- `src/components/`: shared pieces of UI.
- `src/constants/theme.ts`: the studio's colours.
- `scripts/build-editor.mjs`: `npm run build:editor`.
- `assets/images/`: app icon and splash. Made from `frontend/public/opening-screen/cb-studio-logo.svg`.
- `assets/editor/`: the editor zip (made by `npm run build:editor`, not kept in git).
