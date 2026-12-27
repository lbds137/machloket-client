/** True when the build targets a single hosted instance (`MACHLOKET_DEFAULT_INSTANCE_URL`). */
export const hostedBuild = {
	isHosted: (): boolean => __HOSTED_BUILD__,
};
