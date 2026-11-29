// What a fixed runtime command may touch (DESIGN §2.2: the runtime allows no
// arbitrary URL fetch or filesystem operation). The caller supplies it; the
// dispatcher holds every URL and path argument to it.
export interface CommandSandbox {
  // Every path argument must resolve inside this existing directory.
  scratchDir: string;
  // Exact hostnames an https URL argument may name. Deployment configuration, never request data.
  allowedHosts: readonly string[];
}
