# Installed skill sources

Installed for OpenCode V2 from project-local `.opencode/skills`. Verified 2026-11-29.

| Skill ID | Local path | Upstream | Pinned commit | License | Local changes |
| --- | --- | --- | --- | --- | --- |
| `frontend-design` | `.opencode/skills/frontend-design` | `anthropics/skills` | `e4bb5d960d87126ff3b3a8af1a104b7db67560ba` | Apache-2.0 (`LICENSE.txt` copied) | none |
| `web-design-guidelines` | `.opencode/skills/web-design-guidelines` | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | MIT (upstream README) | added `UPSTREAM-README.md` and `LICENSE.md` |
| `writing-guidelines` | `.opencode/skills/writing-guidelines` | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | MIT (upstream README) | added `UPSTREAM-README.md` and `LICENSE.md` |
| `react-best-practices` | `.opencode/skills/react-best-practices` | `vercel-labs/agent-skills` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` | MIT (upstream README) | added `UPSTREAM-README.md` and `LICENSE.md` |
| `design-taste-frontend` | `.opencode/skills/design-taste-frontend` | `Leonxlnx/taste-skill` | `952435f63acece7d2fcb4b4d3c1786c1c43603e0` | MIT (`LICENSE` copied) | folder renamed from `taste-skill`; added `metadata.opencode/autoinvoke: false` and an OpenCode adaptation note; full text/script/asset kit copied |
| `thread-brand-voice` | `.opencode/skills/thread-brand-voice` | local | n/a | project-authored | Thread claim rules, Aurora/reveal waivers, manual gate command |

## Pinned guideline snapshot

`web-design-guidelines/references/command.md` is pinned upstream:

- Source: <https://github.com/vercel-labs/web-interface-guidelines/blob/434b7f91364665f2f733b310ec54809bf8f37937/command.md>
- SHA-256: `d246b026f4f29b5823a9cc857f9edf3d2507002e055e32040cadeaf3b38e0234`

## Runtime notes

- Node 22 wrapper verified: `npx -y node@22 --version` -> `v22.23.4`. Use it for all Taste Skill scripts.
- Chrome and Edge are installed locally. If a script needs an explicit browser, set `CHROME_PATH` to `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- No install scripts or bundled hooks were executed. The Taste Skill Claude `Stop:` hook is ignored by OpenCode; use the manual gate command in the skill or overlay.
- `private-marketing/` remains Git-ignored. No marketing assets were copied into the repository.

## Update procedure

1. Clone the upstream repo into a temporary directory and record `git rev-parse HEAD`.
2. Copy only the chosen skill folders into `.opencode/skills/`, preserving `LICENSE`/`LICENSE.txt` and attribution files.
3. Reapply the local changes listed above and update this table.
4. Run `/reload` in OpenCode, then load each skill by ID to verify it resolves.
