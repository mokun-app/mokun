/**
 * Lazy MapLibre. The library (about 600 kB plus the worker) loads on the first
 * place card that has coordinates. Its worker is bundled by Vite from the
 * package and served from 'self' — the CSP has no `blob:` worker — so the URL
 * is set before the first map exists.
 */

import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

export type MapLibre = typeof import("maplibre-gl");

let loading: Promise<MapLibre> | undefined;

export function loadMapLibre(): Promise<MapLibre> {
  if (!loading) {
    loading = Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]).then(
      ([lib]) => {
        lib.setWorkerUrl(workerUrl);
        return lib;
      }
    );
    loading.catch(() => {
      loading = undefined;
    });
  }
  return loading;
}
