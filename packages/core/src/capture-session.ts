// Recording session (VX02.1). Consent comes before capture.
// Stop releases the buffer. An interruption discards audio that has
// not been acknowledged. The page surface is VX02.2.

export type CaptureState = "idle" | "consented" | "recording" | "paused" | "stopped";

export interface CaptureSession {
  state: CaptureState;
  buffered: boolean;
  released: boolean;
  acknowledged: boolean;
}

export function openCapture(): CaptureSession {
  return { state: "idle", buffered: false, released: false, acknowledged: false };
}

export function grantConsent(session: CaptureSession): CaptureSession {
  if (session.state !== "idle") throw new Error("consent is given before capture");
  return { ...session, state: "consented" };
}

export function startCapture(session: CaptureSession): CaptureSession {
  if (session.state !== "consented" && session.state !== "paused") throw new Error("capture needs consent");
  return { ...session, state: "recording", buffered: true, released: false, acknowledged: false };
}

export function pauseCapture(session: CaptureSession): CaptureSession {
  if (session.state !== "recording") throw new Error("only a recording can pause");
  return { ...session, state: "paused" };
}

export function stopCapture(session: CaptureSession): CaptureSession {
  if (session.state !== "recording" && session.state !== "paused") throw new Error("nothing to stop");
  return { ...session, state: "stopped", buffered: false, released: true };
}

export function interruptCapture(session: CaptureSession): CaptureSession {
  if (session.state !== "recording" && session.state !== "paused") throw new Error("nothing to interrupt");
  return { ...session, state: "consented", buffered: false, released: true, acknowledged: false };
}
