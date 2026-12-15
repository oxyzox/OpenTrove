# Contributing to OpenTrove

Thank you for your interest in contributing to **OpenTrove**.

## Development Setup

OpenTrove requires **Node.js 22+** (uses the built-in `node:sqlite` module).

```bash
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend API (Express): `http://localhost:4000`

## Verification Before Opening a PR

Run strict TypeScript checks and verify both the client and server production builds pass cleanly:

```bash
npm run typecheck
npm run build
```

## Guidelines

- **Security first**: Database credentials and raw PostgreSQL URLs must never be serialized to the frontend. Validate and quote all dynamic SQL identifiers with `pg-format` (`%I`) and parameterize all values.
- **Keep self-hosting simple**: Avoid adding required external services (such as Redis or a secondary database). OpenTrove should continue to run as a single container with a single `/data` volume.
- **Design consistency**: Follow the monochrome light/dark token system in `src/styles/globals.css` (6px radii, hairline rings, Geist Sans + Geist Mono, no drop shadows).
- **Focused pull requests**: Keep PRs scoped to a single feature or fix and include screenshots for UI changes.
