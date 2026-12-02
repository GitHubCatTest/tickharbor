# Security policy

## Reporting a vulnerability

Please do not report security vulnerabilities in public GitHub issues, pull requests, or discussions.

Use GitHub's private vulnerability reporting for this repository when available: open the repository's **Security** tab and choose **Report a vulnerability**. If private reporting is not enabled, open a minimal public issue asking for a security contact without describing the vulnerability, or use a non-public maintainer channel listed on the repository or organization profile.

A useful report includes:

- the affected commit, branch, or deployed build;
- the component or data flow involved;
- steps to reproduce the issue;
- the security impact and who could trigger it;
- any relevant logs, screenshots, or proof-of-concept material.

Do not include real API keys, access tokens, account credentials, private trading data, or personally identifying information in a report. If sensitive material is necessary for reproduction, coordinate a secure transfer with the maintainers first.

## Scope

The following are especially relevant to TickHarbor:

- cross-site scripting or injection through chart text, symbol metadata, translations, drawings, or market-data fields;
- unsafe handling of untrusted exchange REST or WebSocket payloads;
- WebSocket behavior that can be abused to access unintended services or data;
- credential, token, or private-key exposure in source, examples, logs, documentation, or browser persistence;
- dependency or build-pipeline vulnerabilities;
- incorrect security boundaries in embedding guidance.

The standalone application is a client-side charting terminal. It does not provide exchange custody, payment processing, authentication, or live order execution. Vulnerabilities in an exchange, broker, or third-party service itself should be reported to that service.

## Security expectations for users and integrators

- TickHarbor's included adapters use public market-data endpoints and do not require API keys.
- Never commit or hard-code exchange secrets, private keys, session tokens, or customer credentials.
- Browser storage is not confidential storage. Do not save credentials or sensitive trading information through terminal persistence helpers.
- Treat exchange responses and user-generated chart content as untrusted input.
- If you extend TickHarbor with authentication, backend synchronization, private market data, or order execution, perform a separate threat-model and security review for that system.
- Keep dependencies current and review lockfile changes before installation or deployment.

## Supported versions

Security fixes are applied to the `main` branch when maintainers confirm and can reproduce an issue. Older commits and downstream forks are not guaranteed to receive fixes.

## Disclosure

Maintainers will triage reports as project resources permit, coordinate a fix, and publish appropriate remediation guidance. Please allow reasonable time for investigation and remediation before public disclosure.
