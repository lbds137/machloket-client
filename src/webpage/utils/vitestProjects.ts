// Vitest browser project split (vite.config.js). Node-safe: touches no DOM.
//
// Tests that register the root-scoped `/service.js` service worker intercept every same-origin
// fetch across the Vitest origin, including sibling test iframes (`/?sessionId=...`). Running
// them in a later, single-worker group keeps sibling unit files from receiving cached HTML
// with a stale Vitest session id (TASK-374) and keeps sibling fetches and concurrent SW
// unregistrations from contending with service-worker tests (TASK-71).

// Add any new test file that registers `/service.js` to this list so it runs isolated in the
// single-worker `service-worker` project instead of intercepting sibling test iframes.
export const SERVICE_WORKER_TEST_FILES = [
	"**/service.test.ts",
	"**/notificationHandler.test.ts",
] as const;

export function buildTestProjects(defaultExclude: readonly string[]) {
	return [
		{
			extends: true as const,
			test: {
				name: "unit",
				include: ["**/*.test.ts"],
				exclude: [...defaultExclude, ...SERVICE_WORKER_TEST_FILES],
				sequence: {groupOrder: 0},
			},
		},
		{
			extends: true as const,
			test: {
				name: "service-worker",
				include: [...SERVICE_WORKER_TEST_FILES],
				exclude: [...defaultExclude],
				fileParallelism: false,
				maxWorkers: 1,
				sequence: {groupOrder: 1},
			},
		},
	];
}
