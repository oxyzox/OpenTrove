<div align="center">

<img src="public/favicon.svg" alt="OpenTrove" width="60" height="60" />

# OpenTrove

**A self-hosted, open-source PostgreSQL management studio.**
Lightweight, monochrome, and independent — deployable anywhere with a single Docker container.

[![License: MIT](https://img.shields.io/badge/License-MIT-171717?style=flat-square)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-171717?style=flat-square)](https://nodejs.org)
[![PostgreSQL 14-18](https://img.shields.io/badge/PostgreSQL-14%E2%80%9318-171717?style=flat-square)](https://www.postgresql.org)
[![Docker Ready](https://img.shields.io/badge/Docker-Single%20Container-171717?style=flat-square)](docker-compose.yml)
[![Support Maintainer](https://img.shields.io/badge/Support-Donate-297a3a?style=flat-square)](https://kamaucha.me/fwkalyan)

[Overview](#overview) · [Features](#features) · [Screenshots](#screenshots) · [Quick Start](#quick-start) · [Docker Deployment](#docker-deployment) · [Security](#security) · [Support](#support-the-project)

</div>

---

<p align="center">
  <img src="images/overview-light.png" alt="OpenTrove Overview Dashboard" width="100%" />
</p>

## Overview

**OpenTrove** is a self-hosted web studio for PostgreSQL designed for developers, DBAs, and small teams who want a fast, calm, modern workspace without tying their infrastructure to a managed platform.

Run it on any VPS, homelab, or Docker host with **one container and one mounted volume**. Connect any number of PostgreSQL instances via standard `postgresql://` URLs — credentials stay encrypted on the backend and never touch the browser.

```text
Browser (React 19 + Vite + Tailwind v4)
   │  HTTP-only SameSite=Lax Session Cookie
   ▼
OpenTrove Server (Node.js 22 + Express 5)
   ├── Serves built static UI in production
   ├── Local Metadata: SQLite at /data/opentrove.db
   │     • Single admin account (scrypt) & active sessions
   │     • Saved connections (AES-256-GCM encrypted URLs)
   │     • Hourly storage snapshots, query history & saved snippets
   └── Pooled PostgreSQL Engine (pg, IPv4-first DNS, READ ONLY tx guard)
         ▼
Target PostgreSQL Instances (Local, Docker, VPS, Neon, RDS, Supabase Pooler)
```

---

## Features

| Module | Highlights |
| :--- | :--- |
| **Database Overview** | Real-time database size, pool utilization, buffer cache hit ratio, uptime, hourly SQLite-backed storage growth charts, `pg_stat_database` transaction/write counters, schema breakdown, and installed `pg_extension` inventory. |
| **Visual ER Diagram** | Interactive dot-grid canvas with draggable table cards, **Crow's Foot (`1 — *`)** foreign-key curves, layered/grid auto-layout, keys-only mode, pan & scroll zoom, fit-to-screen, mini-map, table inspector drawer, **Copy DDL / DBML**, and **SVG / 2× PNG** export. |
| **Health Advisor** | Live 0–100 database health score inspecting missing primary keys, unused indexes wasting disk space, dead-tuple bloat (`VACUUM ANALYZE`), heavy sequential scans, cache hit degradation, and stuck `idle in transaction` sessions — each with 1-click SQL remediation. |
| **Tables & Records** | Searchable schema explorer, fast `LIMIT + 1` pagination (no blocking `COUNT(*)`), column sorting, row inspector/insert/edit modals, visual **Create Table** builder, `Data` & `Structure` (columns, indexes, foreign keys) tabs, and server-verified type-to-confirm `DELETE`, `TRUNCATE`, and `DROP`. |
| **SQL Editor** | Monospace workbench with `⌘/Ctrl+Enter` execution, `EXPLAIN` query plans, **`Table` / `Chart` / `JSON`** result views (instant Bar & Area charts from live SQL output), saved query snippets, execution history, and **Markdown / CSV / JSON** exports. |
| **Live Activity & Connections** | `pg_stat_activity` session monitor with safe query cancellation (`pg_cancel_backend`), multi-database switcher, URL or manual-fields input, live connection testing, SSL modes (`disable`, `require`, `verify-full`), and a keyboard-driven `⌘K` command palette. |
| **Settings & Custom Domains** | Admin profile & password management, remote session revocation, custom domain setup with live DNS verification (`A`, `AAAA`, `CNAME`), and ready-to-copy **Caddy**, **Nginx**, and **Cloudflare Tunnel** reverse-proxy configs. |
| **Light & Dark Monochrome** | Precision light theme by default paired with a flipped monochrome dark mode toggle. |

---

## Screenshots

### Interactive ER Diagram
Auto-arranged parent-to-child layered layout with Crow's Foot foreign-key notation, live relation pills, mini-map, table inspector, and DDL / DBML / SVG / PNG export.

![OpenTrove Interactive Schema ER Diagram](images/er-diagram.png)

### Flipped Monochrome Dark Mode
Switch cleanly between light and dark monochrome palettes from the top bar or `⌘K` command palette.

![OpenTrove Overview Dashboard in Dark Mode](images/overview-dark.png)

### SQL Editor with Instant Charting
Inspect results as a table, JSON, or an instant Bar / Area chart — with `EXPLAIN` support, saved snippets, query history, and table quick-insert.

![OpenTrove SQL Editor](images/sql-editor.png)

### Tables & Records Explorer
Browse schemas, filter records, inspect table structure and indexes, create tables, and edit primary-keyed rows safely.

![OpenTrove Tables Browser](images/tables-browser.png)

### PostgreSQL Health Advisor
Automated catalog diagnostics with actionable SQL fixes directly from PostgreSQL system views.

![OpenTrove Health Advisor](images/health-advisor.png)

### Settings, Security & Custom Domains
Rotate admin passwords, sign out other devices, verify custom domain DNS records, and copy reverse-proxy configs.

![OpenTrove Settings and Custom Domain](images/settings-domain.png)

---

## Quick Start

### Prerequisites

- **Node.js 22+** (uses Node's native `node:sqlite` module — no native C++ build step required)

### Local Development

```bash
git clone https://github.com/fwkalyan/opentrove.git
cd opentrove
npm install
npm run dev
```

Open **`http://localhost:5173`** (the Vite dev server proxies `/api` to Express on port `4000`).

On first launch, create your administrator account on the setup screen. Once configured, the setup route locks permanently.

### Production Build (without Docker)

```bash
npm run build
npm start
```

Express serves both `/api` and the compiled client bundle on port `4000`.

---

## Docker Deployment

OpenTrove runs as a single non-root container with one persistent `/data` volume holding your SQLite database and auto-generated encryption key.

```bash
cp .env.example .env
docker compose up -d --build
```

Access OpenTrove at `http://<your-server-ip>:4000`.

### Connecting a Custom Domain (HTTPS)

OpenTrove is reverse-proxy ready (`trust proxy` enabled) and includes live DNS verification plus copyable configs inside `/settings`.

Example **Caddyfile** (automatic Let's Encrypt TLS):

```caddyfile
db.yourdomain.com {
  reverse_proxy 127.0.0.1:4000
}
```

After HTTPS is live, enable **Secure cookies** in `/settings` (or set `OPENTROVE_SECURE_COOKIES=true` in `.env`).

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4000` | Port exposed by the Express server. |
| `OPENTROVE_DATA_DIR` | `./data` (`/data` in Docker) | Persistent directory for `opentrove.db` and `.master-key`. |
| `OPENTROVE_MASTER_KEY` | *(auto-generated)* | Optional 64-char hex (32-byte) key for `AES-256-GCM` encryption. If omitted, generated once at `<dataDir>/.master-key` (`0600`). |
| `OPENTROVE_SECURE_COOKIES` | `false` | Set `true` when serving strictly over HTTPS. |

> **Backup tip:** Back up both `opentrove.db` and `.master-key` (or keep `OPENTROVE_MASTER_KEY` in your secrets manager) — encrypted connection URLs cannot be decrypted without the master key.

---

## Security

- **Zero browser credential exposure** — Connection URLs are encrypted at rest with `AES-256-GCM` and decrypted strictly inside the server's `pg.Pool` manager.
- **Database-enforced read-only mode** — Read-only connections execute queries inside `BEGIN TRANSACTION READ ONLY` with a configurable `statement_timeout`.
- **Server-verified destructive confirmations** — `DELETE`, `TRUNCATE`, `DROP`, and destructive SQL statements require typing the exact target table or database name.
- **Safe dynamic SQL** — Row values use parameterized queries (`$1, $2, ...`); schema, table, and column identifiers are validated against `information_schema` and quoted with `pg-format`.
- **Hardened authentication** — Single-admin first-run setup, random-salted `scrypt` password hashing, and SHA-256 hashed HTTP-only session cookies.
- **IPv4-first DNS resolution** — Prevents IPv6 `ENETUNREACH` failures on IPv4-only hosts when connecting to dual-stack cloud databases.

---

## Contributing

Contributions, bug reports, and feature ideas are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## Support the Project

OpenTrove is free, independent, and MIT-licensed. If it saves you time or helps you manage your PostgreSQL infrastructure, consider supporting the maintainer:

<p>
  <a href="https://kamaucha.me/fwkalyan">
    <img src="https://img.shields.io/badge/Donate%20to%20Support%20OpenTrove-kamaucha.me%2Ffwkalyan-171717?style=for-the-badge" alt="Support OpenTrove on kamaucha.me/fwkalyan" />
  </a>
</p>

You can donate directly at **[https://kamaucha.me/fwkalyan](https://kamaucha.me/fwkalyan)** to help fund ongoing development and maintenance.

---

## License

Released under the [MIT License](LICENSE).
