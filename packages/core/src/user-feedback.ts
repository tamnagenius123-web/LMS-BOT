// TF02 free-text handling. Credentials a student pastes are redacted before
// the text is stored; long numeric identifiers are masked in operator views
// (collection stores the text, display masks it). Both are conservative
// pattern filters, not a complete privacy detector.

const SECRET_PATTERNS = [
  /__Host-[A-Za-z0-9_-]+=[^\s;]+/g,               // session cookies
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, // authorization headers
  /\b(?:sk|pk|rk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{16,}\b/g, // API key shapes
  /\b[A-Za-z0-9_-]{32,}\b/g,                       // long opaque tokens
];

export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((out, pattern) => out.replace(pattern, "[redacted]"), text);
}

export function maskFeedbackText(text: string): string {
  return text.replace(/\b\d{8,}\b/g, "[masked]");
}
