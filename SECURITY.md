# Security Policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them
privately to the maintainer at **afeefa.a@work.euron.one** with:

- what you found and where (file / endpoint),
- steps to reproduce,
- the impact you believe it has.

Reports are acknowledged within a few business days. Coordinated
disclosure is appreciated: please give the maintainer a reasonable window
to fix and release before publishing details.

## Scope notes

- Tenancy boundaries (org isolation, site authorisation) and the Super
  Admin platform-only rule are security-critical. A report that a user can
  read or change another organisation's data is a critical finding.
- The demo seed accounts in the README are for local development only.
  Leave `SEED_ON_START` unset (seeding is off by default) and change all
  credentials before any non-local deployment.
- Passwords are stored as salted SHA-256 hashes; the API speaks plain
  HTTP. Run it behind a TLS-terminating reverse proxy in production.
