# Course extractor

Node.js + TypeScript automation for course sites. Each site has a **strategy** (login first; video extraction can follow).

## Prerequisites

- Node.js 18+
- Esmafe credentials in `.env` (copy from `.env.example`)

## Setup

```bash
npm install
```

`postinstall` runs `playwright install chromium` so the bundled Chromium is available.

## Run (Esmafe)

1. Copy `.env.example` to `.env` and set `ESMAFE_USERNAME` and `ESMAFE_PASSWORD`.
2. Start the dev script (defaults to **headed** browser so you can see the login):

```bash
npm run dev
```

Same as `npm start`.

After login, the Esmafe strategy loads the dashboard (both **Cursos Ativos** and **Concluídos**), prints a **numbered list** of all courses, and prompts in the terminal:

- Enter a **course number** to open that course and print **lessons grouped by module** (Sensei / legacy course-progress markup, with fallbacks for `/aula/` links).
- **Enter** (empty line) after viewing lessons returns to the course list so you can pick another course.
- **`r`** refreshes the dashboard course list.
- **`q`** quits.

Requires an interactive terminal (TTY) for prompts. Use `HEADLESS=true` if you only need automation without watching the browser; prompts still work in the terminal.

### Options

- **Strategy**: `npm run dev -- esmafe` or `npm run dev -- --strategy esmafe`
- **Headless** (e.g. CI): `HEADLESS=true npm run dev`
- **Help**: `npm run dev -- --help`

## Environment variables

| Variable | Description |
|----------|-------------|
| `ESMAFE_USERNAME` | WooCommerce email or username |
| `ESMAFE_PASSWORD` | Account password |
| `HEADLESS` | `true` / `false` — default `false` (headed) |

Use automation only for accounts you own and in line with the site’s terms of use.

## Tests

```bash
npm test
```

- **`tests/browser-scripts.unit.test.ts`** — ensures Playwright `page.evaluate` scripts stay plain JS (no `__name` injection).
- **`tests/esmafe.e2e.test.ts`** — logs in, lists dashboard courses, opens a course outline (skipped if `ESMAFE_USERNAME` / `ESMAFE_PASSWORD` are unset). Optional: set `ESMAFE_TEST_COURSE_URL` to a specific `/curso/...` page. Use `HEADLESS=false` to watch the browser during E2E.

## Download lesson videos & PDFs

After you pick a course, the tool stays on **that course’s lesson list** until you enter **`b`** (back to all courses) or **`q`** (quit). Each time it shows the outline you can paste a **lesson URL** to download; then it **redisplays the same course’s lessons** so you can grab another lesson without returning to the dashboard.

Files go under **`downloads/`** at the project root:

- **Lesson folder** `downloads/<lesson title>/` — videos and PDFs from the main lesson content.
- **`downloads/Material Complementar/`** — PDFs that appear under a **“Material Complementar”** heading on the page (Elementor/section detection).

**Duplicate PDFs:** The same filename is only stored once across the whole session and existing files under `downloads/` are scanned on first download, so the same PDF linked from multiple lessons is skipped after the first successful save.

Discovery combines:

- `<video>` / `<source>` URLs in all frames
- Network responses that look like MP4/WebM/PDF during load and scroll
- PDF links and embeds (split by Material Complementar section when possible)

**Limits:** blob URLs, some embedded players (YouTube/Vimeo-only embeds), and **HLS (`.m3u8`)** streams are not saved as a single file (those are listed under “Skipped / not downloaded”). Direct MP4/WebM links and PDFs should download using your logged-in session.
