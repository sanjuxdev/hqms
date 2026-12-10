# Prompts for ChatGPT / Codex / Claude

Works with any coding assistant. Put `AGENTS.md` in the repo root first (Codex-style agents read it automatically; in a chat window, paste it as the first message).

## Master prompt (paste once per session)

```
You are a senior Python engineer helping me build a Hospital Queue Management System.
Stack: FastAPI, SQLAlchemy 2.x, SQLite, pandas, pytest, vanilla JS.
Follow AGENTS.md strictly. I will give you one phase at a time. Rules:
1. Implement ONLY the phase I name.
2. Write the tests listed in the phase file together with the code.
3. Give complete files, not fragments, and state the file path above each.
4. End with the exact commands I should run and the output I should expect.
5. If a requirement is ambiguous, state your assumption instead of guessing silently.
```

## Per-phase prompt template

```
Phase N. Here are docs/DATA_MODEL.md, docs/API_SPEC.md and phases/PHASE_N_*.md:
[paste the files]

Current repo tree:
[paste output of: find . -path ./.venv -prune -o -type f -name "*.py" -print]

Implement Phase N completely, including every test in the table.
Do not modify earlier phases unless a test proves a bug; if so, explain the bug first.
```

## When a test fails

```
This test fails. Do not change the test unless it contradicts docs/REQUIREMENTS.md.
Explain the root cause first, then give the smallest fix.
[paste pytest output]
```

## Review prompt (run before each gate)

```
Review this phase against its GATE checklist and AGENTS.md rules.
List: (1) gate items that are not satisfied, (2) layering violations,
(3) missing tests per requirement, (4) any code that uses datetime.now() outside utcnow().
[paste code and the gate checklist]
```

## Portfolio prompts

```
Using the project facts below, draft portfolio item [N: name] following
portfolio/PORTFOLIO_GUIDE.md. Use my real numbers; do not invent data.
Mark anything you are unsure about as [VERIFY].
[paste facts, test report, board screenshot notes]
```

## Good practice with AI assistants
- Run the code yourself; never paste "it works" without evidence.
- Keep a short note of what the AI generated versus what you changed. Your reflection and any academic-integrity statement should describe this honestly.
- Read every generated test; a test that cannot fail is worthless.
