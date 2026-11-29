import { useState } from "react";

/**
 * Original when/then rule builder for LMS guardrails.
 * Inspired by the UI in https://x.com/HeyAnantJ/status/2116917836086186436
 * (video only; no published source).
 */
export function RuleBuilder({
  tokens: initial = ["< 40%", "incomplete"],
}: {
  tokens?: string[];
}) {
  const [tokens, setTokens] = useState(initial);
  const [draft, setDraft] = useState("");
  return (
    <form
      className="lms-rules"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.trim()) return;
        setTokens((t) => [...t, draft.trim()]);
        setDraft("");
      }}
    >
      <p>When a tutor wants to post a grade</p>
      <div>
        {tokens.map((t) => (
          <span key={t}>{t}</span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Add condition"
        />
      </div>
      <p>Then ask the instructor for approval.</p>
    </form>
  );
}
