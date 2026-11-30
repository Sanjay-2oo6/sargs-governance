# SARGS Demo Guide

## Demo Users

| Email | Role | Password |
|---|---|---|
| superadmin@spec.edu.in | Super Admin | see `.env.local` → `DEMO_PASSWORD_SUPER_ADMIN` |
| principal@spec.edu.in | Principal | see `.env.local` → `DEMO_PASSWORD_PRINCIPAL` |
| dean@spec.edu.in | Dean | see `.env.local` → `DEMO_PASSWORD_DEAN` |
| hod@spec.edu.in | HOD (CSE) | see `.env.local` → `DEMO_PASSWORD_HOD` |
| faculty@spec.edu.in | Faculty (CSE) | see `.env.local` → `DEMO_PASSWORD_FACULTY` |
| student@spec.edu.in | Student (CSE) | see `.env.local` → `DEMO_PASSWORD_STUDENT` |

> Passwords are stored in `.env.local` and are never committed to git.

---

## How to Run the Demo

```bash
# Install dependencies
bun install

# Start the dev server
bun run dev
```

The app starts on **http://localhost:8080** (Vite).

Log in with any of the demo credentials above. Each role has different access:
- **Super Admin / Principal** — full user management, system settings
- **Dean / HOD** — department oversight, leave approvals
- **Faculty** — course files, leave requests, tickets, exit requests
- **Student** — read-only access to their own records

---

## Seeding

To re-seed or reset demo data, run:

```bash
bun run scripts/seed-demo.ts
```

The script is fully idempotent — safe to run multiple times. It will:
- Ensure the SPEC institution and all 10 departments exist
- Reset passwords for all 6 demo users
- Upsert demo courses and teaching assignments for the faculty account
- Upload a sample PDF to Supabase Storage and create a document record
- Create a leave request, support ticket, and exit request for the faculty user (if none exist)
- Upsert `academic_year` and `institution_name` system settings

The script reads passwords from `.env.local` (never hardcoded).

---

## Environment Files

| File | Purpose | Committed? |
|---|---|---|
| `.env` | Supabase URL and API keys | No (`*.local` + project convention) |
| `.env.local` | Demo account passwords | No (`*.local` in `.gitignore`) |

Both files must be present locally before running the seed script or the dev server.
