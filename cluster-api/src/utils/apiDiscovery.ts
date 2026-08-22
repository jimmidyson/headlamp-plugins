import { ApiProxy } from '@kinvolk/headlamp-plugin/lib';
import { getCluster } from '@kinvolk/headlamp-plugin/lib/Utils';
import { useEffect, useState } from 'react';

/**
 * What the cluster says it serves, which is the only thing that knows.
 *
 * Cluster API's types are not always backed by a `CustomResourceDefinition`
 * the caller can read. They are not on a management cluster that serves them
 * through an aggregated or virtual API server, on a cluster where the caller
 * has no rights over `apiextensions.k8s.io`, or on a kcp workspace, where the
 * types arrive through an `APIBinding` and no CRD for them exists in the
 * workspace at all. Discovery answers "is this API here, and at what version"
 * in all of those, and it is also cheaper: one request per group rather than
 * one per resource kind.
 */

/** A group's state: unknown while being fetched, then its preferred version or absent. */
export interface GroupState {
  /** The preferred version the server reports, e.g. `v1beta2`. */
  version?: string;
  /** True once the answer is known, whether or not the group is served. */
  resolved: boolean;
}

const UNRESOLVED: GroupState = { resolved: false };

type Listener = () => void;

/** cluster -> group -> preferred version, absent when the group is not served. */
const cache = new Map<string, Map<string, string>>();
const inFlight = new Set<string>();
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach(listener => listener());
}

/** Forget what a cluster serves, so the next ask goes back to the server. */
export function invalidateApiDiscovery(cluster?: string) {
  if (cluster === undefined) {
    cache.clear();
  } else {
    cache.delete(cluster);
  }
}

function ensureDiscovery(cluster: string) {
  if (cache.has(cluster) || inFlight.has(cluster)) {
    return;
  }
  inFlight.add(cluster);

  ApiProxy.clusterRequest('/apis', { cluster })
    .then((apis: any) => {
      const groups = new Map<string, string>();
      for (const group of apis?.groups ?? []) {
        const version = group?.preferredVersion?.version ?? group?.versions?.[0]?.version;
        if (group?.name && version) {
          groups.set(group.name, version);
        }
      }
      cache.set(cluster, groups);
    })
    .catch(() => {
      // An unreadable discovery document is not an absent API. Leaving the
      // cluster out of the cache keeps every caller in its "still asking"
      // state, which renders a loader rather than an "install Cluster API"
      // page on a cluster that has it.
    })
    .finally(() => {
      inFlight.delete(cluster);
      notify();
    });
}

/**
 * The preferred version of an API group on the current cluster.
 *
 * Returns `{ resolved: false }` until the server has answered, then a version
 * for a group that is served and `{ resolved: true }` with no version for one
 * that is not.
 */
export function useApiGroupVersion(group: string): GroupState {
  const cluster = getCluster() ?? '';
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick(tick => tick + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (cluster) {
      ensureDiscovery(cluster);
    }
  }, [cluster]);

  if (!cluster) {
    return UNRESOLVED;
  }
  const groups = cache.get(cluster);
  if (!groups) {
    ensureDiscovery(cluster);
    return UNRESOLVED;
  }
  return { version: groups.get(group), resolved: true };
}
