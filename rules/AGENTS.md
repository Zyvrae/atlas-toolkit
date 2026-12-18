# Project rules (hackathon repo)

## Stack, do not change
- Next.js App Router + TypeScript
- Tailwind CSS v4
- shadcn/ui (Base UI)
- Motion for animation

## Hard rules
- Do not install packages without asking first. Name the package and why.
- Do not add GSAP. Motion only.
- All colours are CSS variables in app/globals.css. Never write a raw hex code in a component.
- One theme only. No light/dark toggle, no theme switching code.
- Do not invent colours. Ask before choosing any.
- Desktop first. Base styles for desktop, then smaller breakpoints for mobile.
- Every animation must respect prefers-reduced-motion.
- Only use components that are explicitly named in the request.
- One feature per request. Do not build ahead.
- Do not refactor, reformat, or touch files that were not part of the request.
- Never put API keys or secrets in code or commits. Keys live in .env.local, which is gitignored.

## Git
- Work on a feature branch named feat/area-thing. Never commit to main.
- Commit small and often with clear messages.
- Never merge, and never deploy. A human reviews the diff and merges.

## Ownership
- Frontend (app/, components/) belongs to Trishanth.
- Backend and agents (api/ or server/) belong to Harshita.
- Shared files (app/globals.css, package.json, these rules) change only in their own small PR.

## Logging
- When you add anything taken from outside (a component, snippet, dataset, API), say its source so it can go in RESOURCES.md and the AI and Development Log.

## When you finish a task
- Show the diff, list files changed, say how you tested it, then stop.
