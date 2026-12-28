import {describe, expect, it} from "vitest";
import {requestedWebKitProject} from "./playwrightProjects";

describe("requestedWebKitProject", () => {
	it("matches exact, case-insensitive, and * glob patterns (no ? glob or implicit prefix)", () => {
		expect(requestedWebKitProject(["--project=webkit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project=webkit"])).toBe(false);
		expect(requestedWebKitProject(["--project=webkit*"])).toBe(true);
		expect(requestedWebKitProject(["--project=WebKit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project=*webkit*"])).toBe(true);
		expect(requestedWebKitProject(["--project=webkit?"])).toBe(false);
		expect(requestedWebKitProject(["--project=webkit-?????"])).toBe(false);
		expect(requestedWebKitProject(["--project=webkit-*?"])).toBe(false);
		expect(requestedWebKitProject(["--project=?*"])).toBe(false);
		expect(requestedWebKitProject(["--project=chromium-phone,WebKit-Phone"])).toBe(true);
	});

	it("supports variadic --project values (consuming non-flag args) and stops at the next flag", () => {
		expect(requestedWebKitProject(["--project", "chromium-phone", "webkit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project", "chromium-phone", "webkit*"])).toBe(true);
		expect(requestedWebKitProject(["--project", "chromium-phone", "--headed"])).toBe(false);
		expect(requestedWebKitProject(["--project", "chromium-phone"])).toBe(false);
		// Variadic --project swallows a following positional spec path if it is not separated by `--` or `=`.
		expect(requestedWebKitProject(["--project", "chromium-phone", "e2e/webkit*.spec.ts"])).toBe(
			false,
		);
	});

	it("does not treat -p as Playwright's --project flag or match loose prefixes", () => {
		expect(requestedWebKitProject(["-p", "webkit-phone"])).toBe(false);
		expect(requestedWebKitProject(["--project=chromium-phone"])).toBe(false);
		expect(requestedWebKitProject(["--project=w"])).toBe(false);
		expect(requestedWebKitProject(["--project", "chromium-phone", "web"])).toBe(false);
		expect(requestedWebKitProject(["--project", "chromium-phone", "--grep", "webkit-phone"])).toBe(
			false,
		);
		expect(requestedWebKitProject([])).toBe(false);
	});
});
