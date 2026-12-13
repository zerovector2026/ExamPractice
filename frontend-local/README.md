# Local-first Exam Practice

This is a separate Vite frontend. The original Docker/FastAPI application remains in the repository unchanged. This version has no server account and stores banks, questions, answers, practice attempts, OCR text, and settings in the current browser profile's IndexedDB.

## Run locally

For a Docker Desktop deployment from the repository root, run:

```sh
docker compose -f compose.local.yaml up --build -d
```

Then open `http://<host-LAN-IP>:8081` on the host or another device on the same network. Data is stored separately in each browser/device; this local edition does not synchronize browsers. To stop it, run `docker compose -f compose.local.yaml down`.

You can also install Node.js 22 or newer and run from this directory:

```sh
npm install
npm run dev
```

Open the URL printed by Vite. For access from another LAN device, the dev server binds to `0.0.0.0`; use the host computer's LAN address and port. For a stable deployment, serve `dist/` from any static web server. GitHub Pages publishes this branch using the workflow in `.github/workflows/pages.yml`.

## OCR and AI

OCR runs in the browser through Tesseract.js (`eng+jpn`) with one worker and one image processed at a time. Images are not uploaded for OCR and are not included in backups; editable recognized text can be saved/exported. Each image is limited to 20 MB. Select OCR text and send it to the configured chat-completions compatible AI endpoint in chunks. The provider must allow browser CORS requests.

The API key is encrypted with AES-GCM using a password-derived key (PBKDF2) before it is stored in IndexedDB. The password is not stored. The key can only be used after unlocking it and is then held in page memory until reload or lock. The implementation uses browser cryptographic randomness and also works from a LAN IP over HTTP. The browser profile is not a secure vault: browser extensions and same-origin malicious scripts may access local data.

## Data and sharing

Export/restore uses versioned JSON and includes banks, questions, attempts, OCR text and practice progress. It excludes the encrypted API key. Restore merges records by ID. Sharing exports one bank as JSON through the device share sheet where supported, with file download as fallback; this is suitable for local nearby transfer but does not implement live peer discovery or synchronization. The Online mode card is intentionally reserved for a future server branch.

To move a bank from the original server edition (`master`), open that bank and choose **Export bank**. In this local edition choose **Restore backup** and select the downloaded JSON. The importer recognizes the server export format and maps its single/multiple/fill/short question kinds, bilingual/trilingual explanations, answers, and review statistics into IndexedDB. Re-importing the same server export updates the matching imported bank and questions instead of creating duplicates.

## Question banks and answer checks

Banks can be created, opened, and deleted from the bank list or bank detail page. Deleting a bank also removes its questions, practice attempts, imports, and sessions from this browser's IndexedDB. During practice, answer comparison ignores letter case and leading or trailing whitespace, so option labels such as `A` and `a` are treated as equivalent.

## GitHub Pages

The live site is [https://zerovector2026.github.io/ExamPractice/](https://zerovector2026.github.io/ExamPractice/). The Actions workflow builds and deploys this branch. In repository settings, set Pages source to **GitHub Actions**. No API secrets are needed in GitHub.
