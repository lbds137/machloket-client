import {mkdtempSync, readFileSync, readdirSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {expect, type BrowserContext} from "@playwright/test";
import {
	test,
	drain,
	OFF_PREVIEW_MESSAGE,
	projectContextOptions,
	watchOffPreviewNetwork,
} from "./fixtures";
import {CSP_VIOLATIONS, watchCspViolations} from "./cspNet";

// The Content-Security-Policy the client ships (src/webpage/utils/contentSecurityPolicy.ts).
// The preview server sends it on every response (vite.config.js, preview.headers), and the
// cspViolations fixture fails any spec whose page breaks it. These pin the net itself: the
// header is the built one, and each kind of refusal is both enforced and reported. A control
// that provokes a violation on purpose empties the list once it has checked it.

const builtPolicy = () => {
	const headers = readFileSync(new URL("../dist/webpage/_headers", import.meta.url), "utf8");
	const line = headers.split("\n").find((l) => l.trim().startsWith("Content-Security-Policy:"));
	return line?.trim().slice("Content-Security-Policy:".length).trim();
};

const builtAsset = (prefix: string) => {
	const pattern = new RegExp(`^${prefix}-[\\w-]+\\.js$`);
	const files = readdirSync(new URL("../dist/webpage/assets/", import.meta.url)).filter((name) =>
		pattern.test(name),
	);
	expect(files).toHaveLength(1);
	return files[0];
};

test("the preview serves the policy the build ships in _headers", async ({page}) => {
	const response = await page.goto("/");
	const policy = builtPolicy();
	expect(policy).toContain("script-src 'self' https://hcaptcha.com https://*.hcaptcha.com;");
	expect(policy).toContain(
		"style-src 'self' 'unsafe-inline' https://hcaptcha.com https://*.hcaptcha.com;",
	);
	expect(policy).toContain("frame-src https://hcaptcha.com https://*.hcaptcha.com ");
	expect(response?.headers()["content-security-policy"]).toBe(policy);
});

test("control: an element can still be cleared through innerHTML", async ({page}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const cleared = await page.evaluate(() => {
		const div = document.createElement("div");
		div.append("text");
		div.innerHTML = "";
		return div.childNodes.length;
	});
	expect(cleared).toBe(0);
});

test("markup assigned to innerHTML is refused and reported", async ({page, cspViolations}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const outcome = await page.evaluate(() => {
		const div = document.createElement("div");
		try {
			div.innerHTML = "<b>injected</b>";
			return `assigned: ${div.childNodes.length} node(s)`;
		} catch (e) {
			return `refused: ${(e as Error).name}`;
		}
	});
	expect(outcome).toBe("refused: TypeError");
	await expect
		.poll(() => cspViolations.map((v) => v.directive))
		.toContain("require-trusted-types-for");
	cspViolations.length = 0;
});

test("a cross-origin worker URL is refused", async ({page, cspViolations}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const outcome = await page.evaluate(() => {
		try {
			new Worker("https://worker.example.test/w.js");
			return "constructed";
		} catch (e) {
			return `refused: ${(e as Error).name}`;
		}
	});
	expect(outcome).toBe("refused: TypeError");
	await expect
		.poll(() => cspViolations.map((v) => v.directive))
		.toContain("require-trusted-types-for");
	cspViolations.length = 0;
});

// No eval control here: code run through page.evaluate is exempt from the page's policy (an eval
// in it runs). The client's own eval refusal is covered by the build, which fails on an eval or
// Function() call in the emitted code, and by the sound editor spec below, whose formulas were
// the one place that compiled code.

test("an injected inline event handler is refused and reported", async ({page, cspViolations}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const outcome = await page.evaluate(() => {
		const button = document.createElement("button");
		try {
			button.setAttribute("onclick", "document.body.dataset.injected = 'ran'");
		} catch (e) {
			return `refused: ${(e as Error).name}`;
		}
		document.body.append(button);
		button.click();
		button.remove();
		return `set; handler ${document.body.dataset.injected ?? "did not run"}`;
	});
	expect(outcome).toBe("refused: TypeError");
	await expect
		.poll(() => cspViolations.map((v) => v.directive))
		.toContain("require-trusted-types-for");
	cspViolations.length = 0;
});

// The net's own control: a violation left in the list fails the spec at teardown.
test.fail("a violation nobody expected fails the test", async ({page, cspViolations}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	await page.evaluate(() => {
		try {
			document.createElement("div").innerHTML = "<b>injected</b>";
		} catch {
			// refused, and reported: the fixture's teardown is what must fail
		}
	});
	await expect.poll(() => cspViolations.length).toBeGreaterThan(0);
});

// The client fetches its own blob: and data: URLs: an audio file's preview reads its tags from
// the blob: URL of the user's file (media.ts, IdentifyFile), and saved notification sounds are
// data: URLs (utils/storage/notificationSoundStorage.ts).
test("the page can fetch a blob: and a data: URL it made", async ({page}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const bodies = await page.evaluate(async () => {
		const blobUrl = URL.createObjectURL(new Blob(["from a blob"]));
		const read = (url: string) =>
			fetch(url).then(
				(r) => r.text(),
				(e: unknown) => `failed: ${String(e)}`,
			);
		return [await read(blobUrl), await read("data:text/plain,from%20data")];
	});
	expect(bodies).toEqual(["from a blob", "from data"]);
});

// An instance can ask for an hCaptcha on sign-up (register.ts + settings.ts, Captcha), whose
// scripts, stylesheets, and challenge frames load from https://hcaptcha.com and
// https://*.hcaptcha.com. Answered here by routes; cspViolations teardown asserts zero violations.
test("the sign-up page loads hCaptcha script, subdomain asset, stylesheet, and frame without CSP refusal", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	let frameRequested = false;
	let apexFrameRequested = false;
	await page.route("**/api/v9/auth/register", (route) =>
		route.fulfill({
			status: 400,
			contentType: "application/json",
			body: JSON.stringify({
				captcha_service: "hcaptcha",
				captcha_sitekey: "test-sitekey",
			}),
		}),
	);
	await page.route("https://js.hcaptcha.com/1/api.js", (route) =>
		route.fulfill({
			contentType: "text/javascript",
			body: `
				window.__hc = {
					api: true,
					apex: false,
					sub: false,
					style: false,
					apexStyle: false,
					frame: false,
					apexFrame: false,
				};
				const apex = document.createElement("script");
				apex.src = "https://hcaptcha.com/1/apex.js";
				document.head.append(apex);
				const sub = document.createElement("script");
				sub.src = "https://newassets.hcaptcha.com/c/test/hsw.js";
				document.head.append(sub);
				const link = document.createElement("link");
				link.rel = "stylesheet";
				link.href = "https://newassets.hcaptcha.com/c/test/widget.css";
				link.onload = () => { window.__hc.style = true; };
				document.head.append(link);
				const apexLink = document.createElement("link");
				apexLink.rel = "stylesheet";
				apexLink.href = "https://hcaptcha.com/c/test/apex.css";
				apexLink.onload = () => { window.__hc.apexStyle = true; };
				document.head.append(apexLink);
				const iframe = document.createElement("iframe");
				iframe.src = "https://assets.hcaptcha.com/captcha/v1/challenge.html";
				iframe.onload = () => { window.__hc.frame = true; };
				document.body.append(iframe);
				const apexIframe = document.createElement("iframe");
				apexIframe.src = "https://hcaptcha.com/captcha/v1/apex-challenge.html";
				apexIframe.onload = () => { window.__hc.apexFrame = true; };
				document.body.append(apexIframe);
			`,
		}),
	);
	await page.route("https://hcaptcha.com/1/apex.js", (route) =>
		route.fulfill({
			contentType: "text/javascript",
			body: "window.__hc.apex = true;",
		}),
	);
	await page.route("https://newassets.hcaptcha.com/c/test/hsw.js", (route) =>
		route.fulfill({
			contentType: "text/javascript",
			body: "window.__hc.sub = true;",
		}),
	);
	await page.route("https://newassets.hcaptcha.com/c/test/widget.css", (route) =>
		route.fulfill({
			contentType: "text/css",
			body: ".h-captcha { outline: none; }",
		}),
	);
	await page.route("https://hcaptcha.com/c/test/apex.css", (route) =>
		route.fulfill({
			contentType: "text/css",
			body: ".h-captcha-apex { outline: none; }",
		}),
	);
	await page.route("https://assets.hcaptcha.com/captcha/v1/challenge.html", (route) => {
		frameRequested = true;
		return route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><html><body>challenge</body></html>",
		});
	});
	await page.route("https://hcaptcha.com/captcha/v1/apex-challenge.html", (route) => {
		apexFrameRequested = true;
		return route.fulfill({
			contentType: "text/html",
			body: "<!doctype html><html><body>apex challenge</body></html>",
		});
	});

	await page.goto("/register.html");
	const registerForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Create account", exact: true}),
	});
	const submit = registerForm.getByRole("button", {name: "Create account", exact: true});
	await expect(submit).toBeEnabled();
	await registerForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("captcha-user@example.test");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Username:", {exact: true})})
		.locator("input")
		.fill("captchauser");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await registerForm
		.locator(".optionElement", {has: page.getByText("Enter password again:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await registerForm.locator('input[type="date"]').fill("2000-01-01");
	await registerForm.locator('input[type="checkbox"]').check();
	await submit.click();

	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(
						window as {
							__hc?: {
								api: boolean;
								apex: boolean;
								sub: boolean;
								style: boolean;
								apexStyle: boolean;
								frame: boolean;
								apexFrame: boolean;
							};
						}
					).__hc,
			),
		)
		.toEqual({
			api: true,
			apex: true,
			sub: true,
			style: true,
			apexStyle: true,
			frame: true,
			apexFrame: true,
		});
	expect(frameRequested).toBe(true);
	expect(apexFrameRequested).toBe(true);
});

test("a non-hCaptcha third-party script URL is still refused", async ({page, cspViolations}) => {
	await page.goto("/");
	await expect(page.locator("body")).toBeAttached();
	const outcome = await page.evaluate(() => {
		const script = document.createElement("script");
		try {
			script.src = "https://evil-hcaptcha.com/1/api.js";
			return "assigned";
		} catch (e) {
			return `refused: ${(e as Error).name}`;
		}
	});
	expect(outcome).toBe("refused: TypeError");
	await expect
		.poll(() => cspViolations.map((v) => v.directive))
		.toContain("require-trusted-types-for");
	cspViolations.length = 0;
});

// The service worker registers while the first shared chunk evaluates (utils/utils.ts, SW.start
// at module level), so the default policy must exist before any chunk's top-level code runs,
// not just before the entry's. The tier blocks service workers; this spec allows them.
test.describe("with the service worker on", () => {
	test.use({serviceWorkers: "allow"});
	test("it registers at boot under the policy", async ({page, baseURL}) => {
		if (!baseURL) throw new Error("Playwright baseURL is not configured");
		const expectedScope = new URL("/", baseURL).href;
		await page.addInitScript(() => {
			localStorage.setItem("localSettings", JSON.stringify({serviceWorkerMode: "offlineOnly"}));
		});
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto("/");
		await expect
			.poll(() =>
				page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope),
			)
			.toBe(expectedScope);
		expect(errors).toEqual([]);
	});
});

// The sound editor parses its formulas on the page (they once compiled to code) and loads its
// audio worklet at boot (once shipped as a data: URL holding the raw TypeScript, which failed
// to load with or without a policy). Playwright sees no request for a worklet module, so the
// shipped file is loaded once more here, by name, and handed the editor's sounds to parse.
test("the sound editor parses its formulas and loads its worklet under the policy", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto("/audio/");
	// Set right after the formulas are parsed and the worklet's load is started (audio/page.ts).
	await expect.poll(() => page.evaluate(() => document.onclick !== null)).toBe(true);
	const workletFile = builtAsset("worklet");
	// The editor's own sounds, as its Download button saves them: parsing them in the worklet
	// parses every formula, the custom one included (audio/page.ts), in the worklet's scope.
	const download = page.waitForEvent("download");
	await page.locator("#download").click();
	const bytes = [...readFileSync((await (await download).path())!)];
	const tracks = await page.evaluate(
		async ({url, bytes}) => {
			const context = new AudioContext();
			try {
				await context.audioWorklet.addModule(url);
				const node = new AudioWorkletNode(context, "audio");
				const reply = new Promise<unknown>((done) => {
					node.port.onmessage = (message) => done(message.data);
					setTimeout(() => done("no reply in 5 s"), 5000);
				});
				node.port.postMessage({name: "bin", bin: new Uint8Array(bytes).buffer});
				node.port.postMessage({name: "getTracks"});
				return await reply;
			} catch (e) {
				return `failed: ${String(e)}`;
			} finally {
				await context.close();
			}
		},
		{url: `/assets/${workletFile}`, bytes},
	);
	expect(tracks).toEqual({name: "tracks", tracks: ["zip", "beep", "three", "square", "join"]});
	// A click plays a sound, which waits on the page's own worklet load: a refused or broken
	// module rejects there, as a page error.
	await page.locator("body").click();
	await drain(page);
	expect(errors).toEqual([]);
});

// The bundled asset that Directory.initWorker loads on WebKit (utils/dirrWorker.ts) runs as a
// same-origin classic Worker and writes via FileSystemFileHandle.createSyncAccessHandle().
// Playwright's default WebKit context is ephemeral (OPFS getDirectory() rejects with UnknownError),
// so WebKit uses a persistent profile directory (leaving the fixture `page` for Chromium only) with
// the shared project device options, blocked service workers, off-preview net, and CSP watcher.
// Note: dedicated-worker CSP violations don't fire on the document (e2e/cspNet.ts); worker-side
// refusals are caught via the `[42, true]` reply check.
test("the bundled dirrWorker loads and writes to OPFS under the policy", async ({
	page,
	browser,
	browserName,
}, testInfo) => {
	const workerFile = builtAsset("dirrWorker");
	let persistent: BrowserContext | undefined;
	let userDataDir: string | undefined;
	try {
		let targetPage = page;
		if (browserName === "webkit") {
			userDataDir = mkdtempSync(join(tmpdir(), "machloket-webkit-opfs-"));
			persistent = await browser
				.browserType()
				.launchPersistentContext(
					userDataDir,
					projectContextOptions(testInfo.project.use, {serviceWorkers: "block"}),
				);
			targetPage = persistent.pages()[0] ?? (await persistent.newPage());
		}
		const persistentEscaped = persistent ? await watchOffPreviewNetwork(persistent) : null;
		const persistentViolations = persistent ? await watchCspViolations(persistent) : null;
		const errors: string[] = [];
		targetPage.on("pageerror", (error) => errors.push(error.message));
		await targetPage.goto("/");
		await expect(targetPage.locator("body")).toBeAttached();
		const outcome = await targetPage.evaluate(async (url) => {
			const fileName = `csp-dirr-worker-${Math.random().toString(36).slice(2)}.txt`;
			const root = await navigator.storage.getDirectory();
			const file = await root.getFileHandle(fileName, {create: true});
			let worker: Worker | undefined;
			try {
				worker = new Worker(url);
				const payload = new TextEncoder().encode("written by dirrWorker");
				const token = 42;
				const reply = await new Promise<unknown>((resolve) => {
					const timer = setTimeout(() => resolve("no reply in 5 s"), 5000);
					worker!.onmessage = (event) => {
						clearTimeout(timer);
						resolve(event.data);
					};
					worker!.onerror = (event) => {
						clearTimeout(timer);
						resolve(`worker error: ${event.message || "unknown"}`);
					};
					worker!.postMessage([file, payload.buffer, token]);
				});
				const text =
					Array.isArray(reply) && reply[1] === true ? await (await file.getFile()).text() : null;
				return {reply, text};
			} finally {
				worker?.terminate();
				await root.removeEntry(fileName).catch(() => {});
			}
		}, `/assets/${workerFile}`);
		// Check network, CSP, and page errors before outcome so a refusal reports its root cause first.
		if (persistentEscaped) {
			expect(persistentEscaped, OFF_PREVIEW_MESSAGE).toEqual([]);
		}
		if (persistentViolations) {
			expect(persistentViolations, CSP_VIOLATIONS).toEqual([]);
		}
		expect(errors).toEqual([]);
		expect(outcome).toEqual({reply: [42, true], text: "written by dirrWorker"});
	} finally {
		await persistent?.close();
		if (userDataDir) rmSync(userDataDir, {recursive: true, force: true});
	}
});
