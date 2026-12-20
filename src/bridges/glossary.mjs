// Offline local company glossary bridge (zero network I/O, zero node:* imports).
// Injects company brand names, allowed specialist compounds and preferred terms.

import { LB, RB, escapeRe } from "../text.mjs";

export function createGlossaryAdapter({ names = [], allowedCompounds = [], preferredTerms = [] } = {}) {
  const allowedSet = new Set(allowedCompounds.map((w) => String(w).toLowerCase()));
  const compiledTerms = preferredTerms
    .filter((t) => t && typeof t.wrong === "string" && t.wrong.trim() && typeof t.right === "string")
    .map((t) => ({
      wrong: t.wrong.trim(),
      right: t.right.trim(),
      why: t.why || `Company glossary prefers "${t.right.trim()}" over "${t.wrong.trim()}".`,
      severity: t.severity === "error" ? "error" : "warning",
      re: new RegExp(`${LB}${escapeRe(t.wrong.trim()).replace(/\s+/g, "\\s+")}${RB}`, "giu"),
    }));

  return {
    name: "glossary",
    sendsDataExternally: false,
    names: [...names],
    allowedCompounds: allowedSet,
    preferredTerms: [...preferredTerms],
    async run(doc) {
      const diagnostics = [];
      const masked = doc.maskedText;
      for (const term of compiledTerms) {
        term.re.lastIndex = 0;
        for (const m of masked.matchAll(term.re)) {
          const start = m.index;
          const end = start + m[0].length;
          const pos = doc.offsetToLineCol(start);
          const endPos = doc.offsetToLineCol(Math.max(start, end - 1));
          const ruleId = `glossary/${term.wrong.toLowerCase().replace(/\s+/g, "-")}`;
          diagnostics.push({
            id: `${ruleId}:${start}:${end}`,
            ruleId,
            module: "bridge",
            category: "style-custom",
            severity: term.severity,
            confidence: 0.95,
            start,
            end,
            line: pos.line,
            col: pos.col,
            endLine: endPos.line,
            endCol: endPos.col + 1,
            match: doc.text.slice(start, end),
            message: term.why,
            suggest: term.right,
            replacement: term.right,
            safeToAutoFix: false,
            source: "glossary",
          });
        }
      }
      return { diagnostics, enrichments: [] };
    },
  };
}
