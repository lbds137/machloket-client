import {defineConfig, devices} from "@playwright/test";
import {printTestTree} from "./e2e/testTree";

// Enable webkit-phone when explicitly requested by env (`PW_WEBKIT=1`) or CLI (`--project=webkit-phone`),
// so bare `npx playwright test <spec>` keeps running Chromium only while `npm run test:e2e:webkit`
// works cross-platform without POSIX inline env syntax.
function requestedWebKitProject(argv: readonly string[]): boolean {
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		let value: string | undefined;
		if (arg === "--project" || arg === "-p") {
			value = argv[i + 1];
		} else if (arg.startsWith("--project=")) {
			value = arg.slice("--project=".length);
		}
		if (value && value.split(",").some((p) => p === "webkit-phone" || p.startsWith("webkit"))) {
			return true;
		}
	}
	return false;
}

const includeWebKit = Boolean(process.env.PW_WEBKIT) || requestedWebKitProject(process.argv);
// Propagate to forked Playwright worker processes, which load this config without CLI argv.
if (includeWebKit) process.env.PW_WEBKIT = "1";

// Workers load this config too and stay quiet; every other load prints, `--list` included.
if (process.env.TEST_WORKER_INDEX === undefined) printTestTree("e2e");

// e2e tier: drives the BUILT app with real CSS at a phone viewport.
// The webServer command builds first, so
// `npm run test:e2e` can never green-light code the tests did not see. Files are
// *.spec.ts so the unit gate (vitest, **/*.test.ts) never picks them up; tsc's project
// include is src/** only — the e2e tier is typechecked by `npm run check:e2e` instead.
export default defineConfig({
	testDir: "./e2e",
	testMatch: /.*\.spec\.ts/,
	timeout: 30_000,
	retries: 0,
	// The tier gates merges; a stray test.only must not quietly shrink the CI run.
	forbidOnly: !!process.env.CI,
	// list prints each test's console output, which is how pinShot's skips show on a green run;
	// the HTML report also keeps them as annotations in the artifact uploaded on failure.
	reporter: process.env.CI ? [["list"], ["html", {open: "never"}]] : "list",
	// 14 GB Deck: one Chromium at a time. Two workers ran the phone suite ~2× faster but
	// reproduced a 30 s menu-open stall under swap pressure (icons:101, three 10-26
	// sightings, always concurrent, never solo); solo is the supported mode there. GitHub's
	// runner has no swap pressure, so it runs two (TASK-58 Unit A; a stall there means the
	// race is not only memory, and it goes back to one). Keyed on GITHUB_ACTIONS, not CI:
	// CI=1 also runs locally and on the cloud VM (.claude/cloud/setup.sh), to skip pins.
	workers: process.env.GITHUB_ACTIONS === "true" ? 2 : 1,
	use: {
		baseURL: "http://localhost:4173",
		// The app registers a precaching service worker, and route() cannot intercept
		// service-worker requests — block it so every test sees the network directly.
		serviceWorkers: "block",
		// Rendered dates (embed footers, message stamps) follow the browser's locale and
		// zone: pinned so a baseline doesn't depend on the machine's.
		locale: "en-US",
		timezoneId: "UTC",
		// A red CI run uploads test-results/ — traces are what make the artifact useful.
		trace: "retain-on-failure",
	},
	projects: [
		{name: "chromium-phone", use: {...devices["Pixel 7"]}},
		...(includeWebKit ? [{name: "webkit-phone", use: {...devices["iPhone 15"]}}] : []),
	],
	// Baselines must be deterministic: entry animations fast-forwarded, caret hidden.
	expect: {
		toHaveScreenshot: {animations: "disabled", caret: "hide"},
	},
	webServer: {
		command: "npm run build && npx vite preview --configLoader native --port 4173 --strictPort",
		port: 4173,
		// A cold build on the 14 GB Deck can outwait Playwright's 60 s default.
		timeout: 180_000,
		// Reuse only on explicit request: with strictPort, silent reuse would adopt
		// whatever already answers on 4173, whatever it is serving.
		reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
	},
});
