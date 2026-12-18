# Add one component
Branch: feat/ui-[name]
Add [component name] from [source URL] into components/[folder]/[file].tsx.
- Put a comment at the top: Source: [URL], Licence: [licence].
- Replace every hardcoded colour with our CSS variables from app/globals.css. If a colour has no variable, stop and ask.
- Make its animation respect prefers-reduced-motion.
- If it needs a package we do not have, stop and ask. Do not install.
- Do not use it on any page yet.
- Add a line to RESOURCES.md: [name] | components | [URL] | [licence] | [date]
Show the diff, then stop.
