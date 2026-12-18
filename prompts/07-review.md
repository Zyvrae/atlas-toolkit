# Review a branch before merge
Review branch [name] against main. Do not change anything.
Check:
- every rule in AGENTS.md (raw hex colours, unapproved packages, files outside the task, theme toggles, reduced motion)
- secrets or keys in code or commit history
- the build: run it and report errors
- outside code with no line in RESOURCES.md
Reply with a list: problem, file and line, suggested fix. If nothing is wrong, reply: clean.
