# Security

## Report a problem

Please don't open a public issue for a security problem. Use [private reporting](https://github.com/CherukuriPavanKumar/Agent-Kavach/security/advisories/new) instead. Say what happened, how to repeat it, and your versions of Kavach and the browser.

Never send real passwords, your vault, a backup or your pairing key. Made-up data is enough.

## What counts

Anything that breaks a promise in the [threat model](docs/threat-model.md), such as:

- an agent gets a saved password
- a password is typed on a site that its login isn't for
- a program connects to Kavach without the user pairing it

The threat model also lists what Kavach can't prevent, such as an agent that has a terminal. Those limits are known, but a way to make one smaller is welcome.

## Versions

Only the newest release gets fixes.
