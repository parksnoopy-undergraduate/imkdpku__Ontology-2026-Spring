import { cssVar, esc, setStatus } from "./dom.js";
import { normalizedGraph, visibleGraph } from "./graph-utils.js";
import { state, svg } from "./state.js";

function nodeColor(node) {
	if (node.faulty) return cssVar("--bad");
	if (node.kind === "Artifact") return cssVar("--node-artifact");
	if (node.kind === "Inscription") return cssVar("--node-inscription");
	if (node.kind === "Resource") return cssVar("--node-resource");
	return cssVar("--node-other");
}

export function labelFor(node) {
	const lang = document.querySelector("#lang").value;
	return String(node.labels?.[lang] || node.label || node.id);
}

function relLabelFor(link) {
	const lang = document.querySelector("#lang").value;
	return link.relLabels?.[lang] || link.rel || "";
}

function uiText(key) {
	const lang = document.querySelector("#lang").value;
	const text = {
		zh: {
			hierarchy: "本体层级",
			help: "悬停类别、条目或图例可预览高亮；点击可锚定。点击图谱空白清除选择。",
		},
		en: {
			hierarchy: "Ontology hierarchy",
			help: "Hover classes, items, or legend chips to preview highlights. Click to anchor. Click blank graph space to clear selection.",
		},
		id: {
			hierarchy: "ontology_hierarchy",
			help: "hover_class_item_legend_preview click_anchor click_blank_clear_selection",
		},
	};
	return (text[lang] || text.zh)[key];
}

function kindLabel(kind) {
	const lang = document.querySelector("#lang").value;
	const labels = {
		Artifact: { zh: "器物", en: "Artifact", id: "Artifact" },
		Resource: { zh: "资源", en: "Resource", id: "Resource" },
		Inscription: { zh: "款识", en: "Inscription", id: "Inscription" },
		Clay: { zh: "胎土", en: "Clay", id: "Clay" },
		Collection: { zh: "收藏", en: "Collection", id: "Collection" },
		DecorationTechnique: {
			zh: "装饰技法",
			en: "Decoration technique",
			id: "DecorationTechnique",
		},
		Dynasty: { zh: "朝代", en: "Dynasty", id: "Dynasty" },
		ReignMark: { zh: "年款", en: "Reign mark", id: "ReignMark" },
		GlazeColor: { zh: "釉色", en: "Glaze color", id: "GlazeColor" },
		Shape: { zh: "器形", en: "Shape", id: "Shape" },
		Kiln: { zh: "窑口", en: "Kiln", id: "Kiln" },
		Maker: { zh: "制作者", en: "Maker", id: "Maker" },
		Motif: { zh: "纹饰", en: "Motif", id: "Motif" },
		ReignPeriod: { zh: "年号", en: "Reign period", id: "ReignPeriod" },
	};
	return labels[kind]?.[lang] || kind;
}

function graphHasContent() {
	return Boolean(state.currentGraph?.nodes?.length);
}

function graphHasFaults() {
	return Boolean(
		state.currentGraph?.nodes?.some((node) => node.faulty) ||
			state.currentGraph?.links?.some((link) => link.faulty),
	);
}

export function syncGraphUi() {
	const hasGraph = graphHasContent();
	const hasFaults = graphHasFaults();
	document.querySelector("#emptyState")?.classList.toggle("hidden", hasGraph);
	document.querySelector("#graphToolbar")?.classList.toggle("hidden", !hasGraph);
	document.querySelector("#graphLegend")?.classList.toggle("hidden", !hasGraph);
	const clearButton = document.querySelector("#clearGraph");
	if (clearButton) clearButton.disabled = !hasGraph;
	const faultyButton = document.querySelector("#toggleFaulty");
	if (faultyButton) faultyButton.disabled = !hasFaults;
	const exportMenu = document.querySelector("#exportMenu");
	if (exportMenu) {
		exportMenu.classList.toggle("isDisabled", !hasGraph);
		if (!hasGraph) exportMenu.open = false;
	}
	document
		.querySelectorAll(".exportAction")
		.forEach((button) => (button.disabled = !hasGraph));
	if (!hasGraph) document.querySelector("#nodeDetails")?.classList.add("hidden");
}

export function updateFaultyToggle() {
	const button = document.querySelector("#toggleFaulty");
	if (!button) return;
	const hasFaults = graphHasFaults();
	button.textContent = !hasFaults
		? "No faulty items"
		: state.showFaulty
			? "Hide faulty items"
			: "Show faulty items";
	button.classList.toggle("bad", hasFaults && !state.showFaulty);
	button.disabled = !hasFaults;
}

export function toggleFaulty() {
	state.showFaulty = !state.showFaulty;
	updateFaultyToggle();
	syncGraphUi();
	if (state.currentGraph) draw(state.currentGraph);
}

export function clearGraph() {
	if (state.sim) state.sim.stop();
	state.currentGraph = null;
	state.graphRoot = null;
	state.graphZoom = null;
	state.loadedCacheKeys.clear();
	svg.selectAll("*").remove();
	d3.select("#tip").remove();
	document.querySelector("#hierarchy").classList.add("hidden");
	document.querySelector("#nodeDetails")?.classList.add("hidden");
	state.selectedNodeId = null;
	updateFaultyToggle();
	syncGraphUi();
	setStatus("Graph cleared. Load a random image, load a random result, or upload a new file.", "ok");
}

export function resetGraphView() {
	if (!state.graphZoom) return;
	svg.transition().duration(240).call(state.graphZoom.transform, d3.zoomIdentity);
}

export function fitGraphToView() {
	if (!state.graphZoom || !state.graphRoot) return;
	const root = state.graphRoot.node();
	if (!root) return;
	let box;
	try {
		box = root.getBBox();
	} catch (_error) {
		resetGraphView();
		return;
	}
	if (!box.width || !box.height) {
		resetGraphView();
		return;
	}
	const width = svg.node().clientWidth;
	const height = svg.node().clientHeight;
	const scale = Math.min(
		2.4,
		Math.max(0.25, 0.86 / Math.max(box.width / width, box.height / height)),
	);
	const transform = d3.zoomIdentity
		.translate(
			width / 2 - scale * (box.x + box.width / 2),
			height / 2 - scale * (box.y + box.height / 2),
		)
		.scale(scale);
	svg.transition().duration(320).call(state.graphZoom.transform, transform);
}

export function draw(graph) {
	state.currentGraph = normalizedGraph(graph);
	state.selectedNodeId = null;
	const data = visibleGraph(state.currentGraph);
	updateFaultyToggle();
	syncGraphUi();
	svg.selectAll("*").remove();
	d3.select("#tip").remove();
	if (state.sim) state.sim.stop();
	const width = svg.node().clientWidth;
	const height = svg.node().clientHeight;
	svg.attr("viewBox", [0, 0, width, height]);
	const tip = d3
		.select("main")
		.append("div")
		.attr("id", "tip")
		.attr("class", "tooltip hidden");
	svg
		.append("defs")
		.append("marker")
		.attr("id", "arrow")
		.attr("viewBox", "0 -5 10 10")
		.attr("refX", 20)
		.attr("refY", 0)
		.attr("markerWidth", 7)
		.attr("markerHeight", 7)
		.attr("orient", "auto")
		.append("path")
		.attr("d", "M0,-5L10,0L0,5")
		.attr("fill", cssVar("--muted"));
	const root = svg.append("g");
	const zoom = d3
		.zoom()
		.scaleExtent([0.2, 4])
		.on("zoom", (event) => root.attr("transform", event.transform));
	state.graphRoot = root;
	state.graphZoom = zoom;
	svg
		.call(zoom)
		.on("dblclick.zoom", null)
		.on("click", (event) => {
			if (event.target === event.currentTarget) resetFocus();
		})
		.on("dblclick", () => resetFocus());
	state.sim = d3
		.forceSimulation(data.nodes)
		.force(
			"link",
			d3
				.forceLink(data.links)
				.id((node) => node.id)
				.distance(130),
		)
		.force("charge", d3.forceManyBody().strength(-380))
		.force("center", d3.forceCenter(width / 2, height / 2))
		.force("collide", d3.forceCollide(34));
	const links = root
		.append("g")
		.selectAll("line")
		.data(data.links)
		.join("line")
		.attr("class", (link) => `link ${link.faulty ? "bad" : ""}`)
		.attr("marker-end", "url(#arrow)");
	const rels = root
		.append("g")
		.selectAll("text")
		.data(data.links)
		.join("text")
		.attr("class", "rel")
		.text((link) => relLabelFor(link));
	const nodes = root
		.append("g")
		.selectAll("g")
		.data(data.nodes)
		.join("g")
		.attr("class", "node")
		.on("mouseover", (_event, node) =>
			tip
				.classed("hidden", false)
				.html(
					`<b>${esc(labelFor(node))}</b><br>${esc(node.kind)}<br><span class="muted">${esc(node.id)}</span>`,
				),
		)
		.on("mouseout", () => tip.classed("hidden", true))
		.on("click", (event, node) => {
			event.stopPropagation();
			focusNode(node);
		})
		.call(
			d3
				.drag()
				.on("start", (event, node) => {
					if (!event.active) state.sim.alphaTarget(0.3).restart();
					node.fx = node.x;
					node.fy = node.y;
				})
				.on("drag", (event, node) => {
					node.fx = event.x;
					node.fy = event.y;
				})
				.on("end", (event, node) => {
					if (!event.active) state.sim.alphaTarget(0);
					node.fx = null;
					node.fy = null;
				}),
		);
	nodes
		.append("circle")
		.attr("r", (node) => (node.kind === "Artifact" ? 16 : 10))
		.attr("fill", nodeColor);
	nodes.append("text").attr("x", 14).attr("y", 4).text(labelFor);

	let anchor = null;

	function sourceId(link) {
		return link.source.id || link.source;
	}

	function targetId(link) {
		return link.target.id || link.target;
	}

	function idsForAnchor(target) {
		if (!target) return null;
		if (target.type === "node") return new Set([target.nodeId]);
		if (target.type === "kind") {
			return new Set(
				data.nodes
					.filter((node) => node.kind === target.kind)
					.map((node) => node.id),
			);
		}
		if (target.type === "faulty") {
			return new Set(
				data.nodes.filter((node) => node.faulty).map((node) => node.id),
			);
		}
		return null;
	}

	function anchorLabel(target) {
		if (!target) return "";
		if (target.type === "node") {
			const node = data.nodes.find((item) => item.id === target.nodeId);
			return node ? labelFor(node) : target.nodeId;
		}
		if (target.type === "kind") return kindLabel(target.kind);
		if (target.type === "faulty") return "Issue";
		return "";
	}

	function clearActiveControls() {
		document
			.querySelectorAll(".hierarchyKind, .hierarchyItem, #graphLegend span")
			.forEach((element) => element.classList.remove("active"));
	}

	function markActiveTarget(target, activeElement = null) {
		clearActiveControls();
		if (activeElement) {
			activeElement.classList.add("active");
			return;
		}
		if (!target) return;
		if (target.type === "node") {
			document
				.querySelector(`.hierarchyItem[data-node-id="${CSS.escape(target.nodeId)}"]`)
				?.classList.add("active");
			return;
		}
		if (target.type === "kind") {
			document
				.querySelector(`.hierarchyKind[data-kind="${CSS.escape(target.kind)}"]`)
				?.classList.add("active");
			document
				.querySelector(`#graphLegend span[data-kind="${CSS.escape(target.kind)}"]`)
				?.classList.add("active");
			return;
		}
		if (target.type === "faulty") {
			document
				.querySelector("#graphLegend span[data-faulty='true']")
				?.classList.add("active");
		}
	}

	function applyNodeSet(ids) {
		const hasIds = Boolean(ids?.size);
		nodes.style("opacity", (node) => (!hasIds || ids.has(node.id) ? 1 : 0.12));
		links.style("opacity", (link) => {
			if (!hasIds) return 1;
			const source = sourceId(link);
			const target = targetId(link);
			if (ids.has(source) && ids.has(target)) return 1;
			if (ids.has(source) || ids.has(target)) return 0.35;
			return 0.06;
		});
		rels.style("opacity", (link) => {
			if (!hasIds) return 1;
			const source = sourceId(link);
			const target = targetId(link);
			if (ids.has(source) && ids.has(target)) return 1;
			if (ids.has(source) || ids.has(target)) return 0.45;
			return 0.05;
		});
	}

	function clearGraphFocus() {
		applyNodeSet(null);
		clearActiveControls();
	}

	function previewAnchor(target, activeElement) {
		applyNodeSet(idsForAnchor(target));
		markActiveTarget(target, activeElement);
	}

	function applyAnchoredTarget(target, silent = false) {
		const ids = idsForAnchor(target);
		if (!ids?.size) {
			if (!silent) setStatus(`No ${anchorLabel(target)} nodes in current graph.`, "bad");
			return;
		}
		state.selectedNodeId = null;
		applyNodeSet(ids);
		markActiveTarget(target);
		document.querySelector("#nodeDetails")?.classList.add("hidden");
		if (!silent) {
			setStatus(
				`Anchored ${anchorLabel(target)} · ${ids.size} node${ids.size === 1 ? "" : "s"}. Click blank graph space to clear.`,
				"ok",
			);
		}
	}

	function restoreAnchor() {
		if (!anchor) {
			clearGraphFocus();
			return;
		}
		if (anchor.type === "node") {
			const node = data.nodes.find((item) => item.id === anchor.nodeId);
			if (node) focusNode(node, { silent: true });
			return;
		}
		applyAnchoredTarget(anchor, true);
	}

	function commitAnchor(target) {
		if (!target) return;
		if (target.type === "node") {
			const node = data.nodes.find((item) => item.id === target.nodeId);
			if (node) focusNode(node);
			return;
		}
		const ids = idsForAnchor(target);
		if (!ids?.size) {
			setStatus(`No ${anchorLabel(target)} nodes in current graph.`, "bad");
			restoreAnchor();
			return;
		}
		anchor = target;
		applyAnchoredTarget(target);
	}

	function bindHoverAnchor(element, targetFactory) {
		const preview = () => {
			const target = targetFactory();
			if (target) previewAnchor(target, element);
		};
		const commit = (event) => {
			event.preventDefault();
			event.stopPropagation();
			commitAnchor(targetFactory());
		};
		element.onmouseenter = preview;
		element.onfocus = preview;
		element.onmouseleave = restoreAnchor;
		element.onblur = restoreAnchor;
		element.onclick = commit;
		element.onkeydown = (event) => {
			if (event.key === "Enter" || event.key === " ") commit(event);
		};
	}

	function bindLegendControls() {
		document.querySelectorAll("#graphLegend span").forEach((span) => {
			bindHoverAnchor(span, () =>
				span.dataset.faulty
					? { type: "faulty" }
					: { type: "kind", kind: span.dataset.kind },
			);
		});
	}

	function renderNodeDetails(node, near) {
		const panel = document.querySelector("#nodeDetails");
		if (!panel) return;
		const related = data.links
			.filter((link) => {
				const source = link.source.id || link.source;
				const target = link.target.id || link.target;
				return source === node.id || target === node.id;
			})
			.slice(0, 12)
			.map((link) => {
				const source = link.source.id || link.source;
				const target = link.target.id || link.target;
				const otherId = source === node.id ? target : source;
				const other = data.nodes.find((item) => item.id === otherId);
				const arrow = source === node.id ? "→" : "←";
				return `<button class="detailRelation" type="button" data-node-id="${esc(otherId)}"><b>${esc(relLabelFor(link))} ${arrow}</b><span>${esc(other ? labelFor(other) : otherId)}</span></button>`;
			})
			.join("");
		panel.classList.remove("hidden");
		panel.innerHTML = `<p class="eyebrow">Selected node</p><h2>${esc(labelFor(node))}</h2><div class="detailMeta"><span class="badge">${esc(kindLabel(node.kind))}</span>${node.faulty ? '<span class="badge bad">Issue</span>' : ""}<span class="badge">${near.size - 1} neighbors</span></div><p class="muted">${esc(node.id)}</p>${related || '<p class="muted">No visible relations for this node.</p>'}`;
		panel.querySelectorAll(".detailRelation").forEach((button) => {
			button.onclick = () => {
				const target = data.nodes.find(
					(item) => item.id === button.dataset.nodeId,
				);
				if (target) focusNode(target);
			};
		});
	}

	function resetFocus() {
		const hadAnchor = Boolean(anchor);
		anchor = null;
		state.selectedNodeId = null;
		clearGraphFocus();
		tip.classed("hidden", true);
		document.querySelector("#nodeDetails")?.classList.add("hidden");
		if (hadAnchor) setStatus("Anchor cleared.", "ok");
	}

	function focusNode(node, options = {}) {
		if (!node) return;
		anchor = { type: "node", nodeId: node.id };
		state.selectedNodeId = node.id;
		const near = new Set([node.id]);
		data.links.forEach((link) => {
			const source = sourceId(link);
			const target = targetId(link);
			if (source === node.id) near.add(target);
			if (target === node.id) near.add(source);
		});
		nodes.style("opacity", (item) => (near.has(item.id) ? 1 : 0.12));
		links.style("opacity", (link) =>
			near.has(sourceId(link)) && near.has(targetId(link)) ? 1 : 0.08,
		);
		rels.style("opacity", (link) =>
			near.has(sourceId(link)) && near.has(targetId(link)) ? 1 : 0.08,
		);
		markActiveTarget(anchor);
		if (!options.silent) {
			setStatus(`Anchored ${labelFor(node)} · ${near.size - 1} neighbors`, "ok");
		}
		renderNodeDetails(node, near);
	}

	function renderHierarchy() {
		const panel = document.querySelector("#hierarchy");
		const groups = data.nodes.reduce((acc, node) => {
			acc[node.kind] = acc[node.kind] || [];
			acc[node.kind].push(node);
			return acc;
		}, {});
		const kindOrder = ["Artifact", "Resource", "Inscription"];
		const orderedKinds = kindOrder
			.filter((kind) => groups[kind])
			.concat(
				Object.keys(groups)
					.filter((kind) => !kindOrder.includes(kind))
					.sort(),
			);
		panel.classList.toggle("isCollapsed", state.hierarchyCollapsed);
		panel.classList.remove("hidden");
		panel.innerHTML = `<div class="hierarchyHeader"><div><div class="hierarchyTitle">${esc(uiText("hierarchy"))}</div><div class="muted hierarchyHelp">${esc(uiText("help"))}</div></div><button id="hierarchyToggle" class="panelToggle" type="button" aria-expanded="${String(!state.hierarchyCollapsed)}">${state.hierarchyCollapsed ? "Expand" : "Collapse"}</button></div><div class="hierarchyBody">${orderedKinds
			.map(
				(kind) =>
					`<div class="hierarchyGroup"><button class="hierarchyKind" type="button" data-kind="${esc(kind)}">${esc(kindLabel(kind))} (${groups[kind].length})</button><div class="hierarchyItems">${groups[
						kind
					]
						.sort((a, b) => labelFor(a).localeCompare(labelFor(b), "zh"))
						.map(
							(node) =>
								`<button class="hierarchyItem" type="button" data-node-id="${esc(node.id)}">${esc(labelFor(node))}</button>`,
						)
						.join("")}</div></div>`,
			)
			.join("")}</div>`;
		panel.querySelector("#hierarchyToggle").onclick = () => {
			state.hierarchyCollapsed = !state.hierarchyCollapsed;
			renderHierarchy();
		};
		panel.querySelectorAll(".hierarchyKind").forEach((button) => {
			bindHoverAnchor(button, () => ({
				type: "kind",
				kind: button.dataset.kind,
			}));
		});
		panel.querySelectorAll(".hierarchyItem").forEach((button) => {
			bindHoverAnchor(button, () => ({
				type: "node",
				nodeId: button.dataset.nodeId,
			}));
		});
	}

	renderHierarchy();
	bindLegendControls();
	syncGraphUi();
	state.sim.on("tick", () => {
		links
			.attr("x1", (link) => link.source.x)
			.attr("y1", (link) => link.source.y)
			.attr("x2", (link) => link.target.x)
			.attr("y2", (link) => link.target.y);
		rels
			.attr("x", (link) => (link.source.x + link.target.x) / 2)
			.attr("y", (link) => (link.source.y + link.target.y) / 2);
		nodes.attr("transform", (node) => `translate(${node.x},${node.y})`);
	});
}
