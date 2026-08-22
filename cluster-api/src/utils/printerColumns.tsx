import { ApiProxy } from '@kinvolk/headlamp-plugin/lib';
import { HoverInfoLabel, NameValueTableRow } from '@kinvolk/headlamp-plugin/lib/components/common';
import { getCluster } from '@kinvolk/headlamp-plugin/lib/Utils';
import { useEffect, useState } from 'react';

/**
 * The extra columns a resource's server prints for it.
 *
 * These come from the server's own table conversion - the same thing
 * `kubectl get` renders - rather than from reading `additionalPrinterColumns`
 * out of a `CustomResourceDefinition` and evaluating the JSONPaths here.
 *
 * Two reasons, and the second is why this changed. The values are computed by
 * the machinery that owns the type, so a column whose definition this plugin
 * cannot evaluate still comes out right; and it needs no CRD, so it works on
 * a cluster serving Cluster API through an aggregated API server, for a
 * caller with no rights over `apiextensions.k8s.io`, and in a kcp workspace,
 * where the types are bound from an `APIExport` and no CRD for them exists.
 */

const TABLE_ACCEPT = 'application/json;as=Table;v=1;g=meta.k8s.io,application/json';

interface TableColumn {
  name: string;
  description?: string;
  priority?: number;
  type?: string;
}

/** As much of a resource class as building a URL needs. */
interface PrintableClass {
  apiName: string;
  apiVersion: string | string[];
}

/** As much of a fetched object as building a URL needs. */
interface PrintableItem {
  metadata?: { name?: string; namespace?: string };
  jsonData?: { apiVersion?: string };
}

interface TableResponse {
  columnDefinitions?: TableColumn[];
  rows?: { cells?: unknown[] }[];
}

/** The path a resource instance is served at. */
function instancePath(resourceClass: PrintableClass, item: PrintableItem): string | undefined {
  const apiVersions = Array.isArray(resourceClass.apiVersion)
    ? resourceClass.apiVersion
    : [resourceClass.apiVersion];
  const groupVersion = item.jsonData?.apiVersion ?? apiVersions[0];
  const name = item.metadata?.name;
  if (!groupVersion || !name || !resourceClass.apiName) {
    return undefined;
  }
  const prefix = groupVersion.includes('/') ? `/apis/${groupVersion}` : `/api/${groupVersion}`;
  const namespace = item.metadata?.namespace;
  const scope = namespace ? `/namespaces/${namespace}` : '';
  return `${prefix}${scope}/${resourceClass.apiName}/${name}`;
}

/**
 * Turns a one-row table into detail rows.
 *
 * `Name` and `Age` are dropped: the details view above these rows already
 * says both, and repeating them is how a table meant for a terminal reads
 * when it is pasted into a page that is not one.
 */
function rowsFromTable(table: TableResponse): NameValueTableRow[] {
  const columns = table.columnDefinitions ?? [];
  const cells = table.rows?.[0]?.cells ?? [];
  const rows: NameValueTableRow[] = [];

  columns.forEach((column, index) => {
    if (['Name', 'Age'].includes(column.name)) {
      return;
    }
    const cell = cells[index];
    if (cell === null || cell === undefined || cell === '') {
      return;
    }
    const value = Array.isArray(cell) ? cell.join(', ') : String(cell);
    rows.push({
      name: column.name,
      value: column.description ? (
        <HoverInfoLabel label={value} hoverInfo={column.description} />
      ) : (
        value
      ),
    });
  });

  return rows;
}

/**
 * The printed columns for one object, or an empty list when the server does
 * not offer a table for it.
 *
 * A server that cannot convert the type to a table is not an error worth
 * showing: the details view is complete without the extra rows, which is why
 * this reports nothing rather than "some extra details could not be loaded".
 */
export function useAdditionalPrinterColumns(
  resourceClass: PrintableClass,
  item: PrintableItem | null | undefined
): NameValueTableRow[] {
  const [rows, setRows] = useState<NameValueTableRow[]>([]);
  const cluster = getCluster() ?? '';
  const path = item ? instancePath(resourceClass, item) : undefined;

  useEffect(() => {
    if (!path) {
      setRows([]);
      return;
    }
    let cancelled = false;
    ApiProxy.clusterRequest(path, {
      cluster,
      headers: { Accept: TABLE_ACCEPT },
    })
      .then((table: TableResponse) => {
        if (!cancelled) {
          setRows(table?.columnDefinitions ? rowsFromTable(table) : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [cluster, path]);

  return rows;
}
