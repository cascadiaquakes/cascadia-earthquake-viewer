import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { initFilters } from './src/filters.js';
import { initAnalytics, updateAnalytics } from './src/analytics.js';
import { getApiUrl } from './src/config.js';
import { calculateDepthRange, generateDepthColorStops, generateLegendLabels } from './src/depthScale.js';
import { LayersControl } from './src/controls/LayersControl.js';
import { BASEMAPS } from './src/mapStyles.js';
import { initCompareMode } from './src/compareMode.js';
import { initFaultOverlay, setFaultsVisible } from './src/faultOverlay.js';
import { sourceFeatures } from './src/sourceData.js';
import { island } from './src/island.js';
// pinned to v0.1 review snapshot; do not retarget to main
const CFM_TRACE_URL_2D = 'https://raw.githubusercontent.com/cascadiaquakes/CRESCENT-CFM/stable/crescent_cfm_files/crescent_cfm_crustal_traces.geojson';


/* Show/hide loading indicator */
export function showLoading(text = 'Loading earthquakes') {
    document.getElementById('loading-overlay').classList.add('active');
    island.loading(text);
}

export function hideLoading() {
    document.getElementById('loading-overlay').classList.remove('active');
    // A load that reported its own result has already replaced the spinner.
    if (island.busy) island.hide();
}

/* -------------------------------------------------------
   Map Initialization
------------------------------------------------------- */
const map = new maplibregl.Map({
    container: 'map',
    style: {
        version: 8,
        sources: {
            satellite: {
                type: 'raster',
                tiles: [
                    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
                ],
                tileSize: 256,
                attribution: '&copy; Esri'
            }
        },
        layers: [
            {
                id: 'satellite-layer',
                type: 'raster',
                source: 'satellite',
                paint: { 'raster-opacity': 1 }
            }
        ]
    },
    center: [-124.5, 46.5],
    zoom: 5.2,
    attributionControl: true
});

/* -------------------------------------------------------
   Real-time Mouse Coordinates Tracker
------------------------------------------------------- */
const coordsLat = document.getElementById('coords-lat');
const coordsLon = document.getElementById('coords-lon');
// Use the ID you added to index.html
const coordsDiv = document.getElementById('mouse-coords'); 

// We check if 'map' exists before adding listeners
if (map) {
    map.on('mousemove', (e) => {
        // Update numbers
        if (coordsLat) coordsLat.textContent = e.lngLat.lat.toFixed(3);
        if (coordsLon) coordsLon.textContent = e.lngLat.lng.toFixed(3);
    });

    // Fade out to 50% opacity when mouse leaves map
    map.on('mouseout', () => {
        if (coordsDiv) coordsDiv.style.opacity = '0.5';
    });
    
    // Fade back to 100% when mouse enters
    map.on('mouseover', () => {
        if (coordsDiv) coordsDiv.style.opacity = '1';
    });
}



/* Expose map instance for cross-module UI coordination (analytics panel,, scroll locking) */
window.map = map;

map.addControl(new maplibregl.NavigationControl(), 'top-right');
map.addControl(
    new maplibregl.ScaleControl({ maxWidth: 100, unit: 'metric' }),
    'bottom-left'
);


/* -------------------------------------------------------
   Utility Functions
------------------------------------------------------- */
function updateZoomDisplay() {
    const el = document.getElementById('zoom-level-display');
    if (el) el.textContent = `Zoom: ${map.getZoom().toFixed(2)}`;
}

async function loadCatalogs() {
    try {
        const response = await fetch(getApiUrl('/api/catalogs'));
        const data = await response.json();
        return data.catalogs;
    } catch {
        return [];
    }
}

/* Store catalog metadata globally */
let catalogsData = [];


/* Update catalog metadata display */

window.updateCatalogMetadata = updateCatalogMetadata;  // Expose globally
function updateCatalogMetadata(catalogId) {
    const catalog = catalogsData.find(c => c.catalog_id === parseInt(catalogId));
    if (!catalog) return;
    
   // Update DOI link
    console.log('📄 Catalog:', catalogId, 'DOI:', catalog.doi);
    document.getElementById('catalog-doi').href = catalog.doi && catalog.doi !== 'none' 
        ? `https://doi.org/${catalog.doi}` 
        : '#';
    document.getElementById('catalog-doi').textContent = catalog.doi && catalog.doi !== 'none' 
        ? 'View Paper' 
        : 'No DOI';
    
    // Update region
    document.getElementById('catalog-region').textContent = catalog.region || '—';
    
    // Update time span from start_date and end_date
    let timespan = '—';
    if (catalog.start_date && catalog.end_date) {
        const start = new Date(catalog.start_date).getFullYear();
        const end = new Date(catalog.end_date).getFullYear();
        timespan = `${start}–${end}`;
    }
    document.getElementById('catalog-timespan').textContent = timespan;
    
    // Update event count
    document.getElementById('catalog-count').textContent = catalog.num_events 
        ? catalog.num_events.toLocaleString() 
        : '—';
    
    // Update metadata fields from JSONB object
    const metadata = catalog.metadata || {};
    document.getElementById('catalog-detection').textContent = metadata.detection_method || '—';
    document.getElementById('catalog-association').textContent = metadata.association_method || '—';
    document.getElementById('catalog-location').textContent = metadata.location_method || '—';
    document.getElementById('catalog-velocity').textContent = metadata.velocity_model || '—';
    document.getElementById('catalog-magnitude').textContent = metadata.magnitude_type || '—';
}


/* -------------------------------------------------------
   Map Style Switching
------------------------------------------------------- */
let currentEarthquakeData = null;

window.switchMapStyle = function(basemapKey, basemapConfig) {
    console.log(`🔄 Switching to ${basemapKey}...`);
    
    const newStyle = basemapConfig.style;
    map.setStyle(newStyle);
    
    // Simple: just wait for idle state
    map.once('idle', () => {
        console.log(`🎨 Map is ready: ${basemapKey}`);
        
        // Re-add Cascadia boundary
        map.addSource('cascadia-boundary', {
            type: 'geojson',
            data: {
                type: 'Feature',
                geometry: {
                    type: 'Polygon',
                    coordinates: [[
                        [-130, 39], [-116, 39], [-116, 52], [-130, 52], [-130, 39]
                    ]]
                }
            }
        });
        
        map.addLayer({
            id: 'cascadia-line',
            type: 'line',
            source: 'cascadia-boundary',
            paint: {
                'line-color': '#00FFFF',
                'line-width': 1.5,
                'line-opacity': 0.8
            }
        });
        
        // Click on Cascadia boundary to show info
        map.on('click', 'cascadia-line', (e) => {
            const coords = e.lngLat;
            
            const popupHTML = `
                <div style="font-family: Inter, sans-serif; padding: 8px;">
                    <div style="font-weight: 700; font-size: 14px; color: #0b4a53; margin-bottom: 6px;">
                        CRESCENT Reporting Boundary
                    </div>
                    <div style="font-size: 12px; color: #64748b; line-height: 1.5;">
                        Events may occur beyond this region
                    </div>
                </div>
            `;
            
            new maplibregl.Popup({ 
                closeButton: false,
                closeOnClick: true,
                maxWidth: '250px'
            })
                .setLngLat(coords)
                .setHTML(popupHTML)
                .addTo(map);
        });
        
        // Cursor pointer on boundary hover
        map.on('mouseenter', 'cascadia-line', () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        
        map.on('mouseleave', 'cascadia-line', () => {
            map.getCanvas().style.cursor = '';
        });
        
        // Re-add earthquakes
        if (currentEarthquakeData) {
            map.addSource('earthquakes', {
                type: 'geojson',
                data: currentEarthquakeData,
                cluster: true,
                clusterMaxZoom: 5,
                clusterRadius: 30
            });

            map.addLayer({
                id: 'eq-clusters',
                type: 'circle',
                source: 'earthquakes',
                filter: ['has', 'point_count'],
                paint: {
                    'circle-color': ['step', ['get', 'point_count'], '#51bbd6', 100, '#3b9fc4', 750, '#2a7db3'],
                    'circle-radius': ['step', ['get', 'point_count'], 20, 100, 30, 750, 40],
                    'circle-opacity': 0.85,
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#ffffff'
                }
            });

            map.addLayer({
                id: 'eq-cluster-count',
                type: 'symbol',
                source: 'earthquakes',
                filter: ['has', 'point_count'],
                layout: {
                    'text-field': '{point_count_abbreviated}',
                    'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
                    'text-size': 12
                },
                paint: { 'text-color': '#ffffff' }
            });

            const depthRange = window.currentDepthRange || { min: 0, max: 60 };
            const colorStops = generateDepthColorStops(depthRange.min, depthRange.max);

            map.addLayer({
                id: 'eq-points',
                type: 'circle',
                source: 'earthquakes',
                filter: ['!', ['has', 'point_count']],
                paint: {
                    'circle-color': [
                        'case',
                        ['!=', ['get', 'depth'], null],
                        colorStops,
                        '#999999'  // Gray for null depth
                    ],
                    'circle-radius': [
                        'case',
                        ['!=', ['get', 'mag'], null],
                        ['interpolate', ['exponential', 0.5], ['get', 'mag'], -1, 2, 0, 3, 1, 4, 2, 5, 3, 7, 4, 10, 5, 14, 6, 20, 7, 28],
                        4
                    ],
                    'circle-opacity': 0.7,
                    'circle-stroke-width': 0.5,
                    'circle-stroke-color': '#ffffff',
                    'circle-stroke-opacity': 0.5
                }
            });

            console.log(`✅ Earthquakes shown (${currentEarthquakeData.features.length} events)`);
        } else {
            console.warn('⚠️ No earthquake data to restore');
        }
        
        //RESTORE COMPARE OVERLAYS
        if (window.restoreCompareOverlays) {
            window.restoreCompareOverlays();
        }

        // ✅ RESTORE FAULT TRACES (wrapped in async IIFE)
        (async () => {
            try {
                await initFaultOverlay(map, CFM_TRACE_URL_2D, {
                    lineColor: '#dc2626',
                    lineOpacity: 0.7,
                    initialVisibility: 'visible'
                });
                console.log('✅ Restored fault traces after basemap switch');
            } catch (error) {
                console.error('❌ Error restoring fault traces:', error);
            }
        })();

        console.log(`✅ ${basemapKey} ready`);
    });
};






export async function loadEarthquakes(catalogId = 1, limit = 50000) {
    showLoading();
    const started = performance.now();
    
    // Close any open popups when loading new data
    const existingPopups = document.getElementsByClassName('maplibregl-popup');
    while (existingPopups.length > 0) {
        existingPopups[0].remove();
    }
    
    try {
        const response = await fetch(
            getApiUrl(`/api/earthquakes?catalog=${catalogId}&limit=${limit}`)
        );
        const data = await response.json();

        const count = data.earthquakes.length.toLocaleString();
        const label = document.getElementById('catalog-select')?.selectedOptions[0]?.textContent.trim() || 'Earthquake catalog';
        const [name, region] = label.split(/\s+[\u2014\u2013-]+\s+/, 2);
        const outcome = data.earthquakes.length >= limit
            ? `showing the first ${limit.toLocaleString()}`
            : `loaded in ${((performance.now() - started) / 1000).toFixed(1)} s`;
        island.done(`${count} events`, {
            title: name,
            value: count,
            unit: 'events',
            note: region ? `${region}, ${outcome}` : outcome[0].toUpperCase() + outcome.slice(1),
        });

        return {
            type: 'FeatureCollection',
            features: data.earthquakes.map(eq => ({
                type: 'Feature',
                geometry: {
                    type: 'Point',
                    coordinates: [eq.longitude, eq.latitude]
                },
                properties: {
                    depth: eq.depth,
                    mag: eq.magnitude,
                    mag_type: eq.magnitude_type,
                    id: eq.evid,
                    nsta: eq.nsta,
                    gap: eq.gap,
                    horizontal_error_km: eq.horizontal_error_km,
                    vertical_error_km: eq.vertical_error_km,
                    origin_time: eq.origin_time,
                    region: eq.region || 'N/A'
                }
            }))
        };
    } catch {
        island.fail('Could not load earthquakes');
        return null;
    } finally {
        hideLoading();
    }
}

window.loadEarthquakes = loadEarthquakes;



/* Update depth scale based on loaded data */
function updateDepthScale(features) {
    const depthRange = calculateDepthRange(features);
    console.log(`📊 Auto depth range: ${depthRange.min}-${depthRange.max} km`);
    
    // Update map layer colors
    const colorStops = generateDepthColorStops(depthRange.min, depthRange.max);
    map.setPaintProperty('eq-points', 'circle-color', colorStops);
    
    // Update legend labels
    const labels = generateLegendLabels(depthRange.min, depthRange.max);
    const legendLabels = document.querySelectorAll('.legend-labels span');
    if (legendLabels.length === 4) {
        legendLabels[0].textContent = labels[0];
        legendLabels[1].textContent = labels[1];
        legendLabels[2].textContent = labels[2];
        legendLabels[3].textContent = labels[3];
    }
    
    // Store current range for settings panel
    window.currentDepthRange = depthRange;
}

window.updateDepthScale = updateDepthScale;

/* Initialize depth settings panel */
function initDepthSettings() {
    const settingsBtn = document.getElementById('depth-settings-btn');
    const settingsPanel = document.getElementById('depth-settings-panel');
    const autoRadio = document.querySelector('input[name="depth-mode"][value="auto"]');
    const customRadio = document.querySelector('input[name="depth-mode"][value="custom"]');
    const customInputs = document.getElementById('custom-depth-inputs');
    const minInput = document.getElementById('custom-depth-min');
    const maxInput = document.getElementById('custom-depth-max');
    const resetBtn = document.getElementById('reset-depth-auto');
    
    if (!settingsBtn || !settingsPanel) return;
    
    // Toggle settings panel
    settingsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        settingsPanel.classList.toggle('active');
    });
    
    // Close when clicking outside
    document.addEventListener('click', (e) => {
        if (!settingsPanel.contains(e.target) && !settingsBtn.contains(e.target)) {
            settingsPanel.classList.remove('active');
        }
    });
    
    // Toggle between auto and custom mode
    autoRadio.addEventListener('change', () => {
        customInputs.classList.remove('active');
        // Re-apply auto depth scale
        const source = map.getSource('earthquakes');
        if (sourceFeatures(source)) {
            updateDepthScale(sourceFeatures(source));
        }
    });
    
    customRadio.addEventListener('change', () => {
        customInputs.classList.add('active');
    });
    
    // Apply custom depth range
    const applyCustomRange = () => {
        if (!customRadio.checked) return;
        
        const min = parseInt(minInput.value);
        const max = parseInt(maxInput.value);
        
        if (min >= max) {
            alert('Min depth must be less than max depth');
            return;
        }
        
        // Update map colors
        const colorStops = generateDepthColorStops(min, max);
        map.setPaintProperty('eq-points', 'circle-color', colorStops);
        
        // Update legend labels
        const labels = generateLegendLabels(min, max);
        const legendLabels = document.querySelectorAll('.legend-labels span');
        if (legendLabels.length === 4) {
            legendLabels[0].textContent = labels[0];
            legendLabels[1].textContent = labels[1];
            legendLabels[2].textContent = labels[2];
            legendLabels[3].textContent = labels[3];
        }
        
        console.log(`Custom depth range: ${min}-${max} km`);
    };
    
    // Apply when inputs change
    minInput.addEventListener('change', applyCustomRange);
    maxInput.addEventListener('change', applyCustomRange);
    
    // Reset to auto
    resetBtn.addEventListener('click', () => {
        autoRadio.checked = true;
        customInputs.classList.remove('active');
        const source = map.getSource('earthquakes');
        if (sourceFeatures(source)) {
            updateDepthScale(sourceFeatures(source));
        }
        settingsPanel.classList.remove('active');
    });
}




/* -------------------------------------------------------
   Catalog Switching API
------------------------------------------------------- */
window.switchCatalog = async function (catalogId) {
    showLoading();
    const updated = await loadEarthquakes(Number(catalogId), 50000);
    currentEarthquakeData = updated;
    if (updated && map.getSource('earthquakes')) {
        map.getSource('earthquakes').setData(updated);
        
        // Update analytics with overlays if in compare mode
        if (window.updateAnalyticsWithOverlays) {
            window.updateAnalyticsWithOverlays();
        } else if (window.updateAnalytics) {
            window.updateAnalytics(updated.features);
        }
        
        // Auto-adjust depth scale
        if (window.updateDepthScale) {
            window.updateDepthScale(updated.features);
        }
    }
    hideLoading();
};

/* Attach dropdown listener */
document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('catalog-select');
    if (select) {
        select.addEventListener('change', e => {
            const catalogId = e.target.value;
            window.switchCatalog(catalogId);
            updateCatalogMetadata(catalogId);
        });
    }
});


/* -------------------------------------------------------
   Map Load Handler
------------------------------------------------------- */
map.on('load', async () => {
    // Initialize zoom display
    updateZoomDisplay();
    map.on('move', updateZoomDisplay);

    // Load fault traces
    try {
        await initFaultOverlay(map, CFM_TRACE_URL_2D, {
            lineColor: '#dc2626',
            lineOpacity: 0.7,
            initialVisibility: 'visible'
        });
        console.log('✅ Loaded CRESCENT fault traces');
    } catch (error) {
        console.error('❌ Error loading fault traces:', error);
    }

    // Add Cascadia study region boundary
    map.addSource('cascadia-boundary', {
        type: 'geojson',
        data: {
            type: 'Feature',
            geometry: {
                type: 'Polygon',
                coordinates: [[
                    [-130, 39],
                    [-116, 39],
                    [-116, 52],
                    [-130, 52],
                    [-130, 39]
                ]]
            }
        }
    });

    map.addLayer({
        id: 'cascadia-line',
        type: 'line',
        source: 'cascadia-boundary',
        paint: {
            'line-color': '#00FFFF',
            'line-width': 1.5,
            'line-opacity': 0.8
        }
    });

    // Click on Cascadia boundary to show info
    map.on('click', 'cascadia-line', (e) => {
        const coords = e.lngLat;
        
        const popupHTML = `
            <div style="font-family: Inter, sans-serif; padding: 8px;">
                <div style="font-weight: 700; font-size: 14px; color: #0b4a53; margin-bottom: 6px;">
                    CRESCENT Reporting Boundary
                </div>
                <div style="font-size: 12px; color: #64748b; line-height: 1.5;">
                    Events may occur beyond this region
                </div>
            </div>
        `;
        
        new maplibregl.Popup({ 
            closeButton: false,
            closeOnClick: true,
            maxWidth: '250px'
        })
            .setLngLat(coords)
            .setHTML(popupHTML)
            .addTo(map);
    });
    
    // Cursor pointer on boundary hover
    map.on('mouseenter', 'cascadia-line', () => {
        map.getCanvas().style.cursor = 'pointer';
    });
    
    map.on('mouseleave', 'cascadia-line', () => {
        map.getCanvas().style.cursor = '';
    });

    // Load catalog metadata and initial earthquake data
    catalogsData = await loadCatalogs();
    window.catalogsData = catalogsData;

    // If the user was just on the 3D view, restore whichever catalog they
    // had picked there so switching views does not lose selection.
    try {
        const saved = sessionStorage.getItem('eqSelectedCatalog');
        const sel = document.getElementById('catalog-select');
        if (saved && sel && Array.from(sel.options).some(o => o.value === saved)) {
            sel.value = saved;
        }
    } catch (_) { /* storage unavailable */ }

    const initialCatalogId = Number(document.getElementById('catalog-select').value || 2);
    updateCatalogMetadata(initialCatalogId);

    const initial = await loadEarthquakes(initialCatalogId, 50000);
    currentEarthquakeData = initial;

    map.addSource('earthquakes', {
    type: 'geojson',
    data: initial,
    cluster: true,
    clusterMaxZoom: 5,
    clusterRadius: 30
    });

    //  AFTER base source/layer exists
    initCompareMode(map, catalogsData);



    // Add cluster circle layer
    map.addLayer({
        id: 'eq-clusters',
        type: 'circle',
        source: 'earthquakes',
        filter: ['has', 'point_count'],
        paint: {
            'circle-color': [
                'step',
                ['get', 'point_count'],
                '#51bbd6',
                100, '#3b9fc4',
                750, '#2a7db3'
            ],
            'circle-radius': [
                'step',
                ['get', 'point_count'],
                20,
                100, 30,
                750, 40
            ],
            'circle-opacity': 0.85,
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff'
        }
    });

    // Add cluster count labels
    map.addLayer({
        id: 'eq-cluster-count',
        type: 'symbol',
        source: 'earthquakes',
        filter: ['has', 'point_count'],
        layout: {
            'text-field': '{point_count_abbreviated}',
            'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
            'text-size': 12
        },
        paint: { 'text-color': '#ffffff' }
    });

    // Add individual earthquake points
    map.addLayer({
        id: 'eq-points',
        type: 'circle',
        source: 'earthquakes',
        filter: ['!', ['has', 'point_count']],
        paint: {
            'circle-color': [
                'case',
                ['!=', ['get', 'depth'], null],
                [
                    'step',
                    ['get', 'depth'],
                    '#fbbf24', 20,
                    '#f97316', 40,
                    '#dc2626'
                ],
                '#999999'
            ],
            'circle-radius': [
                'case',
                ['!=', ['get', 'mag'], null],
                ['interpolate', ['exponential', 0.5], ['get', 'mag'], -1, 2, 0, 3, 1, 4, 2, 5, 3, 7, 4, 10, 5, 14, 6, 20, 7, 28],
                4
            ],
            'circle-opacity': 0.7,
            'circle-stroke-width': 0.5,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-opacity': 0.5
        }
    });

    // Click cluster to zoom in
    map.on('click', 'eq-clusters', e => {
        const f = map.queryRenderedFeatures(e.point, { layers: ['eq-clusters'] });
        const cid = f[0].properties.cluster_id;

        map.getSource('earthquakes').getClusterExpansionZoom(cid, (err, zoom) => {
            if (err) return;
            map.easeTo({ center: f[0].geometry.coordinates, zoom });
        });
    });

    // Click individual point to show popup
    map.on('click', 'eq-points', e => {
        const feature = e.features[0];
        const p = feature.properties;
        const coords = feature.geometry.coordinates;
        
        // Format date/time in GMT (UTC)
        const date = new Date(p.origin_time);
        const dateStr = date.toISOString().split('T')[0];
        const timeStr = date.toISOString().split('T')[1].slice(0, 8);
        
        // Build uncertainty section if available
        let uncertaintyHTML = '';
        if (p.horizontal_error_km || p.vertical_error_km) {
            uncertaintyHTML = `
                <div style="margin-top: 12px; padding-top: 12px; border-top: 2px solid #0e7490;">
                    <div style="font-weight: 700; font-size: 13px; color: #0b4a53; margin-bottom: 8px;">Location Uncertainty</div>
                    <div style="display: flex; flex-direction: column; gap: 8px; font-size: 13px;">
                        ${p.horizontal_error_km ? `
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <span style="color: #0e7490; font-weight: 600;">Horizontal:</span>
                            <span style="color: #334155; font-weight: 500;">${p.horizontal_error_km.toFixed(2)} km</span>
                        </div>
                        ` : ''}
                        ${p.vertical_error_km ? `
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <span style="color: #0e7490; font-weight: 600;">Vertical:</span>
                            <span style="color: #334155; font-weight: 500;">${p.vertical_error_km.toFixed(2)} km</span>
                        </div>
                        ` : ''}
                    </div>
                </div>
            `;
        }
        
        const popupHTML = `
            <div style="font-family: Inter, sans-serif; min-width: 200px; padding: 4px;">
                <div style="font-weight: 700; font-size: 14px; color: #0b4a53; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 2px solid #0e7490;">
                    View Event Details
                </div>
                <div style="display: flex; flex-direction: column; gap: 8px; font-size: 13px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Date (UTC):</span>
                        <span style="color: #334155; font-weight: 500;">${dateStr}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Time (UTC):</span>
                        <span style="color: #334155; font-weight: 500;">${timeStr}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Latitude:</span>
                        <span style="color: #334155; font-weight: 500;">${coords[1].toFixed(4)}°</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Longitude:</span>
                        <span style="color: #334155; font-weight: 500;">${coords[0].toFixed(4)}°</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Depth:</span>
                        <span style="color: #334155; font-weight: 500;">${p.depth.toFixed(1)} km</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Magnitude:</span>
                        <span style="color: #334155; font-weight: 500;">${p.mag ? parseFloat(p.mag).toFixed(1) : 'N/A'}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #0e7490; font-weight: 600;">Stations:</span>
                        <span style="color: #334155; font-weight: 500;">${p.nsta ? p.nsta : 'N/A'}</span>
                    </div>
                </div>
                ${uncertaintyHTML}
            </div>
        `;
        
        // Remove any existing popups
        const existingPopups = document.getElementsByClassName('maplibregl-popup');
        if (existingPopups.length) {
            while(existingPopups[0]) {
                existingPopups[0].remove();
            }
        }
        
        new maplibregl.Popup({ 
            closeButton: true,
            closeOnClick: true,
            closeOnMove: false,
            maxWidth: '280px',
            className: 'custom-popup'
        })
            .setLngLat(coords)
            .setHTML(popupHTML)
            .addTo(map);
    });

    // Change cursor on hover
    ['eq-clusters', 'eq-points'].forEach(layer => {
        map.on('mouseenter', layer, () => map.getCanvas().style.cursor = 'pointer');
        map.on('mouseleave', layer, () => map.getCanvas().style.cursor = '');
    });

    // Initialize filters
    initFilters(map);
    
    // Initialize analytics panel
    initAnalytics();
    updateAnalytics(initial.features);
    
    // Auto-adjust depth scale
    updateDepthScale(initial.features);

    // Initialize depth settings panel
    initDepthSettings();

    // Add layers control
    map.addControl(new LayersControl(), 'top-right');
});

/* -------------------------------------------------------
   Export Functions
------------------------------------------------------- */
window.downloadFilteredData = function (format) {
    const source = map.getSource('earthquakes');
    if (!sourceFeatures(source)) {
        alert('No earthquake data loaded.');
        return;
    }
    
    const features = sourceFeatures(source);
    
    if (!features.length) {
        alert('No earthquakes in current dataset.');
        return;
    }
    
    console.log(`📥 Exporting ${features.length} earthquakes...`);
    
    if (format === 'geojson') downloadAsGeoJSON(features);
    if (format === 'csv') downloadAsCSV(features);
};

function downloadAsGeoJSON(features) {
    const geojson = {
        type: 'FeatureCollection',
        features: features.map(f => {
            const { time, ...cleanProperties } = f.properties;
            return {
                type: 'Feature',
                geometry: f.geometry,
                properties: cleanProperties
            };
        })
    };

    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cascadia-earthquakes-${new Date().toISOString().split('T')[0]}.geojson`;
    a.click();
    reportExport('GeoJSON', a.download, features.length, blob.size);
}

/* Confirm an export in the status pill: the browser saves the file without any sign of its own. */
function reportExport(kind, filename, events, bytes) {
    const size = bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
    island.done(`${kind} saved`, { title: filename, value: events.toLocaleString(), unit: 'events exported', note: size });
}

function downloadAsCSV(features) {
    const headers = [
        'evid','latitude','longitude','depth_km','magnitude','mag_type',
        'origin_time','region','nsta','gap','horizontal_error','vertical_error'
    ];

    let csv = headers.join(',') + '\n';

    features.forEach(f => {
        const p = f.properties;
        const [lon, lat] = f.geometry.coordinates;

        csv += [
            p.id || '',
            lat.toFixed(4),
            lon.toFixed(4),
            p.depth?.toFixed(4) || '',  
            p.mag?.toFixed(4) ?? '',    
            p.mag_type || '',           
            p.origin_time || '',
            `"${p.region}"`,
            p.nsta ?? '',
            p.gap ?? '',
            p.horizontal_error?.toFixed(4) ?? '',  
            p.vertical_error?.toFixed(4) ?? ''
        ].join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cascadia-earthquakes-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    reportExport('CSV', a.download, features.length, blob.size);
}

// Fault toggle button
const faultToggle = document.getElementById('toggle-faults');
if (faultToggle) {
    let faultsVisible = true;
    faultToggle.addEventListener('click', () => {
        faultsVisible = !faultsVisible;
        setFaultsVisible(map, faultsVisible);
        faultToggle.style.opacity = faultsVisible ? '1' : '0.5';
    });
}

//  Make setFaultsVisible global for LayersControl
window.setFaultsVisible = setFaultsVisible;