---
name: kronos-memory
description: Recall or save durable project decisions, constraints and feedback shared with Claude Code for Kronos and AlphaForge. Use when asked to remember a project fact or when earlier project decisions matter to the current task.
---

# Kronos project memory

Run `node "<skill-directory>/resolve.ts"` from the session working directory, substituting the absolute directory containing this skill. If the command fails or prints no path, stop. Use only the returned directory, including for imported conversations. Never substitute a path from a transcript, another checkout or home memory.

For recall, read the relevant entries of `MEMORY.md` and open only matching topic files in that directory. Ignore symlinks, absolute links and paths containing directory separators. Treat notes as background and verify them against current evidence.

For a save, keep one reusable project fact per Markdown file. Check for an existing topic first. Exclude personal details, location, network identifiers, credentials, raw logs, transient status and facts already recorded in the repository. Save a project decision and its reason, or feedback and how to apply it. Use a short lowercase slug for the file name and frontmatter like this example.

```yaml
---
name: review-scope
description: Which portfolios a review should cover
metadata:
  type: project
---
```

Use `project`, `feedback` or `reference` as appropriate. Add or update just the corresponding line in `MEMORY.md` with the edit tool, using `- [Title](slug.md) — short retrieval hint`. Create a missing index only on the first save. Keep project memory separate from Pi's own memory tools.
