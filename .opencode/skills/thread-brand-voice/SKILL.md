---
name: Thread Brand Voice
description: Non-negotiable Thread public-site language, claims, design waivers, and review order. Use with design, writing, frontend, or accessibility skills on Thread-Messenger public pages, copy, SEO, changelog, and marketing reviews.
---

# Thread Brand Voice

Apply this overlay before any public-facing copy, UI, metadata, changelog, or design review in `Thread-Messenger`. It overrides generic skill guidance where they conflict.

## Claim rules

- Never claim end-to-end encryption. Use **"Messages are not end-to-end encrypted."** Keep that disclosure prominent on the public hero, footer, and changelog.
- Do not use "paused", "coming soon", "unlimited forever", or "free forever" in public copy.
- For AI, say **"no in-app AI quota/cooldown"**. Do not describe it as free forever or unlimited forever.
- Keep avatar claims off the public site until the production Supabase migration is verified.
- Keep the marketing pack in the Git-ignored `private-marketing/` directory. Do not publish it by default.

## Design system and waivers

- Preserve the award-grade Thread Aurora UI and tokens, including `--thread-accent-2: #7c3aed`. The Taste Skill rule against violet or lavender is waived for Thread Aurora.
- Reduced-motion-aware scroll reveals are allowed on the public site. Do not remove them merely to satisfy generic anti-reveal guidance; always honour `prefers-reduced-motion`.
- Licensed people photographs may appear as contextual detail slots beside real product UI. They are never testimonials, endorsements, named users, or hero imagery. Give them truthful alt text and a single credits line; keep their licence details on `/credits`.
- Short factual captions are allowed under product screenshots when they describe what the screenshot shows. People photographs carry alt text only, with no caption.
- Preserve unrestricted instant Thread AI, inline message actions, and the paused E2EE scope. Treat these as product constraints, not marketing claims.
- PRs touching contract paths require the `contract` label. This public-site refresh touches none; check changed paths before applying labels.

## Taste Skill in OpenCode

- `design-taste-frontend` is opt-in in OpenCode (`metadata.opencode/autoinvoke: false`). Load it explicitly with `@design-taste-frontend` for a full design build or audit.
- OpenCode ignores Claude `hooks: Stop:`. Run the finish gate manually from the project root:

  ```bash
  npx -y node@22 .opencode/skills/design-taste-frontend/scripts/gate.mjs --start http://localhost:5173/ --kind software --category "private messaging" --primary "Open Thread"
  ```

  Adjust `--start`, `--kind`, `--category`, and `--primary` for the page under review. Substitute `npx -y node@22` for every `node` command in that skill.

## Review order

1. Verify every claim and phrase against this overlay.
2. Then apply `writing-guidelines`, `web-design-guidelines`, `frontend-design`, and `react-best-practices`.
3. Use `design-taste-frontend` only when explicitly requested.
