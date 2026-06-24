import { loadRandomCachedExample, showFaults, showResult } from "./cache-ui.js";
import {
	getEffectiveApiKey,
	loadProviderConfig,
	loadStaticData,
	updateProviderInfo,
} from "./data.js";
import { esc, popup, setStatus } from "./dom.js";
import { exportCurrentGraph } from "./export.js";
import {
	combineClientGraphs,
	mergeGraphNode,
	similarNodeCandidates,
} from "./graph-utils.js";
import {
	clearGraph,
	draw,
	fitGraphToView,
	resetGraphView,
	syncGraphUi,
	toggleFaulty,
	updateFaultyToggle,
} from "./graph-view.js";
import { extractBrowser } from "./providers.js";
import { state } from "./state.js";

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

let previewUrl = "";
let rawExamplePaths = null;
const loadedImagePaths = new Set();

function previewFile(file) {
	const preview = document.querySelector("#preview");
	const image = preview.querySelector("img");
	const caption = preview.querySelector("figcaption");
	if (previewUrl) URL.revokeObjectURL(previewUrl);
	previewUrl = "";
	if (!file?.type.startsWith("image/")) {
		preview.classList.add("hidden");
		return;
	}
	previewUrl = URL.createObjectURL(file);
	image.src = previewUrl;
	caption.textContent = `Previewing ${file.name}`;
	preview.classList.remove("hidden");
}

async function ensureStaticData() {
	if (!state.staticCache) await loadStaticData();
	return state.staticCache;
}

async function loadRawExamplePaths() {
	if (!rawExamplePaths) {
		const paths = await (await fetch("static/data/raw/examples.json")).json();
		rawExamplePaths = paths.filter(
			(path) => typeof path === "string" && path.endsWith(".png"),
		);
	}
	return rawExamplePaths;
}

async function loadRandomImage() {
	setStatus("Loading random image...");
	try {
		const paths = await loadRawExamplePaths();
		if (!paths.length) {
			setStatus("No example images available.", "bad");
			return;
		}
		let available = paths.filter((path) => !loadedImagePaths.has(path));
		let restarted = false;
		if (!available.length) {
			loadedImagePaths.clear();
			available = paths;
			restarted = true;
		}
		const path = available[Math.floor(Math.random() * available.length)];
		const response = await fetch(path);
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const blob = await response.blob();
		const name = path.split("/").pop() || "example.png";
		const file = new File([blob], name, {
			type: blob.type || "image/png",
		});
		const transfer = new DataTransfer();
		transfer.items.add(file);
		const input = document.querySelector("#file");
		input.files = transfer.files;
		previewFile(file);
		loadedImagePaths.add(path);
		const verb = restarted
			? "Restarted random image set with"
			: "Loaded random image";
		setStatus(`${verb}: ${name}. Review the preview, then extract.`, "ok");
	} catch (error) {
		setStatus(`Random image failed: ${error.message}`, "bad");
	}
}

async function loadRandomResult() {
	setStatus("Loading random result...");
	try {
		const entry = loadRandomCachedExample(await ensureStaticData());
		if (!entry) setStatus("No cached results available.", "bad");
	} catch (error) {
		setStatus(`Random result failed: ${error.message}`, "bad");
	}
}

async function openSchema(event) {
	event.preventDefault();
	const tab = window.open("", "_blank");
	if (!tab) {
		location.href = event.currentTarget.href;
		return;
	}
	tab.opener = null;
	const rdf = await (await fetch(event.currentTarget.href)).text();
	tab.document.write(
		`<!doctype html><title>Ontology schema</title><style>body{margin:0;background:#f5edd6;color:#1c1410;font:14px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace}header{position:sticky;top:0;padding:14px 18px;background:#eae0c4;border-bottom:1px solid #c4a97a;font:16px/1.4 ui-sans-serif,system-ui,sans-serif}pre{margin:0;padding:18px;white-space:pre-wrap}</style><header>Ming-Qing ceramics ontology schema · RDF/XML</header><pre>${esc(rdf)}</pre>`,
	);
	tab.document.close();
}

function entryLabel(node) {
	const label = node.labels?.zh || node.label || node.id;
	const english =
		node.labels?.en && node.labels.en !== label ? ` / ${node.labels.en}` : "";
	return `${label}${english}`;
}

function nodeEntryRepr(node) {
	const source = node.source ? `, source=${JSON.stringify(node.source)}` : "";
	return `${node.kind || "Resource"}(id=${JSON.stringify(node.id)}, label=${JSON.stringify(entryLabel(node))}${source})`;
}

function closeMergePopper() {
	document.querySelector("#mergePopper")?.remove();
}

function chooseMergeTarget(node, candidates) {
	closeMergePopper();
	setStatus("Similar entry found. Pick merge target, or keep extracted entry.", "ok");
	return new Promise((resolve) => {
		const popper = document.createElement("div");
		popper.id = "mergePopper";
		popper.className = "mergePopper";
		popper.innerHTML = `<div class="mergePopperCard" role="dialog" aria-modal="true" aria-labelledby="mergePopperTitle"><p class="mergeKicker">Similar ontology entry</p><h2 id="mergePopperTitle">Merge extracted node?</h2><p class="muted">One click applies choice. Escape keeps extracted entry separate.</p><div class="mergeEntry"><span>Extracted</span><code>${esc(nodeEntryRepr(node))}</code></div><div class="mergeChoices">${candidates
			.map(
				(candidate, index) =>
					`<button class="mergeChoice" type="button" data-merge-index="${index}"><span>Merge into</span><code>${esc(nodeEntryRepr(candidate))}</code></button>`,
			)
			.join("")}<button class="mergeChoice keep" type="button" data-merge-keep><span>Keep separate</span><code>${esc(nodeEntryRepr(node))}</code></button></div></div>`;
		function finish(target) {
			popper.remove();
			document.removeEventListener("keydown", onKeydown);
			resolve(target);
		}
		function onKeydown(event) {
			if (event.key === "Escape") finish(null);
		}
		document.addEventListener("keydown", onKeydown);
		document.body.append(popper);
		popper.querySelectorAll("[data-merge-index]").forEach((button) => {
			button.onclick = () => finish(candidates[Number(button.dataset.mergeIndex)]);
		});
		popper.querySelector("[data-merge-keep]").onclick = () => finish(null);
		popper.querySelector(".mergeChoice")?.focus();
	});
}

async function confirmSimilarNodeMerges(graph) {
	let mergeCount = 0;
	for (const node of [...(graph.nodes || [])]) {
		if (!(graph.nodes || []).some((item) => item.id === node.id)) continue;
		const candidates = similarNodeCandidates(node, state.currentGraph);
		if (!candidates.length) continue;
		const target = await chooseMergeTarget(node, candidates);
		if (!target) continue;
		mergeGraphNode(graph, node.id, target);
		mergeCount += 1;
	}
	return mergeCount;
}

async function extractWithRetry(
	file,
	provider,
	model,
	apiKey,
	effort,
	maxTokens,
) {
	const retryMax = Math.max(1, Number(state.providerConfig.retry_max || 1));
	const retryDelay = Math.max(0, Number(state.providerConfig.retry_delay || 0));
	let lastError;
	for (let attempt = 1; attempt <= retryMax; attempt += 1) {
		setStatus(
			`Step 2/4 · Calling ${provider} · attempt ${attempt}/${retryMax}`,
			"ok",
		);
		try {
			return await extractBrowser(
				file,
				provider,
				model,
				apiKey,
				effort,
				maxTokens,
			);
		} catch (error) {
			lastError = error;
			if (attempt >= retryMax) break;
			setStatus(
				`Attempt ${attempt}/${retryMax} failed: ${error.message}. Retrying in ${retryDelay}s...`,
				"bad",
			);
			if (retryDelay > 0) await sleep(retryDelay * 1000);
		}
	}
	throw lastError;
}

function applyTheme(theme) {
	document.body.dataset.theme = theme;
	const toggle = document.querySelector("#themeToggle");
	toggle.dataset.theme = theme;
	toggle.textContent = theme === "xuan" ? "宣纸" : "御墨";
	if (state.currentGraph) draw(state.currentGraph);
}

function syncAsideContent(collapsed) {
	document.querySelectorAll("#controlPanel > :not(#asideToggle)").forEach((element) => {
		element.inert = collapsed;
		if (collapsed) element.setAttribute("aria-hidden", "true");
		else element.removeAttribute("aria-hidden");
	});
}

function toggleAside() {
	const collapsed = document.body.classList.toggle("asideCollapsed");
	const button = document.querySelector("#asideToggle");
	const label = collapsed ? "Show controls" : "Hide controls";
	button.setAttribute("aria-expanded", String(!collapsed));
	button.setAttribute("aria-label", label);
	button.setAttribute("title", label);
	button.textContent = "▤";
	syncAsideContent(collapsed);
}


async function runExtraction() {
	const file = document.querySelector("#file").files[0];
	if (!file) {
		setStatus("Choose an image or text file first.", "bad");
		return;
	}
	const provider = document.querySelector("#provider").value;
	const model = document.querySelector("#model").value.trim();
	const effort = document.querySelector("#reasoning").value;
	const maxTokens = Number(
		state.providerConfig.providers[provider]?.max_tokens || 8192,
	);
	const apiKey = getEffectiveApiKey(provider);
	document.querySelector("#faults").classList.add("hidden");
	setStatus("Step 1/4 · Reading selected file...", "ok");
	let data;
	try {
		if (!apiKey) {
			setStatus(
				"Open Live extraction settings and paste a session-only API key first.",
				"bad",
			);
			popup("API key missing", "bad");
			return;
		}
		data = await extractWithRetry(
			file,
			provider,
			model,
			apiKey,
			effort,
			maxTokens,
		);
	} catch (error) {
		setStatus(`All extraction attempts failed: ${error.message}`, "bad");
		return;
	}
	setStatus("Step 3/4 · Validating extraction result...", "ok");
	showResult(data.result || data.parsed || {});
	if (!data.ok) {
		setStatus(
			"Extraction returned issues. Review faults, then show graph if useful.",
			"bad",
		);
		showFaults(
			data.faults || [{ message: data.detail || "unknown error" }],
			data.faulty_graph || { nodes: [], links: [] },
		);
		return;
	}
	setStatus("Step 4/4 · Drawing graph...", "ok");
	const mergeCount = await confirmSimilarNodeMerges(data.graph);
	const graph = state.currentGraph
		? combineClientGraphs([
				{ graph: state.currentGraph },
				{ graph: data.graph },
			])
		: data.graph;
	setStatus(
		`Done. Graph appended from ${provider}${mergeCount ? ` · merged ${mergeCount} similar node${mergeCount === 1 ? "" : "s"}` : ""}.`,
		"ok",
	);
	draw(graph);
}

document.querySelector("#themeToggle").onclick = () => {
	const current = document.body.dataset.theme || "yumo";
	applyTheme(current === "xuan" ? "yumo" : "xuan");
};
applyTheme("xuan");
document.querySelector("#asideToggle").onclick = toggleAside;

document.querySelector("#provider").onchange = updateProviderInfo;
document.querySelector("#apiKey").oninput = () => {
	const name = document.querySelector("#provider").value;
	sessionStorage.setItem(
		`byok:${name}`,
		document.querySelector("#apiKey").value.trim(),
	);
	updateProviderInfo();
};
document.querySelector("#clearGraph").onclick = clearGraph;
document.querySelector("#toggleFaulty").onclick = toggleFaulty;
updateFaultyToggle();
document.querySelector("#lang").onchange = () => {
	if (state.currentGraph) draw(state.currentGraph);
};
document.querySelector("#run").onclick = runExtraction;
document.querySelector("#exampleBtn").onclick = loadRandomImage;
document.querySelector("#emptyRandomExample").onclick = loadRandomImage;
document.querySelector("#resultBtn").onclick = loadRandomResult;
document.querySelector("#emptyRandomResult").onclick = loadRandomResult;
document.querySelector("#fitGraph").onclick = fitGraphToView;
document.querySelector("#resetGraphView").onclick = resetGraphView;
document.querySelector("#schemaLink").onclick = openSchema;
document.querySelector("#file").onchange = (event) =>
	previewFile(event.target.files[0]);
document.querySelectorAll(".exportAction").forEach((button) => {
	button.onclick = () => exportCurrentGraph(button.dataset.export);
});
syncGraphUi();

loadProviderConfig();
