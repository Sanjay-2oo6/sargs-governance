# SARGS — Staff Activity & Resource Governance System

A college governance platform built with TanStack Start, React 19, Supabase, and Cloudflare Workers.

## Stack
- **Frontend**: React 19 + TanStack Router/Start
- **Backend**: Supabase (Auth, Postgres, Storage)
- **Deployment**: Cloudflare Workers
- **Runtime**: Bun
- **Testing**: Vitest

## Setup

```bash
bun install
```

Copy `.env.example` to `.env` and fill in your Supabase credentials:
```bash
cp .env.example .env
```

For demo passwords, copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

## Development

```bash
bun run dev
```

## Testing

```bash
bun run test
```

## Build

```bash
bun run build
```

## Demo

See [DEMO.md](./DEMO.md) for demo setup instructions and login credentials.

## Database

Migrations are in `supabase/migrations/`. Apply with the Supabase CLI.
