/**
 * Features currently set on a GeoJSON source.
 *
 * MapLibre keeps them in a private field, and its shape changed within 5.x: the raw GeoJSON in older releases,
 * `{ geojson }` in newer ones. Reading it through one function keeps the export, compare mode and depth scale
 * working across both.
 */
// shortcut: still reads a private field, move the callers to the async source.getData() if this breaks again
export function sourceFeatures(source) {
    const data = source?._data;
    return (data?.geojson ?? data)?.features ?? null;
}
