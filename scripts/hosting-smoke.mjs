// Runs the real Caddyfile over the built client (`npm run build` first) with a stand-in API
// server behind it, and checks what a visitor gets. CI's `hosting` job runs it with the Caddy
// binary from the image the Dockerfile pins. Locally: `node scripts/hosting-smoke.mjs`, or
// CADDY=/path/to/caddy to pick another binary.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {
	caddyHeadersFile,
	CONTENT_SECURITY_POLICY,
} from "../src/webpage/utils/contentSecurityPolicy.ts";
import {caddyServerPagesFile} from "../src/webpage/utils/serverPages.ts";

const repo = resolve(import.meta.dirname, "..");
const dist = join(repo, "dist");
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";
const read = (path) => readFileSync(path, "utf-8");

/** A free port: bound once, then released for Caddy. */
async function freePort() {
	const probe = createServer();
	await new Promise((done) => probe.listen(0, "127.0.0.1", done));
	const {port} = probe.address();
	await new Promise((done) => probe.close(done));
	return port;
}

const seen = [];
const PUBLISHED = {status: 200, headers: {"Content-Security-Policy": PAGE_CSP}};
/** What the stand-in server answers next. */
let answer = PUBLISHED;
const upstream = createServer((req, res) => {
	seen.push(req);
	if (answer.stall) return;
	res.writeHead(answer.status, {
		"Content-Type": "text/html; charset=utf-8",
		"Cache-Control": "public, max-age=300",
		"Set-Cookie": "session=1; Path=/",
		Server: "stand-in",
		...answer.headers,
	});
	res.end(answer.status === 304 ? undefined : "the server's page");
});
await new Promise((done) => upstream.listen(0, "127.0.0.1", done));
const upstreamHost = `127.0.0.1:${upstream.address().port}`;

const work = mkdtempSync(join(tmpdir(), "hosting-smoke-"));

/** Starts Caddy with the server-pages snippet of a build for `serverUrl`, runs `checks`, stops it.
 * `serverUrl` may be a function of Caddy's own port. */
async function withCaddy(serverUrl, checks) {
	const port = await freePort();
	if (typeof serverUrl === "function") serverUrl = serverUrl(port);
	const snippet = join(work, `server-pages-${port}.caddy`);
	writeFileSync(snippet, caddyServerPagesFile(serverUrl));
	let log = "";
	const caddy = spawn(
		process.env.CADDY || "caddy",
		["run", "--config", join(repo, "Caddyfile"), "--adapter", "caddyfile"],
		{
			env: {
				...process.env,
				PORT: String(port),
				CADDY_ROOT: join(dist, "webpage"),
				CADDY_HEADERS_FILE: join(dist, "caddy-headers.caddy"),
				CADDY_SERVER_PAGES_FILE: snippet,
				XDG_CONFIG_HOME: work,
				XDG_DATA_HOME: work,
			},
			stdio: ["ignore", "ignore", "pipe"],
		},
	);
	caddy.stderr.on("data", (chunk) => (log += chunk));
	const exited = new Promise((done) => {
		caddy.on("exit", done);
		caddy.on("error", (e) => done((log += String(e))));
	});
	let running = true;
	exited.then(() => (running = false));
	const get = (path, init) =>
		fetch(`http://127.0.0.1:${port}${path}`, {
			redirect: "manual",
			signal: AbortSignal.timeout(5_000),
			...init,
		});
	try {
		for (let tries = 0; ; tries++) {
			const up = await get("/healthz").catch(() => undefined);
			if (up?.ok) break;
			if (!running || tries > 100) throw new Error(`Caddy did not start:\n${log}`);
			await new Promise((done) => setTimeout(done, 100));
		}
		await checks(get);
	} finally {
		caddy.kill();
		// Caddy waits for open requests before it leaves; a request loop would never let it.
		const force = setTimeout(() => caddy.kill("SIGKILL"), 3_000);
		await exited;
		clearTimeout(force);
	}
}

function assertSharedHeaders(res) {
	assert.equal(res.headers.get("x-content-type-options"), "nosniff");
	assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
	assert.equal(res.headers.get("strict-transport-security"), "max-age=31536000");
	assert.equal(res.headers.get("server"), null);
}
function assertClientHeaders(res) {
	assertSharedHeaders(res);
	assert.equal(res.headers.get("content-security-policy"), CONTENT_SECURITY_POLICY);
}
async function assertPlainError(res, text = "502 Bad Gateway") {
	assert.equal(`${res.status} ${res.statusText}`, text);
	assertClientHeaders(res);
	assert.equal(res.headers.get("set-cookie"), null);
	assert.equal(res.headers.get("location"), null);
	assert.equal(await res.text(), text);
}
async function assertOwn404(res) {
	assert.equal(res.status, 404);
	assertClientHeaders(res);
	assert.equal(res.headers.get("cache-control"), "no-cache");
	assert.equal(await res.text(), read(join(dist, "webpage/404.html")));
}

let failed = 0;
async function check(name, run) {
	try {
		await run();
		console.log(`ok   ${name}`);
	} catch (e) {
		failed++;
		console.error(`FAIL ${name}\n${e.stack}`);
	}
}

try {
	await check("the build wrote the snippets the Caddyfile imports, and the image has them", () => {
		assert.equal(read(join(dist, "caddy-headers.caddy")), caddyHeadersFile());
		// Run with the build's own MACHLOKET_DEFAULT_INSTANCE_URL (CI sets one for both).
		assert.equal(
			read(join(dist, "caddy-server-pages.caddy")),
			caddyServerPagesFile(process.env.MACHLOKET_DEFAULT_INSTANCE_URL),
		);
		const imported = new Set(read(join(repo, "Caddyfile")).match(/\/etc\/caddy\/[\w-]+\.caddy/g));
		assert.equal(imported.size, 2);
		const dockerfile = read(join(repo, "Dockerfile"));
		for (const path of imported) assert.ok(dockerfile.includes(` ${path}\n`), path);
	});

	await check("a build that names no server starts, and the server's pages are a 404", () =>
		withCaddy(undefined, async (get) => {
			await assertOwn404(await get("/rules"));
			await assertOwn404(await get("/privacy"));
			const app = await get("/channels/@me");
			assert.equal(app.status, 200);
			assertClientHeaders(app);
		}),
	);

	await check("a build that names a server", () =>
		withCaddy(`http://${upstreamHost}`, async (get) => {
			await check(
				"  /rules and /privacy are the server's pages, under their own policy",
				async () => {
					for (const path of ["/rules", "/privacy"]) {
						const res = await get(path, {headers: {Cookie: "a=b", Authorization: "secret"}});
						assert.equal(res.status, 200);
						assert.equal(await res.text(), "the server's page");
						assert.equal(seen.at(-1).url, path);
						assert.equal(res.headers.get("content-security-policy"), PAGE_CSP);
						assert.equal(res.headers.get("cache-control"), "public, max-age=300");
						assert.equal(res.headers.get("set-cookie"), null);
						assertSharedHeaders(res);
						const {headers} = seen.at(-1);
						assert.equal(headers.host, upstreamHost);
						assert.equal(headers.cookie, undefined);
						assert.equal(headers.authorization, undefined);
					}
				},
			);
			await check("  nothing else reaches the server", async () => {
				const before = seen.length;
				await assertOwn404(await get("/rules/more"));
				await assertOwn404(await get("/rulesx"));
				await assertOwn404(await get("/Rules"));
				await assertOwn404(await get("/PRIVACY"));
				await assertOwn404(await get("/api/v9/ping"));
				assert.notEqual((await get("/rules", {method: "POST"})).status, 200);
				assertClientHeaders(await get("/"));
				assert.equal(seen.length, before);
			});
			await check("  while the server answers 404, the client's 404 page shows", async () => {
				answer = {status: 404};
				await assertOwn404(await get("/rules"));
			});
			await check("  an unchanged page is still a 304, with no policy of ours", async () => {
				answer = {status: 304};
				const res = await get("/rules", {headers: {"If-None-Match": '"x"'}});
				assert.equal(res.status, 304);
				assert.equal(res.headers.get("content-security-policy"), null);
			});
			await check("  any other answer (an error page, a redirect) is a 502", async () => {
				for (const status of [301, 302, 308, 403, 429, 500, 503]) {
					answer = {status, headers: {...PUBLISHED.headers, Location: "/login"}};
					await assertPlainError(await get("/rules"));
				}
				// A page without a policy isn't one of the server's.
				answer = {status: 200};
				await assertPlainError(await get("/rules"));
			});
			await check("  a server that never answers is a 504 after ten seconds", async () => {
				answer = {stall: true};
				const res = await get("/rules", {signal: AbortSignal.timeout(15_000)});
				await assertPlainError(res, "504 Gateway Timeout");
			});
			await check("  a server that is down gives a 502 that says so", async () => {
				await new Promise((done) => {
					upstream.close(done);
					upstream.closeAllConnections();
				});
				await assertPlainError(await get("/rules"));
			});
		}),
	);

	await check("a build that names its own address as the server doesn't ask itself forever", () =>
		withCaddy(
			(port) => `http://127.0.0.1:${port}/api`,
			async (get) => assertOwn404(await get("/rules")),
		),
	);
} finally {
	upstream.close();
	upstream.closeAllConnections();
	rmSync(work, {recursive: true, force: true});
}
if (failed) process.exit(1);
