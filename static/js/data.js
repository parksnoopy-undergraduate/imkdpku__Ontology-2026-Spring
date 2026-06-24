import { setStatus } from "./dom.js";
import { schemaIndex } from "./graph-utils.js";
import { state } from "./state.js";

function parseScalar(value) {
	const trimmed = value.trim();
	if (trimmed === "true") return true;
	if (trimmed === "false") return false;
	if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
	const quoted = trimmed.match(/^"(.*)"$/);
	return quoted ? quoted[1] : trimmed;
}

function parseToml(text) {
	const data = {};
	let section = data;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.replace(/#.*/, "").trim();
		if (!line) continue;
		const header = line.match(/^\[(.+)]$/);
		if (header) {
			section = data[header[1]] = data[header[1]] || {};
			continue;
		}
		const pair = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
		if (pair) section[pair[1]] = parseScalar(pair[2]);
	}
	return data;
}

function providerDisplayName(name) {
	return name === "anthropic" ? "Anthropic" : "OpenRouter";
}

function providerKeyStatus(name) {
	const typed = document.querySelector("#apiKey")?.value.trim();
	const label = providerDisplayName(name);
	if (typed) return `${label} API key: using session override`;
	const provider = state.providerConfig.providers[name] || {};
	return provider.api_key
		? `${label} API key: using config.toml key (hidden)`
		: `${label} API key: missing`;
}

export function getEffectiveApiKey(name) {
	const typed = document.querySelector("#apiKey")?.value.trim();
	if (typed) return typed;
	return state.providerConfig.providers[name]?.api_key || "";
}

export function updateProviderInfo() {
	const name = document.querySelector("#provider").value;
	const provider = state.providerConfig.providers[name] || {};
	const stored = sessionStorage.getItem(`byok:${name}`) || "";
	const input = document.querySelector("#apiKey");
	input.value = stored;
	input.placeholder = provider.api_key
		? "Using config.toml key (hidden)"
		: "Paste session-only API key";
	document.querySelector("#providerInfo").textContent = providerKeyStatus(name);
	document.querySelector("#providerInfo").className =
		`muted ${stored || provider.api_key ? "ok" : "bad"}`;
	document.querySelector("#model").value = provider.model || "";
}

export async function loadStaticData() {
	state.staticSchema = await (await fetch("static/data/schema.json")).json();
	state.schemaIdx = schemaIndex(state.staticSchema);
	try {
		state.staticCache = await (await fetch("static/data/cache.json")).json();
	} catch (_error) {
		state.staticCache = {
			cache_dir: "static/data/cache.json",
			entries: [],
			graph: { nodes: [], links: [] },
		};
	}
}

export async function loadProviderConfig() {
	state.providerConfig = {
		provider: "openrouter",
		retry_max: 3,
		retry_delay: 1,
		providers: {
			openrouter: {
				model: "moonshotai/kimi-k2.6:free",
				api_key: "",
			},
			anthropic: {
				model: "claude-sonnet-4-6",
				api_key: "",
			},
		},
	};
	try {
		const config = parseToml(await (await fetch("config.toml")).text());
		state.providerConfig.provider =
			config.provider?.name || state.providerConfig.provider;
		state.providerConfig.retry_max = Math.max(
			1,
			Number(config.provider?.retry_max || state.providerConfig.retry_max),
		);
		state.providerConfig.retry_delay = Math.max(
			0,
			Number(config.provider?.retry_delay || state.providerConfig.retry_delay),
		);
		for (const name of ["openrouter", "anthropic"]) {
			state.providerConfig.providers[name] = {
				...state.providerConfig.providers[name],
				...(config[name] || {}),
			};
		}
	} catch (_error) {
		setStatus("config.toml unavailable; using built-in defaults.", "bad");
	}
	try {
		await loadStaticData();
	} catch (error) {
		setStatus(`Static data unavailable: ${error.message}`, "bad");
	}
	document.querySelector("#provider").value =
		state.providerConfig.provider || "openrouter";
	updateProviderInfo();
	setStatus(
		`Ready. ${state.providerConfig.retry_max} extract attempt${state.providerConfig.retry_max === 1 ? "" : "s"} configured.`,
		"ok",
	);
}
