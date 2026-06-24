import { loadStaticData } from "./data.js";
import { graphFromResult, parseJsonObject } from "./graph-utils.js";
import { state } from "./state.js";

function extractionPrompt() {
	const objectProperties = (state.staticSchema?.object_properties || [])
		.map(
			(property) =>
				`- ${property.name}: ${property.domain} -> ${property.range}`,
		)
		.join("\n");
	const datatypeProperties = (state.staticSchema?.datatype_properties || [])
		.map(
			(property) =>
				`- ${property.name}: ${property.domain} -> ${property.range}`,
		)
		.join("\n");
	return `Extract one Ming-Qing court ceramics catalog entry as strict JSON. Return JSON only. Shape: {"artifact":{"label":"...","attributes":{},"triples":[["relation","value"]]},"inscriptions":[]}.
Allowed object properties:\n${objectProperties}\nAllowed datatype properties:\n${datatypeProperties}\nInscription rule: do not put hasInscription in artifact.triples. Put inscriptions only in the top-level inscriptions array, with inscriptionText as the literal content. The graph will create Artifact -> hasInscription -> Inscription N -> inscriptionText -> content.
Must obey proper language and value, not only JSON structure:
- artifact.label must be a natural Chinese object name copied or normalized from the page, not English, not pinyin, not an ontology class ID.
- triples values for visible catalog text must keep the source Chinese wording when Chinese is present.
- Use ontology IDs only for relation keys and controlled vocabulary values that exactly match the schema.
- If both Chinese and English are visible, prefer Chinese labels/values for display fields.
Do not invent keys outside this shape.`;
}

function openRouterReasoning(effort) {
	if (effort === "none") return {};
	return {
		reasoning: {
			effort: effort === "max" ? "xhigh" : effort,
			exclude: true,
		},
	};
}

function anthropicReasoning(effort) {
	if (effort === "none") return {};
	return {
		thinking: { type: "adaptive" },
		output_config: { effort: effort === "max" ? "max" : effort },
	};
}

function fileToDataUrl(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

function fileToText(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsText(file);
	});
}

function isTextFile(file) {
	return file.type.startsWith("text/") || /\.(txt|md)$/i.test(file.name);
}

async function callOpenRouterBrowser(file, model, apiKey, effort, maxTokens) {
	const content = [{ type: "text", text: extractionPrompt() }];
	if (isTextFile(file)) {
		content.push({ type: "text", text: await fileToText(file) });
	} else {
		content.push({
			type: "image_url",
			image_url: { url: await fileToDataUrl(file) },
		});
	}
	const response = await fetch(
		"https://openrouter.ai/api/v1/chat/completions",
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
				"HTTP-Referer": location.href,
				"X-Title": "Ceramics Ontology CSR",
			},
			body: JSON.stringify({
				model,
				messages: [{ role: "user", content }],
				max_tokens: maxTokens,
				...openRouterReasoning(effort),
			}),
		},
	);
	const data = await response.json().catch(() => ({}));
	if (!response.ok)
		throw new Error(data.error?.message || data.detail || response.statusText);
	return data.choices?.[0]?.message?.content || "";
}

async function callAnthropicBrowser(file, model, apiKey, effort, maxTokens) {
	const content = [{ type: "text", text: extractionPrompt() }];
	if (isTextFile(file)) {
		content.push({ type: "text", text: await fileToText(file) });
	} else {
		const dataUrl = await fileToDataUrl(file);
		const [meta, data] = dataUrl.split(",");
		content.push({
			type: "image",
			source: {
				type: "base64",
				media_type:
					meta.match(/^data:(.*);base64$/)?.[1] || file.type || "image/png",
				data,
			},
		});
	}
	const response = await fetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		headers: {
			"x-api-key": apiKey,
			"anthropic-version": "2023-06-01",
			"content-type": "application/json",
		},
		body: JSON.stringify({
			model,
			max_tokens: maxTokens,
			messages: [{ role: "user", content }],
			...anthropicReasoning(effort),
		}),
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok)
		throw new Error(data.error?.message || data.detail || response.statusText);
	return (data.content || []).map((part) => part.text || "").join("\n");
}

export async function extractBrowser(
	file,
	provider,
	model,
	apiKey,
	effort,
	maxTokens,
	onProgress,
) {
	onProgress?.("schema");
	if (!state.staticSchema) await loadStaticData();
	onProgress?.("provider");
	const raw =
		provider === "anthropic"
			? await callAnthropicBrowser(file, model, apiKey, effort, maxTokens)
			: await callOpenRouterBrowser(file, model, apiKey, effort, maxTokens);
	onProgress?.("parse");
	const result = parseJsonObject(raw);
	onProgress?.("graph");
	return {
		ok: true,
		result,
		graph: graphFromResult(
			result,
			`${file.name}_${file.size}_${file.lastModified}`,
		),
		cache_hit: false,
		raw_model_text: raw,
	};
}
