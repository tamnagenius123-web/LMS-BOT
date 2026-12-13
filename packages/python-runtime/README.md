# Private Python study kernel

The gateway's internal `PythonKernelDO` sends admitted cells to this image on port 8080. A session keeps Python variables after a successful cell or a Python exception. Destroying the container ends the interpreter and its child processes. The next session starts with an empty namespace.

`GET /ready` reports readiness. `POST /cells` accepts the scoped request defined in `packages/contracts/src/python.ts`. The gateway controls admission, the epoch and the cell deadline. The image returns a bounded text summary. Gateway audit records and vault references require their respective authorities.

## Local verification

From the repository root with its Node dependencies installed and a Linux Docker engine available, run:

```sh
node --import tsx scripts/verify-python-kernel.mjs
```

The verifier builds the image from its digest-pinned base and runs it by local image ID. It uses the kernel object's RPC methods and sends HTTP requests over the container's loopback interface. The disposable container runs as a non-root user with a read-only root filesystem, disabled external networking and no published ports. The check covers variable persistence, output limits, child-process termination and reset across a new epoch.

Cloud deployment requires a published image and private namespace/container binding. The service has no public authentication boundary and belongs behind the gateway.
