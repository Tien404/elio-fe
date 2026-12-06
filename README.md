# ELIO Frontend — Execution Instructions

React · TypeScript · Vite · Tailwind CSS.

Live deployment: https://eliolms.me

## Prerequisites

- **Node.js 22.18+** (or 24+) and **npm 10+**
- **ELIO Backend** running locally at `http://127.0.0.1:8000` (see `elio-backend/README.md`)

## 1. Install & Configure

Run from the `elio-frontend` folder (containing `package.json`):

```sh
npm ci
cp .env.example .env
```

_Windows PowerShell:_ replace `cp` with `Copy-Item .env.example .env`.

`.env` sets `API_PROXY_TARGET=http://127.0.0.1:8000`, so Vite proxies all `/api` requests to the local FastAPI backend on the same origin.

## 2. Run Locally

```sh
npm run dev
```

Open **http://localhost:5173** in your browser.

## 3. Demo Accounts (Local Seed)

After running `python -m scripts.seed` in the backend, sign in with password **`12345678`**:

| Role       | Email               |
| ---------- | ------------------- |
| Admin      | `admin@gmail.com`   |
| Instructor | `teacher@gmail.com` |
| Student    | `student@gmail.com` |

## 4. Checks, Tests & Production Build

```sh
npm run check   # TypeScript + ESLint + Prettier
npm test        # Unit tests (9 tests)
npm run build   # Production bundle -> dist/
```
