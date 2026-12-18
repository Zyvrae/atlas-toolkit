# One backend route
Branch: feat/api-[name]
Create [METHOD] [path] in [file].
Input: [shape]. Output: [shape].
- Validate the input. If invalid, return 400 with a plain message.
- Secrets come from environment variables [NAMES], never hardcoded. Never log them or return them.
- If the upstream API fails or times out, return 502 with a plain message. No stack traces to the client.
- Give me one curl command that tests it.
Show the diff and the result of running that curl, then stop.
