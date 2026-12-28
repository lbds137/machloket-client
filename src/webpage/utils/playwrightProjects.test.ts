import {describe, expect, it} from "vitest";
import {requestedWebKitProject} from "./playwrightProjects";

describe("requestedWebKitProject", () => {
	it("matches exact, prefix, case-insensitive, and glob patterns", () => {
		expect(requestedWebKitProject(["--project=webkit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project=webkit"])).toBe(true);
		expect(requestedWebKitProject(["--project=WebKit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project=*webkit*"])).toBe(true);
		expect(requestedWebKitProject(["--project=webkit?"])).toBe(false);
		expect(requestedWebKitProject(["--project=webkit-?????"])).toBe(true);
		expect(requestedWebKitProject(["--project=chromium-phone,WebKit-Phone"])).toBe(true);
	});

	it("supports variadic --project values and stops at the next flag", () => {
		expect(requestedWebKitProject(["--project", "chromium-phone", "webkit-phone"])).toBe(true);
		expect(requestedWebKitProject(["--project", "chromium-phone", "--headed"])).toBe(false);
		expect(requestedWebKitProject(["--project", "chromium-phone"])).toBe(false);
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
