# Machloket

Machloket (מחלוקת, "discord") is a Discord-like web client for self-hosted [Spacebar](https://spacebar.chat) chat servers, written in TypeScript, HTML, and CSS. It keeps Discord's layout, interaction patterns, and shortcuts so people switching feel at home.

It is a fork of **Fermo** (AGPL-3.0). It also includes code and assets from **Fuzzy** (AGPL-3.0, the look-and-feel reference), **Flicker** (GPL-3.0), and **Lucide** (ISC, vendored icons in `src/webpage/public/icons/LUCIDE-LICENSE`). AGPL notices and author credits are kept.

**You need an account on a Spacebar server.** Machloket is only the client: it connects to Spacebar servers, cannot sign in to Discord, and is not affiliated with Discord.

**Status:** in development. There are no stable releases yet; `main` is the only supported branch.

## What it does

- Servers with text, announcement, and forum channels, threads, roles, invites, bans, onboarding, webhooks, templates, custom emoji, and stickers
- Direct messages and group messages
- Replies, reactions, polls, message forwarding, search, and file uploads
- Bots: slash commands, buttons, and forms
- Account security: two-factor sign-in (TOTP, security keys, backup codes), signed-in devices list, multiple accounts, data export, and account deletion
- Voice, video, and screen sharing, when your server enables them
- Installable as a web app (PWA) on phones and computers, with community translations in `translations/`

Notifications arrive only while the client is running (browser Web Push is not implemented).

## Run it locally

Requires Node.js 24 or later.

Supported browsers: Chrome or Edge 120+, Firefox 115+, or Safari 17.0+ (matching `URL.canParse`).

```sh
npm ci
npm run dev -- --port 8080
```

Then open `http://localhost:8080/login.html`.

To build the static site into `dist/webpage/`, run `npm run build`. For Docker/Caddy (using the root [Dockerfile](./Dockerfile)), Railway, static hosts, build variables, and instance list configuration, see [Hosting Machloket](./docs/hosting.md).

[Contributing](./CONTRIBUTING.md) · [Translating](./translations.md) · [Security Policy](./SECURITY.md) · [Code of Conduct](./CODE_OF_CONDUCT.md)

## Reporting issues

Please report Machloket issues on this repository only. Machloket is a fork: the upstream Fermo project is a separate project with its own policies, and issues or contributions for this client don't belong there.

## AI-assisted development

Development of Machloket is AI-assisted (Claude Code), openly labeled as such. Every change lands by pull request after an independent AI review, the full automated test suite and CI; the maintainer decides product and design questions.

## Licence

AGPL-3.0 — see [LICENSE](./LICENSE). Section 13 asks a program used over a network to offer its users the source of the version they run. Machloket makes that offer in the app, under Settings → Instance Info → Client information, linking the commit the build was made from (valid once that commit is pushed; an unpushed commit, dirty tree, or fork without `MACHLOKET_SOURCE_URL` will 404 until published). If you deploy a modified build, publish your source and set `MACHLOKET_SOURCE_URL` to its repository when you build (see [Hosting Machloket](./docs/hosting.md)).
