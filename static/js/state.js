export const svg = d3.select("#graph");

export const state = {
	sim: null,
	providerConfig: {
		provider: "openrouter",
		retry_max: 3,
		retry_delay: 1,
		providers: {},
	},
	staticSchema: null,
	staticCache: null,
	schemaIdx: null,
	currentGraph: null,
	selectedNodeId: null,
	showFaulty: false,
	loadedCacheKeys: new Set(),
	graphZoom: null,
	graphRoot: null,
	hierarchyCollapsed: false,
};
