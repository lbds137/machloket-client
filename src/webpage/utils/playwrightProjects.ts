// Node-safe helper for playwright.config.ts: decides whether CLI args request the webkit-phone
// project so bare `npx playwright test <spec>` keeps running Chromium only.
const WEBKIT_PROJECT = "webkit-phone";

function matchesProjectPattern(project: string, rawPattern: string): boolean {
	const pattern = rawPattern.trim().toLowerCase();
	if (!pattern) return false;
	const target = project.toLowerCase();
	if (!pattern.includes("*") && !pattern.includes("?")) {
		return target === pattern || (pattern.startsWith("webkit") && target.startsWith(pattern));
	}
	const escaped = pattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*+/g, ".*")
		.replaceAll("?", ".");
	return new RegExp(`^${escaped}$`).test(target);
}

export function requestedWebKitProject(argv: readonly string[]): boolean {
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const values: string[] = [];
		if (arg === "--project") {
			// Playwright accepts variadic values after `--project` until the next flag.
			while (i + 1 < argv.length && !argv[i + 1].startsWith("-")) {
				values.push(argv[++i]);
			}
		} else if (arg.startsWith("--project=")) {
			values.push(arg.slice("--project=".length));
		}
		for (const value of values) {
			if (value.split(",").some((p) => matchesProjectPattern(WEBKIT_PROJECT, p))) {
				return true;
			}
		}
	}
	return false;
}
