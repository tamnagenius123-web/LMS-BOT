// DP04.19: the one wording for a student action the server refused because the app session ended under it (a 401 on a
// POST the student pressed). It names the expiry and the way back, never a generic error; the action that shows it keeps
// the student's unsent input for the retry.
export const SESSION_EXPIRED = { headline: "로그인이 만료되었어요", action: "다시 로그인" } as const;
