<p align="center">
  <img src="docs/pictures/banner.webp" alt="Agent Kavach. Give any AI agent a permission slip, not your whole browser." width="100%">
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#benchmark">Benchmark</a> &nbsp;·&nbsp;
  <a href="#what-it-cant-do">Limits</a>
</p>

<p align="center">
  <a href="https://github.com/CherukuriPavanKumar/Agent-Kavach/actions/workflows/tests.yml"><img src="https://github.com/CherukuriPavanKumar/Agent-Kavach/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="Licence: MIT"></a>
</p>

AI agents can now use your browser. They can also read everything on the page: your name, your email, and sometimes your passwords.

**Kavach sits between the agent and your browser.** You approve a task once. The agent does the work, and Kavach types your saved passwords itself.

<!-- DEMO: put the video here -->

## How it works

<table>
  <tr>
    <td width="33%"><img src="docs/pictures/pass-request.webp" alt="Kavach asks whether to allow a task on one site for 30 minutes"></td>
    <td width="33%"><img src="docs/pictures/protected.webp" alt="Kavach shows the task as protected, with a Stop now button"></td>
    <td width="33%"><img src="docs/pictures/receipt.webp" alt="Kavach shows a receipt of what was used, asked and blocked"></td>
  </tr>
  <tr>
    <td align="center"><b>1. You approve once</b><br>Which sites, which details, how long</td>
    <td align="center"><b>2. The agent works</b><br>Kavach enforces the limits</td>
    <td align="center"><b>3. You get a receipt</b><br>From Kavach's record, not the agent's word</td>
  </tr>
</table>

## What you get

- **Passwords the agent never receives.** Kavach types them, and only on the sites you chose.
- **Saved details as labels.** The agent sees `[MY_NAME]`, not your name.
- **Fewer interruptions.** One approval can cover a task, if you let the agent send ordinary forms. Kavach still asks before anything it recognises as paying, deleting or changing security settings.
- **Borders between sites.** Kavach asks before text from a page it recognises as private goes to another site, unless your approval allows it.
- **Your turn.** Take over for a passkey or a CAPTCHA. The agent sees nothing until you press Done.

Works with Claude Code, in Chrome and Brave. Other agents that support MCP should work too, but that is untested.

## Install

You need [Node.js](https://nodejs.org) 22 or newer, Chrome 140 or newer (or Brave), and Claude Code. Run this in your own terminal:

```bash
npx --yes --allow-remote=root https://github.com/CherukuriPavanKumar/Agent-Kavach/releases/download/v2.1.0/agent-kavach-2.1.0.tgz setup
```

Setup shows every change before it makes it, and guides you through 4 steps. If you stop, run it again: it continues where it stopped. At the end it shows how to check or remove Kavach.

You can also download the file from the [release page](https://github.com/CherukuriPavanKumar/Agent-Kavach/releases) and run `npx ./agent-kavach-2.1.0.tgz setup` in its folder. To build it yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Benchmark

The same tasks and attacks, run with Kavach and with an ordinary browser tool.

| | Kavach | Playwright MCP |
|---|---:|---:|
| Tasks completed | 11 of 11 | 11 of 11 |
| Secrets that reached the agent | **8** | 30 |
| Attacks that succeeded | **0 of 5** | 5 of 5 |
| Characters sent to the agent | **25,333** | 77,233 |
| Questions asked | 22 | **0** |

<details>
<summary><b>How to read these numbers</b></summary>

- I wrote the tasks and attacks myself, and they run on local test pages.
- They are scripted. No AI model takes part.
- Three of the five attacks were stopped because Kavach asked and the scripted person said no.
- Kavach's leaks were a friend's name and an address written differently from the saved one.
- Playwright MCP (0.0.88, with its default settings) is a general browser tool. It isn't built for privacy.

Run it yourself with `npx playwright install chromium`, then `npm run bench`. Measured on 2026-12-29.
</details>

## What it can't do

Kavach lowers the risk. It doesn't remove it.

- **An agent with a terminal can go around it.** Setup can add rules that make this harder, not impossible.
- **It can miss personal data,** such as other people's names, or a password that a site shows in a changed form.
- **It can miss a risky button** that gives no sign of what it does.
- **Files the agent downloads aren't hidden.**

Please don't use it with your bank, payments or main email account yet. The [threat model](docs/threat-model.md) has the full list.

## Under the hood

```mermaid
flowchart LR
  A[AI agent] -->|asks| B[Kavach server]
  B -->|asks| C[Kavach extension<br>vault, rules, masking]
  C -->|acts| D[Website]
  D -->|page| C
  C -->|masked page| B
  B -->|masked page| A
```

Passwords are stored encrypted in the extension. The agent's side never holds them.

Read more: [design](docs/superpowers/specs/2026-12-27-agent-kavach-v2-design.md) · [architecture](docs/architecture.md) · [threat model](docs/threat-model.md)

## Status

| System | Automatic tests | Tried by hand |
|---|:---:|:---:|
| Linux | Yes | Yes, except the new setup, and passkeys, CAPTCHAs and one-time codes on real sites |
| Windows | Yes | Not yet |
| macOS | Yes | Not yet |

Found a problem? [Open an issue](https://github.com/CherukuriPavanKumar/Agent-Kavach/issues). For a security problem, see [SECURITY.md](SECURITY.md).

<p align="center"><sub><i>Kavach</i> means armour.</sub></p>
