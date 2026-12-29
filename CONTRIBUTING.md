# Working on Kavach

To only use Kavach, follow [Install](README.md#install) instead. You need none of this.

## Build it

You need Git and [Node.js](https://nodejs.org) 26 or newer. The finished package runs on Node 22.

```bash
git clone https://github.com/CherukuriPavanKumar/Agent-Kavach.git
cd Agent-Kavach
npm ci
npm run package
npx --yes ./dist/agent-kavach-2.1.0.tgz setup
```

Run the last line in your own terminal. It installs your build the same way as a release.

## Commands

| Command | What it does |
|---|---|
| `npm run check` | Type check |
| `npm test` | Logic tests |
| `npm run e2e` | Tests in a real browser. Run `npx playwright install chromium` once before. |
| `npm run test:setup` | Tests of setup, doctor and undo, in temporary folders |
| `npm run build` | Build only the extension, into `dist/extension` |
| `npm run package` | Build the file that users get. Nothing is published. |
| `npm run try` | Run setup as a new user would, apart from your own Chrome, vault and Claude Code. Only on Linux. |
| `npm run site` | Start the practice site, to try Kavach by hand |
| `npm run bench` | Compare Kavach with the Playwright MCP server |

## Before you change something

- Read the [architecture](docs/architecture.md) and the [threat model](docs/threat-model.md). A change must not weaken a promise in the threat model.
- Write the test first. The type check, the logic tests and the browser tests must all pass.
- Please ask in an issue before you add a package.
- Small known problems are in [docs/later.md](docs/later.md). What only a person can test is in [docs/v2-testing.md](docs/v2-testing.md).

## Make a release

1. Change the version in `package.json`, `extension/manifest.json`, `shared/config.ts` and the README's install command, then run `npm install --package-lock-only`. A test checks that they agree.
2. Run all tests, then `npm run package`.
3. On GitHub, make a release with the tag `v` and the version, such as `v2.1.0`. Attach `dist/agent-kavach-2.1.0.tgz` without renaming it, because the install command contains its name.
4. Run the README's install command once.

The package isn't on npm. It is marked private, so `npm publish` refuses. Don't tell anybody to run `npx agent-kavach` before that name is ours: somebody else could take it.
