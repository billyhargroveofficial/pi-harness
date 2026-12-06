#!/usr/bin/env node
/**
 * Патч better-claude-code-ui: баннер должен уважать фильтр `skills` из settings.json.
 *
 * Апстрим `discoverSkills()` в `extension/banner.ts` сканирует ~/.agents/skills,
 * ~/.pi/agent/skills, <cwd>/.pi/skills и node_modules напрямую с диска и рисует
 * все найденные скиллы, даже когда в settings.json стоит `"skills": ["!*"]`
 * (или точечные `-name` / `!name` / `+name` через skills-toggle.ts).
 *
 * Идемпотентен: повторный запуск ничего не ломает.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const agentDir = process.env.PI_CODING_AGENT_DIR || process.env.PI_AGENT_DIR || join(homedir(), ".pi/agent");
const target = join(agentDir, "npm/node_modules/better-claude-code-ui/extension/banner.ts");

if (!existsSync(target)) {
	console.log("  skip: better-claude-code-ui/extension/banner.ts not installed");
	process.exit(0);
}

const MARKER = "// respect settings.json skills filter (skills-toggle / !*)";
const ORIGINAL = `	return [...names].sort();
}

/** Path segments that carry no identity when naming an extension entry. */`;

const PATCHED = `	// respect settings.json skills filter (skills-toggle / !*)
	const hasCliSkill = process.argv.some((arg) => arg === "--skill" || arg.startsWith("--skill="));
	if (!hasCliSkill) {
		const agentDir = process.env.PI_CODING_AGENT_DIR || process.env.PI_AGENT_DIR || join(home, ".pi", "agent");
		const skillEntries = [
			...readSettingsArray(join(agentDir, "settings.json"), "skills"),
			...readSettingsArray(join(cwd, ".pi", "settings.json"), "skills"),
		];
		const skillName = (raw: string): string => {
			const parts = raw.replace(/\\/+$/, "").split("/").filter(Boolean);
			const last = parts[parts.length - 1] ?? "";
			return last === "SKILL.md" ? (parts[parts.length - 2] ?? "") : last;
		};
		const blockedAll = skillEntries.includes("!*") || skillEntries.includes("-*");
		const allowed = new Set<string>();
		const excluded = new Set<string>();
		for (const entry of skillEntries) {
			if (entry === "!*" || entry === "-*") continue;
			if (entry.startsWith("+")) {
				const n = skillName(entry.slice(1));
				if (n) allowed.add(n);
			} else if (entry.startsWith("!") || entry.startsWith("-")) {
				const n = skillName(entry.slice(1));
				if (n) excluded.add(n);
			}
		}
		if (blockedAll) {
			if (allowed.size === 0) return [];
			return [...names].filter((n) => allowed.has(n) && !excluded.has(n)).sort();
		}
		for (const n of excluded) names.delete(n);
	}
	return [...names].sort();
}

/** Path segments that carry no identity when naming an extension entry. */`;

const src = readFileSync(target, "utf8");
if (src.includes(MARKER)) {
	console.log("  ok (already patched): better-claude-code-ui/extension/banner.ts");
	process.exit(0);
}
if (!src.includes(ORIGINAL)) {
	console.error("  ERROR: expected anchor not found in better-claude-code-ui/extension/banner.ts");
	process.exit(1);
}
const updated = src.replace(ORIGINAL, PATCHED);
writeFileSync(target, updated, "utf8");
console.log("  patched: better-claude-code-ui/extension/banner.ts (respect settings.json skills filter)");
