import { ModelFault, PaidCallActive } from "../../contracts/src/model.js";

// External errors may carry private data in any diagnostic field. Only
// known runtime fault classes and allowlisted codes select public guidance.
export function failureDiagnostic(error: unknown): string {
  try {
    if (error instanceof PaidCallActive)
      return "paid_call_active: another paid call is active; the daily cap is not exhausted.";
    if (error instanceof ModelFault) {
      switch (error.code) {
        case "invalid_input": return "invalid_input: check the requested input before retrying.";
        case "reauth_required": return "reauth_required: provider credentials were refused; reconnect the provider before retrying.";
        case "provider_failed": return "provider_failed: the provider request failed; follow the existing retry policy.";
        case "invalid_output": return "invalid_output: the provider returned invalid output; follow the existing retry policy.";
        case "budget_wait": return "budget_wait: paid calls are paused; review the budget and pending charge receipts before retrying.";
        case "speech_provider_required": return "speech_provider_required: configure a verified speech provider before transcription.";
      }
    }
  } catch { /* An unreadable fault is still an unclassified failure. */ }
  return "execution_failed: the operation failed; follow the existing retry policy.";
}
