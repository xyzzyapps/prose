# Security Policy

## Supported versions

The latest 3.x release receives fixes. Older versions are best effort.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on
https://github.com/xyzzyapps/prose (Security tab, "Report a vulnerability").
Do not open a public issue for a security problem.

Include the version, a minimal reproducer, and the impact you expect.
You will get an acknowledgement as soon as possible, and credit in the
changelog once a fix ships.

## What counts

Prose runs programs you give it, so:

- Shell commands (backticks, `Execute`, `Run`) and dynamic code
  (`Execute the text inside`) execute by design. That is the language,
  not a vulnerability.
- `Include` reads files the program names, and file verbs act on paths the
  program names. Run untrusted programs with the same care as any script.

A vulnerability is when data the program handles can escape those rules:
for example a string value being turned into shell or JavaScript code
without the program asking for it (the injected-URL bug fixed in 3.0.0).
