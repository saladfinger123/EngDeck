import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const REQUIRED_FRAGMENTS = [
  "{endpoint}",
  "{key}",
  "npx -y skills add https://github.com/saladfinger123/EngDeck --skill engdeck",
  "https://raw.githubusercontent.com/saladfinger123/EngDeck/main/skills/engdeck/",
  "SKILL.md",
  "references/mcp-and-api-playbook.md",
  "references/workflows-and-excel-guide.md",
  "whoami",
  "list_projects",
];

describe("MCP onboarding agentPrompt messages", () => {
  for (const locale of ["zh-CN", "en"]) {
    it(`includes MCP, Skill install, fallback, verification, and valid ICU placeholders in ${locale}`, () => {
      const data = JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
      const prompt: string = data.mcp.agentPrompt;
      for (const fragment of REQUIRED_FRAGMENTS) {
        assert.ok(prompt.includes(fragment), `${locale} agentPrompt missing ${fragment}`);
      }
      const placeholders = [...prompt.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      assert.deepEqual(placeholders.sort(), ["endpoint", "key"]);
      assert.ok(typeof data.mcp.skillTitle === "string" && data.mcp.skillTitle.trim().length > 0);
      assert.ok(typeof data.mcp.skillHint === "string" && data.mcp.skillHint.trim().length > 0);
    });
  }
});
