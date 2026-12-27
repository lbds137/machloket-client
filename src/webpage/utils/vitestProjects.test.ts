import {describe, expect, it} from "vitest";
import {buildTestProjects, SERVICE_WORKER_TEST_FILES} from "./vitestProjects";

describe("buildTestProjects (TASK-71, TASK-374)", () => {
	it("splits service-worker tests into a later single-worker project", () => {
		const defaults = ["**/node_modules/**", "**/.git/**"];
		const snapshot = [...defaults];
		const projects = buildTestProjects(defaults);

		expect(defaults).toEqual(snapshot);
		expect(projects).toHaveLength(2);

		const [unit, sw] = projects;
		expect(unit.extends).toBe(true);
		expect(sw.extends).toBe(true);
		expect(unit.test.name).toBe("unit");
		expect(sw.test.name).toBe("service-worker");

		expect(unit.test.include).toEqual(["**/*.test.ts"]);
		expect(unit.test.exclude).toEqual([...defaults, ...SERVICE_WORKER_TEST_FILES]);
		expect(sw.test.include).toEqual([...SERVICE_WORKER_TEST_FILES]);
		expect(sw.test.exclude).toEqual(defaults);
		expect(SERVICE_WORKER_TEST_FILES).toContain("**/service.test.ts");
		expect(SERVICE_WORKER_TEST_FILES).toContain("**/notificationHandler.test.ts");

		expect(sw.test.fileParallelism).toBe(false);
		expect(sw.test.maxWorkers).toBe(1);
		expect(unit.test.sequence.groupOrder).toBeLessThan(sw.test.sequence.groupOrder);
	});
});
