# Machloket

Machloket (מחלוקת, "discord") is a Discord-like web client for self-hostable [Spacebar](https://spacebar.chat) instances, written in TypeScript, HTML and CSS. The goal is parity: someone switching from Discord should feel at home — same layout, interaction patterns and shortcuts.

It is a fork of **Fermo** (AGPL-3.0), reworked for Discord-parity UX. Donor code also comes from **Fuzzy** (AGPL-3.0, the look-and-feel reference) and **Flicker** (GPL-3.0); AGPL notices and author credits are kept.

## Building

Clone the repo and run `npm ci`, then `npm run build`; the static site lands in `dist/webpage/`. For development, run `npm run dev -- --port 8080` and open http://localhost:8080/login.html.

## Adding instances to the dropdown

Machloket reads its instance list only from `src/webpage/public/instances.json` (upstream Fermo used the Spacebar Explorer catalog instead). A deployment can list its own instances in a git-ignored `docs/local/instances.json` (same format): the build and the dev server put those entries first, so they become the default, and serve the result as `/instances.json`. The default is chosen per scheme, so list one entry for each scheme the client is opened over (https and http), or an http page falls back to the public "Local server" entry. A hosted build that names its server with `MACHLOKET_DEFAULT_INSTANCE_URL` (see [How to statically host Machloket](./howToStaticallyHost.md)) leaves that public entry out. Each entry has a `name` and an instance `url`, plus an optional `icon` URL and `description`. New logins default to the first entry whose scheme matches the page's (an https page can't call an http instance), else the first usable entry. In a `url`, `{hostname}` stands for the host the client was loaded from: `http://{hostname}:3001` reaches an instance on the same machine as the client, from that machine or another device on the LAN, and an `https://{hostname}:<port>` entry works the same way for an instance served with TLS on that host.

## How to statically host Machloket

[Click here](./howToStaticallyHost.md)

## Reporting issues

Please report Machloket issues on this repository only. Machloket is a fork: the upstream Fermo project is a separate project with its own policies, and issues or contributions for this client don't belong there.

## AI-assisted development

Development of Machloket is AI-assisted (Claude Code), openly labeled as such. Every change lands by pull request after an independent AI review, the full automated test suite and CI; the maintainer decides product and design questions.

## Licence

AGPL-3.0 — see [LICENSE](./LICENSE). Section 13 asks a program used over a network to offer its users the source of the version they run. Machloket makes that offer in the app, under Settings → Instance Info → Client information, linking the commit the build was made from. If you deploy a modified build, publish your source and set `MACHLOKET_SOURCE_URL` to its repository when you build (see [How to statically host Machloket](./howToStaticallyHost.md)).
