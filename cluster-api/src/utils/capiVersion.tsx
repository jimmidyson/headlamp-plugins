import { useApiGroupVersion } from './apiDiscovery';

/**
 * The API group a fully qualified CRD name belongs to.
 *
 * `machines.cluster.x-k8s.io` -> `cluster.x-k8s.io`. The resources this
 * plugin renders are still identified by that name throughout, so this keeps
 * every call site as it was while asking the server a different question.
 */
export function apiGroupFromCrdName(crdName: string): string {
  const dot = crdName.indexOf('.');
  return dot < 0 ? '' : crdName.slice(dot + 1);
}

/**
 * The version of a Cluster API group this cluster serves.
 *
 * Taken from discovery rather than from the `CustomResourceDefinition`,
 * because the CRD is not always there to read: an aggregated API server, a
 * caller without rights over `apiextensions.k8s.io`, or a kcp workspace
 * serving the types through an `APIBinding` all serve Cluster API perfectly
 * well and have no CRD for it to inspect. Discovery is also the server's own
 * answer to which version it prefers, which is the question being asked.
 *
 * @param crdName - The fully qualified name of the resource, e.g. `machines.cluster.x-k8s.io`.
 * @param defaultVersion - Used when the server answers but names no preferred
 * version for the group.
 * @returns The version string, or undefined while discovery is in flight -
 * which every caller already renders a loader for, rather than fetching a
 * version the server may not serve.
 */
export function useCapiApiVersion(crdName: string, defaultVersion: string): string | undefined {
  const { version, resolved } = useApiGroupVersion(apiGroupFromCrdName(crdName));
  if (!resolved) {
    return undefined;
  }
  return version ?? defaultVersion;
}

/**
 * Whether this cluster serves a Cluster API group at all.
 *
 * `undefined` while the answer is still being fetched, so a caller can tell
 * "not installed" from "not asked yet" and show a loader instead of an
 * install prompt.
 */
export function useCapiInstalled(crdName: string): boolean | undefined {
  const { version, resolved } = useApiGroupVersion(apiGroupFromCrdName(crdName));
  return resolved ? version !== undefined : undefined;
}
