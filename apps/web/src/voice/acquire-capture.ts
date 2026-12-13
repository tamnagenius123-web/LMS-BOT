export interface CaptureTrack {
  stop(): void;
}

export interface CaptureStream {
  getTracks(): readonly CaptureTrack[];
}

export interface AcquisitionCallbacks {
  onReady(stream: CaptureStream): void;
  onFailure(error: unknown): void;
}

export type AcquireStream = () => Promise<CaptureStream>;

export function createCaptureAcquisition(
  acquire: AcquireStream,
) {
  let current: (() => void) | undefined;
  let disposed = false;

  function start(callbacks: AcquisitionCallbacks): () => void {
    if (disposed) return () => {};
    current?.();

    let cancelled = false;
    let stream: CaptureStream | undefined;
    const releasedTracks = new Set<CaptureTrack>();

    function release(result: CaptureStream): void {
      for (const track of result.getTracks()) {
        if (releasedTracks.has(track)) continue;

        releasedTracks.add(track);

        try {
          track.stop();
        } catch {
          // One failed track must not prevent releasing the others.
        }
      }
    }

    function cancel(): void {
      if (cancelled) return;
      cancelled = true;

      if (current === cancel) current = undefined;

      if (stream) {
        release(stream);
        stream = undefined;
      }
    }

    current = cancel;

    function fail(error: unknown): void {
      if (cancelled || current !== cancel) return;

      cancel();
      callbacks.onFailure(error);
    }

    let pending: Promise<CaptureStream>;

    try {
      pending = acquire();
    } catch (error) {
      fail(error);
      return cancel;
    }

    void pending.then(
      result => {
        if (cancelled || current !== cancel) {
          release(result);
          return;
        }

        stream = result;

        try {
          callbacks.onReady(result);
        } catch (error) {
          fail(error);
        }
      },
      fail,
    );

    return cancel;
  }

  return {
    start,
    dispose(): void {
      disposed = true;
      current?.();
    },
  };
}
