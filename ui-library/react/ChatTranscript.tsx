import { FormEvent, useState } from "react";

export type ChatMessage = {
  id: string;
  role: "tutor" | "learner";
  text: string;
};

/**
 * Original LMS-BOT chat transcript + composer.
 * The CI chip and composer chrome are inspired by @pitus_
 * https://x.com/pitus_/status/2117270206464631028 (video only; no official source).
 */
export function ChatTranscript({
  initial,
  onSend,
}: {
  initial?: ChatMessage[];
  onSend?: (text: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(
    initial ?? [
      { id: "1", role: "tutor", text: "Thursday’s physics quiz is 12 minutes. Start with Faraday’s law?" },
    ]
  );
  const [draft, setDraft] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "learner", text }]);
    setDraft("");
    onSend?.(text);
  }

  return (
    <div className="lms-chat">
      <div className="lms-chat-log">
        {messages.map((m) => (
          <div key={m.id} data-role={m.role} className="lms-msg">
            <p>{m.text}</p>
          </div>
        ))}
      </div>
      <div className="lms-ci-chip" title="Sample CI chip inspired by a liked Generative UI post">
        Create PR <b>+482</b> <b data-neg>-37</b>
      </div>
      <form onSubmit={submit} className="lms-composer">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask anything, or type / for skills"
          aria-label="Message"
        />
        <button type="submit" aria-label="Send">
          Send
        </button>
      </form>
    </div>
  );
}
