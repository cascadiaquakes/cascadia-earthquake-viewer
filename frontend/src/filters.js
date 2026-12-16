import noUiSlider from 'nouislider';
import { showLoading, hideLoading } from '../main.js';
import { island } from './island.js';
import { getApiUrl } from './config.js';

let currentFilters = {
    depth: [0, 100],
    magnitude: [-2, 10],
    horizontalError: 100,
    verticalError: 100,
    includeMissingUncertainty: true,
    startDate: null,
    endDate: null,
    minLat: null,
    maxLat: null,
    minLon: null,
    maxLon: null
};

let previewDebounceTimer = null;

export function initFilters(map) {
    initDepthSlider();
    initMagnitudeSlider();
    initUncertaintySliders();
    initDateInputs();
    initSpatialInputs(map); // Pass map for preview
    initButtons(map);
}

function initDepthSlider() {
    const slider = document.getElementById('depth-slider');
    if (!slider) return;
    
    noUiSlider.create(slider, {
        start: [0, 100],
        connect: true,
        range: { min: 0, max: 100 },
        step: 1
    });
    
    slider.noUiSlider.on('update', (values) => {
        document.getElementById('depth-min-val').textContent = Math.round(values[0]);
        document.getElementById('depth-max-val').textContent = Math.round(values[1]);
        currentFilters.depth = [parseFloat(values[0]), parseFloat(values[1])];
    });
}

function initMagnitudeSlider() {
    const slider = document.getElementById('magnitude-slider');
    if (!slider) return;
    
    noUiSlider.create(slider, {
        start: [-2, 10],
        connect: true,
        range: { min: -2, max: 10 },
        step: 0.1
    });
    
    slider.noUiSlider.on('update', (values) => {
        document.getElementById('mag-min-val').textContent = parseFloat(values[0]).toFixed(1);
        document.getElementById('mag-max-val').textContent = parseFloat(values[1]).toFixed(1);
        currentFilters.magnitude = [parseFloat(values[0]), parseFloat(values[1])];
    });
}

function initUncertaintySliders() {
    // Horizontal error slider
    const horizSlider = document.getElementById('horizontal-error-slider');
    if (horizSlider) {
        noUiSlider.create(horizSlider, {
            start: [100],
            connect: [true, false],
            range: { min: 0, max: 100 },
            step: 1
        });
        
        horizSlider.noUiSlider.on('update', (values) => {
            document.getElementById('horiz-error-val').textContent = Math.round(values[0]);
            currentFilters.horizontalError = parseFloat(values[0]);
        });
    }
    
    // Vertical error slider
    const vertSlider = document.getElementById('vertical-error-slider');
    if (vertSlider) {
        noUiSlider.create(vertSlider, {
            start: [100],
            connect: [true, false],
            range: { min: 0, max: 100 },
            step: 1
        });
        
        vertSlider.noUiSlider.on('update', (values) => {
            document.getElementById('vert-error-val').textContent = Math.round(values[0]);
            currentFilters.verticalError = parseFloat(values[0]);
        });
    }
    
    // Include missing uncertainty checkbox
    const checkbox = document.getElementById('include-missing-uncertainty');
    if (checkbox) {
        checkbox.addEventListener('change', (e) => {
            currentFilters.includeMissingUncertainty = e.target.checked;
        });
    }
}

function initDateInputs() {
    const startInput = document.getElementById('start-date');
    const endInput = document.getElementById('end-date');
    
    if (startInput && endInput) {
        const startPicker = flatpickr(startInput, {
            dateFormat: 'm/d/Y',
            allowInput: true,
            onChange: function(selectedDates, dateStr) {
                currentFilters.startDate = dateStr ? new Date(dateStr).toISOString().split('T')[0] : null;
                endPicker.set('minDate', dateStr);
            }
        });
        
        const endPicker = flatpickr(endInput, {
            dateFormat: 'm/d/Y',
            allowInput: true,
            onChange: function(selectedDates, dateStr) {
                currentFilters.endDate = dateStr ? new Date(dateStr).toISOString().split('T')[0] : null;
                startPicker.set('maxDate', dateStr);
            }
        });
    }
}

function initSpatialInputs(map) {
    const minLatInput = document.getElementById('min-lat');
    const maxLatInput = document.getElementById('max-lat');
    const minLonInput = document.getElementById('min-lon');
    const maxLonInput = document.getElementById('max-lon');
    
    // Debounced preview function
    const debouncedPreview = () => {
        clearTimeout(previewDebounceTimer);
        previewDebounceTimer = setTimeout(() => {
            previewSpatialBounds(map);
        }, 200); // 200ms debounce for smooth typing
    };
    
    if (minLatInput) {
        minLatInput.addEventListener('input', (e) => {
            currentFilters.minLat = e.target.value ? parseFloat(e.target.value) : null;
            debouncedPreview();
        });
    }
    
    if (maxLatInput) {
        maxLatInput.addEventListener('input', (e) => {
            currentFilters.maxLat = e.target.value ? parseFloat(e.target.value) : null;
            debouncedPreview();
        });
    }
    
    if (minLonInput) {
        minLonInput.addEventListener('input', (e) => {
            currentFilters.minLon = e.target.value ? parseFloat(e.target.value) : null;
            debouncedPreview();
        });
    }
    
    if (maxLonInput) {
        maxLonInput.addEventListener('input', (e) => {
            currentFilters.maxLon = e.target.value ? parseFloat(e.target.value) : null;
            debouncedPreview();
        });
    }
}

/* Preview spatial bounds in real-time (no data fetch) */
function previewSpatialBounds(map) {
    const { minLat, maxLat, minLon, maxLon } = currentFilters;
    
    // Only preview if all 4 values exist and are valid numbers
    if (!minLat || !maxLat || !minLon || !maxLon || 
        !Number.isFinite(minLat) || !Number.isFinite(maxLat) ||
        !Number.isFinite(minLon) || !Number.isFinite(maxLon)) {
        // Clear preview if incomplete
        clearSpatialBounds(map);
        return;
    }
    
    // Auto-swap if reversed (for preview only, don't modify inputs yet)
    let previewMinLat = minLat;
    let previewMaxLat = maxLat;
    let previewMinLon = minLon;
    let previewMaxLon = maxLon;
    
    if (minLat > maxLat) {
        [previewMinLat, previewMaxLat] = [maxLat, minLat];
    }
    if (minLon > maxLon) {
        [previewMinLon, previewMaxLon] = [maxLon, minLon];
    }
    
    const boundsPolygon = {
        type: 'Feature',
        geometry: {
            type: 'Polygon',
            coordinates: [[
                [previewMinLon, previewMinLat],
                [previewMaxLon, previewMinLat],
                [previewMaxLon, previewMaxLat],
                [previewMinLon, previewMaxLat],
                [previewMinLon, previewMinLat]
            ]]
        }
    };
    
    // If source exists, just update data (efficient)
    if (map.getSource('spatial-bounds')) {
        map.getSource('spatial-bounds').setData(boundsPolygon);
    } else {
        // First time: create source + layers
        map.addSource('spatial-bounds', {
            type: 'geojson',
            data: boundsPolygon
        });
        
        // Fill (semi-transparent)
        map.addLayer({
            id: 'spatial-bounds-fill',
            type: 'fill',
            source: 'spatial-bounds',
            paint: {
                'fill-color': '#0ea5e9',
                'fill-opacity': 0.1
            }
        });
        
        // Outline (dashed border)
        map.addLayer({
            id: 'spatial-bounds-line',
            type: 'line',
            source: 'spatial-bounds',
            paint: {
                'line-color': '#0ea5e9',
                'line-width': 2,
                'line-dasharray': [4, 2]
            }
        });
    }
}

/* Clear spatial bounds visualization */
function clearSpatialBounds(map) {
    if (map.getSource('spatial-bounds')) {
        if (map.getLayer('spatial-bounds-line')) map.removeLayer('spatial-bounds-line');
        if (map.getLayer('spatial-bounds-fill')) map.removeLayer('spatial-bounds-fill');
        map.removeSource('spatial-bounds');
    }
}

async function applyFiltersToMap(map, filters) {
    showLoading('Applying filters');
    
    // Auto-swap lat/lon if reversed (and update inputs permanently)
    if (filters.minLat && filters.maxLat && filters.minLat > filters.maxLat) {
        console.log('⚠️ Auto-swapping: Min Lat > Max Lat');
        [filters.minLat, filters.maxLat] = [filters.maxLat, filters.minLat];
        [currentFilters.minLat, currentFilters.maxLat] = [filters.maxLat, filters.minLat];
        document.getElementById('min-lat').value = filters.minLat;
        document.getElementById('max-lat').value = filters.maxLat;
    }
    
    if (filters.minLon && filters.maxLon && filters.minLon > filters.maxLon) {
        console.log('⚠️ Auto-swapping: Min Lon > Max Lon');
        [filters.minLon, filters.maxLon] = [filters.maxLon, filters.minLon];
        [currentFilters.minLon, currentFilters.maxLon] = [filters.maxLon, filters.minLon];
        document.getElementById('min-lon').value = filters.minLon;
        document.getElementById('max-lon').value = filters.maxLon;
    }
    
    // Update preview with swapped values
    previewSpatialBounds(map);
    
    const params = new URLSearchParams({
        catalog: document.getElementById('catalog-select').value,
        limit: 50000,
        minDepth: filters.depth[0],
        maxDepth: filters.depth[1]
    });
    
    // Only add magnitude if NOT default range
    if (filters.magnitude[0] > -2) {
        params.append('minMagnitude', filters.magnitude[0]);
    }
    if (filters.magnitude[1] < 10) {
        params.append('maxMagnitude', filters.magnitude[1]);
    }
    
    if (filters.startDate) params.append('startDate', filters.startDate);
    if (filters.endDate) params.append('endDate', filters.endDate);
    if (filters.minLat) params.append('minLat', filters.minLat);
    if (filters.maxLat) params.append('maxLat', filters.maxLat);
    if (filters.minLon) params.append('minLon', filters.minLon);
    if (filters.maxLon) params.append('maxLon', filters.maxLon);
    
    // Add uncertainty filters (only if not at max = 100)
    if (filters.horizontalError < 100) {
        params.append('maxHorizontalError', filters.horizontalError);
        params.append('includeMissingUncertainty', filters.includeMissingUncertainty);
    }
    if (filters.verticalError < 100) {
        params.append('maxVerticalError', filters.verticalError);
        params.append('includeMissingUncertainty', filters.includeMissingUncertainty);
    }
    
    console.log('🔄 Fetching filtered earthquakes...');
    
    try {
        const response = await fetch(getApiUrl(`/api/earthquakes?${params}`));
        const data = await response.json();
        
        const geojson = {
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
                    region: eq.region || 'N/A',
                    time: new Date(eq.origin_time).toLocaleString()
                }
            }))
        };
        
        map.getSource('earthquakes').setData(geojson);
        console.log(`✅ Loaded ${data.earthquakes.length} filtered earthquakes`);
        const count = data.earthquakes.length.toLocaleString();
        // At the request limit the true number of matches is unknown, so do not call it a match count.
        const capped = data.earthquakes.length >= 50000;
        island.done(capped ? `${count} events shown` : `${count} events match`, {
            title: 'Filtered view',
            value: count,
            unit: capped ? 'events shown' : 'events match',
            note: capped ? 'Limit reached. Narrow the filters to see every match.' : undefined,
        });
        
        // Update analytics with filtered data
        if (window.updateAnalytics) {
            window.updateAnalytics(geojson.features);
        }
        
    } catch (error) {
        console.error('❌ Error fetching filtered data:', error);
        island.fail('Could not apply filters');
    } finally {
        hideLoading();
    }
}

function initButtons(map) {
    const showAllBtn = document.getElementById('show-all');
    const applyBtn = document.getElementById('apply-filters');
    const resetBtn = document.getElementById('reset-filters');
    
    // Show All Events button
    if (showAllBtn) {
        showAllBtn.addEventListener('click', async () => {
            resetAllFilters();
            clearSpatialBounds(map);
            
            // Reload full catalog (loadEarthquakes handles loading state)
            const catalogId = document.getElementById('catalog-select').value;
            const allEvents = await window.loadEarthquakes(Number(catalogId), 50000);
            if (allEvents && map.getSource('earthquakes')) {
                map.getSource('earthquakes').setData(allEvents);
                
                // Update analytics with all events
                if (window.updateAnalytics) {
                    window.updateAnalytics(allEvents.features);
                }
            }
            
            console.log('✅ Showing all events');
        });
    }
    
    // Apply Filters button
    if (applyBtn) {
        applyBtn.addEventListener('click', () => {
            applyFiltersToMap(map, currentFilters);
        });
    }

    // Reset Filters button
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            resetAllFilters();
            clearSpatialBounds(map);
            
            // Reload full catalog without filters
            const catalogId = document.getElementById('catalog-select').value;
            window.switchCatalog(catalogId);
            
            console.log('✅ Filters reset');
        });
    }
}

function resetAllFilters() {
    const depthSlider = document.getElementById('depth-slider');
    const magSlider = document.getElementById('magnitude-slider');
    const horizSlider = document.getElementById('horizontal-error-slider');
    const vertSlider = document.getElementById('vertical-error-slider');
    
    if (depthSlider && depthSlider.noUiSlider) depthSlider.noUiSlider.set([0, 100]);
    if (magSlider && magSlider.noUiSlider) magSlider.noUiSlider.set([-2, 10]);
    if (horizSlider && horizSlider.noUiSlider) horizSlider.noUiSlider.set([100]);
    if (vertSlider && vertSlider.noUiSlider) vertSlider.noUiSlider.set([100]);
    
    document.getElementById('start-date').value = '';
    document.getElementById('end-date').value = '';
    document.getElementById('min-lat').value = '';
    document.getElementById('max-lat').value = '';
    document.getElementById('min-lon').value = '';
    document.getElementById('max-lon').value = '';
    
    const checkbox = document.getElementById('include-missing-uncertainty');
    if (checkbox) checkbox.checked = true;
    
    currentFilters = { 
        depth: [0, 100], 
        magnitude: [-2, 10],
        horizontalError: 100,
        verticalError: 100,
        includeMissingUncertainty: true,
        startDate: null, 
        endDate: null, 
        minLat: null, 
        maxLat: null, 
        minLon: null, 
        maxLon: null 
    };
}
