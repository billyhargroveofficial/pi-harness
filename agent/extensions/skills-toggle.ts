import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

function settingsPath(): string {
	return join(getAgentDir(), "settings.json");
}

function readSettings(): Record<string, any> {
	try {
		return JSON.parse(readFileSync(settingsPath(), "utf8"));
	} catch {
		return {};
	}
}

function writeSettings(data: Record<string, any>): void {
	writeFileSync(settingsPath(), `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function getSkillsPolicy(): { blockedAll: boolean; allowedNames: Set<string> } {
	const raw = readSettings().skills;
	const entries = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
	const blockedAll = entries.includes("!*");
	const allowedNames = new Set<string>();
	for (const entry of entries) {
		if (!entry.startsWith("+")) continue;
		const clean = entry.slice(1).replace(/\/+$/, "");
		const base = basename(clean);
		allowedNames.add(base === "SKILL.md" ? basename(dirname(clean)) : base);
	}
	return { blockedAll, allowedNames };
}

function hasCliSkillFlag(): boolean {
	return process.argv.some((arg) => arg === "--skill" || arg.startsWith("--skill="));
}

function resolveUserSkillPath(name: string): string | undefined {
	const candidates = [
		join(homedir(), ".agents", "skills", name),
		join(getAgentDir(), "skills", name),
	];
	return candidates.find((dir) => existsSync(join(dir, "SKILL.md")));
}

export default function (pi: ExtensionAPI) {
	pi.on("before_agent_start", (event) => {
		if (hasCliSkillFlag()) return;
		const { blockedAll, allowedNames } = getSkillsPolicy();
		if (!blockedAll) return;
		const opts = event.systemPromptOptions;
		if (!opts || !Array.isArray(opts.skills) || opts.skills.length === 0) return;
		if (allowedNames.size === 0) {
			opts.skills.length = 0;
			return;
		}
		const kept = opts.skills.filter((s) => allowedNames.has(s.name));
		opts.skills.length = 0;
		opts.skills.push(...kept);
	});

	pi.registerCommand("skills", {
		description: "Toggle skills in system prompt: /skills [off|on|status|<name...>]",
		handler: async (args, ctx) => {
			const tokens = args.trim().split(/\s+/).filter(Boolean);
			const cmd = (tokens[0] ?? "status").toLowerCase();

			if (cmd === "status") {
				const { blockedAll, allowedNames } = getSkillsPolicy();
				if (!blockedAll) {
					ctx.ui.notify("Skills: ON (all discovered user & project skills enabled)", "info");
				} else if (allowedNames.size > 0) {
					ctx.ui.notify(`Skills: ONLY [${[...allowedNames].join(", ")}]`, "info");
				} else {
					ctx.ui.notify("Skills: OFF (0 skills injected into prompt)", "info");
				}
				return;
			}

			if (cmd === "off") {
				const s = readSettings();
				s.skills = ["!*"];
				writeSettings(s);
				ctx.ui.notify("Skills disabled (reloading)...", "info");
				await ctx.reload();
				return;
			}

			if (cmd === "on") {
				const s = readSettings();
				s.skills = [];
				writeSettings(s);
				ctx.ui.notify("Skills enabled (reloading)...", "info");
				await ctx.reload();
				return;
			}

			const names = cmd === "only" ? tokens.slice(1) : tokens;
			if (names.length === 0) {
				ctx.ui.notify("Usage: /skills [off|on|status|<skill-name...>]", "error");
				return;
			}

			const entries = ["!*"];
			const missing: string[] = [];
			for (const name of names) {
				const found = resolveUserSkillPath(name);
				if (found) entries.push(`+${found}`);
				else {
					// Still record +<name> so project-level .agents/skills/<name> can pass through before_agent_start
					entries.push(`+${name}`);
					missing.push(name);
				}
			}
			const s = readSettings();
			s.skills = entries;
			writeSettings(s);
			const note = missing.length ? ` (not in ~/.agents/skills: ${missing.join(", ")}; kept if project skill)` : "";
			ctx.ui.notify(`Skills enabled: ${names.join(", ")}${note} — reloading...`, "info");
			await ctx.reload();
		},
	});
}
