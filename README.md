# People Map

A personal "people map" — remember everyone in your life: names, kids, spouses, jobs, how you met, and what's coming up for them. Log things by hand, or just **tell the assistant** (typing or talking):

> "I just met Sally, she's Jake Freeman's friend from yoga. She has a kid named Jack and a husband named Adam. They're going on a ski trip in March."

…and it creates Sally, Jack and Adam, connects them to each other and to the existing Jake Freeman, tags Sally with *Yoga*, and logs the ski trip as a March event for all three. One tap undoes it.

## Features

- **You're in the map**: you (and your spouse or partner) sit at the center. People link to you, to your partner, or to both ("friends of you & your wife"), so every list and the map can say how you know someone.
- **People list**: grouped by family, by group (Residency, Yoga, Work…) or A–Z. Big families are split into households ("You & Jordan", "Ron & Kim", "Ben & Hana"), and every row says how you know them ("Your dad", "Your nephew · 5 yrs", "Child of Sam & Dan").
- **Rich profiles**: job, location, birthday (with age and countdown), how you met, contact info, custom facts ("Allergy: shellfish"), groups, connections with wedding dates, and a timeline of notes and events.
- **Add family in a few taps**: tap anyone on the map (or "Add" on a profile), pick Mom, Sister, Husband, Stepdad, Cousin, Friend…, then type a name or pick someone already there. It fills in the rest: a new sister becomes your parents' daughter too (untick one for a half-sister), a new son is offered to his other parent, a stepmom is married to your dad, a cousin hangs off the right aunt or uncle.
- **The assistant floats over the page**: ask from the box at the top while you're on the map and the reply shows in a small sheet you can minimize, so you keep looking around. Chats are saved on the device; **Earlier chats** lists them so you can reopen one and carry on.
- **Everything stays put**: the map, the People list (scroll, search, filters) and a half-typed message are where you left them when you switch tabs or reopen the app. The map's Home button folds everyone back up and returns to the start.
- **A–Z index** down the side of the People list, like Contacts: tap or slide to jump.
- **Map**, three views:
  - In every view, you, your partner and your kids sit in the middle box. Your family and your partner's family are their own groups on either side, with your household drawn dotted in its place in each tree. Grandparents, aunts, uncles and cousins split off into "Dad's side" / "Mom's side" groups.
  - **Close** (default): your families (each parent's side folded behind a "+N" on that parent) plus the people linked directly to you or your partner, sorted into cards like "Friends of you & Jordan" or "Harbor Co · Your coworkers". People with more connections show a "+3" badge; tap them and choose "Show their people" to bring in their family.
  - **Families**: every family as its own small tree (couples side by side, kids underneath, siblings in birth order), placed by how they connect to you.
  - **Groups**: everyone organized by group (Residency, Yoga, a company…), with whole families kept together.
  Names carry a short relation underneath ("Dad", "Sister-in-law", "Coworker & friend"), and your own household is highlighted.
- **Family words**: relations are worked out through the tree, so your brother's wife shows as "Your sister-in-law", his son as "Your nephew", your dad's sister's son as "Your cousin" (gendered words when gender is known). The assistant records extended family through the tree, and asks "whose son is Jake?" when it isn't clear.
- **People who've passed away** are shown grayed out with their years ("Your late grandpa · 1938–2019") and left out of birthday and anniversary reminders. Mark it in the form or just tell the assistant.
- **Blended families**: half-siblings ("Your half-brother", worked out from the parents), stepparents and stepsiblings. An ex who had a child with someone in the family sits beside them in the tree with a dashed line, and their child hangs from between the two of them.
- **Upcoming**: birthdays (with the age they're turning), anniversaries, and planned events, grouped by today / this week / this month / later, plus a nudge for close people with no birthday saved.
- **AI assistant** (Anthropic, OpenRouter or DeepInfra): logs people/relationships/notes/groups from natural language, edits or removes notes, and answers questions ("What's Adam's son's name?"). Every AI change is listed and undoable.
- **Voice**: tap the mic anywhere, talk, done. Recordings can run up to 20 minutes, so you can brain-dump everyone you know in one go and the assistant records them in batches. By default it uses **AssemblyAI live streaming** (`assemblyai-stt-3-7-realtime-agent` by default, or the cheaper `assemblyai-stt-3-7-realtime`, picked in Settings → Voice): the words appear in the box as you talk, and the grey part is what it's still working out. Or switch to **Whisper on Groq** (`whisper-large-v3-turbo`) in Settings → Voice, which transcribes when you stop. Both are primed with the names already in your map so they're spelled right.
- **Instant search**: `⌘K` / `Ctrl+K` / `/` finds anyone by name, nickname, job, tag, fact, note, or by a related person's name ("Jack" also finds his mom).
- **Fast and offline-first**: data is held in memory and written optimistically. Local mode uses `localStorage`; Firebase mode uses Firestore's persistent offline cache. Installable as a PWA.
- **Firebase-ready**: Google or email sign-in, per-user Firestore data with security rules, and a Cloud Function that keeps your AI keys server-side.
- Merge duplicates, export/import JSON, dark mode, mobile layout.

## Quick start (local, no Firebase)

```bash
npm install
npm run dev
```

Open http://localhost:5173, then **Settings**:

1. **AI assistant**: pick a provider and paste your API key (Anthropic, OpenRouter or DeepInfra). Default model is Claude Haiku 5.5 (`claude-haiku-5-5`) at "Thorough" (high) effort. It's fast and cheap, and you can switch to Sonnet, Opus or Fable in Settings.
2. **Voice**: paste your AssemblyAI API key (live words as you talk), or pick Groq and paste a Groq key.

In local mode, keys are stored only in your browser and sent straight to the provider, and your data lives in `localStorage`. "Try sample data" on the People page loads a demo network.

## Live on GitHub Pages

Every push to `main` builds and deploys the app to GitHub Pages (`.github/workflows/pages.yml`) at
`https://<your-user>.github.io/people-map/`.

- One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The workflow also tries to enable this itself.
- Without Firebase, the Pages site runs in on-device mode: data stays in your browser, and you enter API keys in Settings.
- To turn on sign-in and sync on Pages, add the `VITE_FIREBASE_*` values as repository **variables** (Settings → Secrets and variables → Actions → Variables). Then add `<your-user>.github.io` to Firebase **Authentication → Settings → Authorized domains**.
- Pages can't route `/api/ai` to a Cloud Function. To use the server AI proxy there, also set the `VITE_AI_PROXY_URL` variable to the function URL (`https://us-central1-<project>.cloudfunctions.net/ai`). Otherwise the proxy option is hidden and keys are entered on the device.

## Setting up Firebase

People Map lives in the shared **`come-back-fitz21`** Firebase project, with Come back, Little Bites, One Line a Day, Recipe Book and Brain Dump. It has its own web app registration ("People Map"), so it has its own config.

- **Firestore has one ruleset per project, shared by every app in it.** `firestore.rules` is kept **identical** in all six repos (come-back, Little Bites, One Line a Day, Recipe App, To Do List and this one), so deploying from any of them is safe. If you edit it here, copy it to the others.
- **Only fitzgeraldryan21@gmail.com can use People Map data** (`users/{uid}/people`, `relationships` and `notes`). To add someone, edit `isPeopleMap` in `firestore.rules`, copy the file to the other repos and redeploy.
- **No Firebase Hosting.** The project's one Hosting site belongs to One Line a Day, so `firebase.json` here has no `hosting` section and People Map stays on GitHub Pages. Never add one back: deploying it would replace One Line a Day.
- **The AI proxy deploys as its own codebase (`people-map`)**, so `npm run deploy` (`firestore:rules,functions:people-map`) never touches anything else in the project.
- Authorized domains (Authentication → Settings) already include `fitzgerald21.github.io`.

### Local setup

`.env.local` (git-ignored) holds the web app config. To recreate it, copy `.env.example` and fill it from `firebase apps:sdkconfig WEB 1:819440729074:web:8315ac7674f921f77f896b`. The values are not secrets.

### Deploying the rules and the AI proxy

```bash
# API keys for whichever providers you use (stored in Secret Manager)
firebase functions:secrets:set ANTHROPIC_API_KEY
firebase functions:secrets:set OPENROUTER_API_KEY
firebase functions:secrets:set DEEPINFRA_API_KEY
firebase functions:secrets:set GROQ_API_KEY
firebase functions:secrets:set ASSEMBLYAI_API_KEY   # live voice (the server only hands out short-lived tokens)

# Only your account may spend the keys (functions/.env is deployed with the function)
echo "ALLOWED_EMAILS=fitzgeraldryan21@gmail.com" > functions/.env

npm run deploy
```

Every secret the function declares must exist before the first deploy. Set any you don't use to a placeholder such as `unused`.

### GitHub Pages

To turn on sign-in and sync on the live site, add the six `VITE_FIREBASE_*` values from `.env.local` as repository **variables** (Settings → Secrets and variables → Actions → Variables). Once the proxy is deployed, also add `VITE_AI_PROXY_URL=https://us-central1-come-back-fitz21.cloudfunctions.net/ai`.

Once Firebase is configured the app asks you to sign in. The first time you sign in on a device that has data saved from on-device mode, the app copies it into your account automatically and tells you when the server has confirmed every item. It never overwrites a newer edit already in the account, and it never removes the copy on the device, which stays as a backup. **Settings → Sync** shows when that happened and can copy it again. You can still choose "This device only".

### API keys: server vs device

With Firebase configured, **Settings → AI assistant** has two modes:

- **Server (Firebase)** (default): requests go to the `ai` Cloud Function, which checks your Firebase ID token, applies the email allowlist and a rate limit, and forwards to an allowlisted provider endpoint with the key from Secret Manager. Keys never reach the browser.
- **My own key**: keys are stored in this browser's `localStorage` and sent directly to the provider.

The app calls the function at its direct URL, set by `VITE_AI_PROXY_URL` (`https://us-central1-come-back-fitz21.cloudfunctions.net/ai`). The function allows cross-origin requests and is still protected by the token check.

### Local emulators

```bash
VITE_USE_FIREBASE_EMULATORS=true  # in .env.local, with any demo-* project id
npm run emulators                 # auth :9099, firestore :8080, functions :5001
npm run dev
```

For the function emulator, put test keys in `functions/.secret.local` (git-ignored), e.g. `ANTHROPIC_API_KEY=sk-ant-...`.

## How the assistant works

- Each message sends the assistant a compact **directory** of everyone (ids, names, relation to you, job, tags, connections, key facts) plus today's date, so it can link "Jake Freeman" to the existing person and turn "in March" into `2027-03`.
- It has three tools (`src/ai/tools.ts`):
  - `save_changes` creates and updates people, adds or removes relationships, logs notes/events, and merges or deletes people, all in one atomic call. New people get temporary `ref`s so one call can create Sally and connect her to Jack.
  - `search_people` and `get_person` are used to answer questions.
- Tool execution is pure: it turns the input into data operations and returns warnings such as a likely duplicate or an unknown person, which the model can fix itself. Every change is applied with its inverse recorded, so **Undo** reverts exactly what the AI did.
- Anthropic calls use the official SDK with streaming, adaptive thinking (effort configurable: Fast / Balanced / Thorough), prompt caching on the static instructions, and server-side refusal fallbacks. OpenRouter and DeepInfra use their OpenAI-compatible streaming APIs with function calling; pick a model that supports tools.

## Project layout

```
src/
  ai/          assistant: prompt, tools, provider adapters, chat loop, Whisper
  data/        store (zustand), local + Firestore backends, auth, sample data
  lib/         domain logic: types, relationships, ops/undo, search, dates
  components/  layout, composer (text + voice), palette, modals, drawer
  pages/       People, Person, Map, Timeline, Assistant, Settings, Sign-in
functions/     Cloud Function AI proxy (keys in Secret Manager)
firestore.rules
firebase.json  rules, the AI proxy function (codebase people-map), emulators
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm test` | Unit tests (tools, relationships, search, undo, dates) |
| `npm run typecheck` | TypeScript |
| `npm run build` | Production build (with PWA service worker) |
| `npm run deploy` | Deploy the shared Firestore rules and the AI proxy function |

## Privacy

Your people data lives in your browser (local mode) or your own Firebase project (sync mode). When you use the assistant, the message and the directory of your people are sent to the AI provider you chose. Voice is streamed to AssemblyAI (or sent to Groq, if you chose it) for transcription and isn't stored by the app. Your AssemblyAI key stays on the device and is only used to get a short-lived token for each recording.
