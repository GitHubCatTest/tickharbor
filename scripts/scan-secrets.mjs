#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean)
  .filter((file) => !file.endsWith(".png") && !file.endsWith(".jpg") && !file.endsWith(".jpeg") && !file.endsWith(".ico"));

const patterns = [
  { name: "GitHub token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|github_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "OpenAI-style secret", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: "AWS access key", regex: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { name: "private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/ },
  { name: "macOS user path", regex: /\/Users\/[A-Za-z0-9._-]+/ },
  { name: "Windows user path", regex: /[A-Za-z]:\\\\Users\\\\[A-Za-z0-9._-]+/ },
  { name: "hardcoded credential assignment", regex: /\b(?:api[_-]?key|secret|password|access[_-]?token)\b\s*[:=]\s*["'][^"'\s]{16,}["']/i },
];

const allowlist = [
  /api[_-]?key\s*[:=]\s*["']?(?:your|example|placeholder|none|null|undefined)/i,
];

const findings = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const pattern of patterns) {
      if (pattern.regex.test(line) && !allowlist.some((ok) => ok.test(line))) {
        findings.push({ file, line: index + 1, kind: pattern.name, text: line.trim().slice(0, 180) });
      }
    }
  });
}

if (findings.length > 0) {
  console.error("Potential secrets or local machine identifiers found:");
  for (const finding of findings) {
    console.error(`- ${finding.file}:${finding.line} [${finding.kind}] ${finding.text}`);
  }
  process.exit(1);
}

console.log(`No potential secrets or local machine identifiers found in ${files.length} tracked files.`);
