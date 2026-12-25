# Kubernetes Troubleshooting Notes

## CrashLoopBackOff

`CrashLoopBackOff` is not an error in itself; it is a status that means a container starts, exits, and is restarted repeatedly by the kubelet, with an exponentially increasing delay between restarts. The back-off delay starts at ten seconds and doubles after each crash, capped at five minutes. To diagnose it, run `kubectl logs <pod> --previous` to read the output of the container instance that crashed, and `kubectl describe pod <pod>` to see the last state, exit code and recent events.

Common causes include a missing environment variable or config file, a failing database connection at startup, an incorrect container command, and a liveness probe that kills a slow-starting application.

## OOMKilled and exit code 137

When a container exceeds its memory limit, the Linux kernel out-of-memory killer terminates it and Kubernetes reports the reason `OOMKilled`. The container exits with exit code 137, which is 128 plus signal 9 (SIGKILL). Raising the memory limit is the quick fix, but the root cause is often a memory leak or an unbounded cache. For JVM workloads, configure `-XX:MaxRAMPercentage` so the heap respects the container limit.

Exit code 143 is 128 plus signal 15 (SIGTERM) and usually indicates a graceful shutdown requested by Kubernetes, for example during a rolling update.

## ImagePullBackOff

`ImagePullBackOff` and `ErrImagePull` mean the kubelet cannot pull the container image. Typical causes are a misspelled image name or tag, a tag that was never pushed, or a private registry without a configured `imagePullSecrets` entry. The events section of `kubectl describe pod` shows the exact registry error message.

## Probes

Kubernetes uses three probe types. A liveness probe decides whether a container should be restarted; if it fails `failureThreshold` times in a row, the kubelet kills the container. A readiness probe decides whether a pod should receive traffic; a failing readiness probe removes the pod from Service endpoints without restarting it. A startup probe protects slow-starting applications: liveness and readiness checks are disabled until the startup probe succeeds.

A frequent mistake is pointing the liveness probe at an endpoint that checks downstream dependencies such as the database. If the database becomes slow, every pod fails its liveness check and restarts at once, turning a partial outage into a full one. Liveness probes should check only the process itself.

## Pending pods

A pod stuck in `Pending` has not been scheduled onto a node. The scheduler explains why in the pod events, for example `0/5 nodes are available: 5 Insufficient cpu`. Resolve it by lowering resource requests, adding nodes, or fixing node selectors, taints and tolerations that exclude every node.

## Resource requests and limits

Requests are what the scheduler reserves for a container; limits are the maximum it may use. CPU above the limit is throttled, while memory above the limit triggers an OOM kill. Setting requests equal to limits gives a pod the `Guaranteed` quality-of-service class, making it the last candidate for eviction under node memory pressure.
