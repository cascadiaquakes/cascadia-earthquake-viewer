# Cascadia Earthquake Catalog Viewer

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.18636678.svg)](https://doi.org/10.5281/zenodo.18636678)
[![License: BSD-3-Clause](https://img.shields.io/badge/License-BSD_3--Clause-blue.svg)](LICENSE)

Interactive, web-based visualization tool for exploring curated earthquake catalogs across the Cascadia region.

**Live viewer:** https://eqcat.cascadiaquakes.org

This viewer is part of the **CRESCENT Earthquake Catalog ecosystem** and provides fast, interactive access to multiple published and curated seismic catalogs for research, exploration, and outreach.

---

## Documentation

Authoritative documentation for all earthquake catalogs lives in the CRESCENT Earthquake Catalog Jupyter Book:

**https://cascadiaquakes.github.io/earthquake_catalog_repository/**

The book covers:
- Detailed catalog descriptions and provenance
- Detection, association, and location methodologies
- Velocity models and processing workflows
- Reproducible notebooks and figures
- Guidance for extending and updating catalogs

> If you are looking for scientific details or catalog construction methods, start with the Jupyter Book above.

---

## Features

### 2D Interactive Map
- Clustering with circles showing event counts (zoom 0-14)
- Individual earthquake points at high zoom (14+) with depth-based coloring
- Satellite imagery basemap (Esri World Imagery)
- Smooth zoom transitions and cluster expansion on click

### 3D Globe (Cesium)
- Real-time 3D rendering with Cesium
- Terrain modes: Satellite / Dark
- Political boundaries overlay (US states, Canadian provinces)
- Draggable info boxes with detailed earthquake data
- Cascadia study region boundary box with corner labels

### Depth-Based Color Coding
- Yellow: Shallow (0-20 km)
- Orange: Medium (20-40 km)
- Red: Deep (40+ km)

### Filters
- **Depth range**: slider control (0-100 km)
- **Magnitude range**: slider control (0-10)
- **Date range**: calendar picker with validation (prevents invalid ranges)
- **Spatial bounds**: lat/lon bounding box for geographic filtering
- **Server-side**: all filters are processed by the API for performance

### Interactive Features
- Clustering for large datasets (auto-decluster on zoom)
- Click events to view detailed metadata
- Real-time catalog switching (279K events loaded in seconds)

### Analytics and Compare Mode

**Sampling strategy**
- Random sampling via `ORDER BY RANDOM()` (~900 ms for 10k events)
- Avoids temporal bias (no "newest-only" skew)
- Overlay catalogs: 10k event cap
- Primary catalog: 50k event cap

**Normalization**
- Histograms show **% of catalog**, not raw counts
- Enables fair comparison between catalogs of different sizes
- Y-axis: "% of Catalog" when comparing

**What we show:** distribution shapes (magnitude, depth, time), temporal coverage differences, structural patterns.

**What we don't claim:** absolute event rates, statistical significance, completeness analysis, catalog quality comparison.

### Data Export
- GeoJSON format (preserves all metadata and geometry)
- CSV format (tabular data with all attributes)
- Exports filtered earthquakes based on current filters
- Timestamped filenames for version control

---

## Data

The viewer currently supports **11 curated earthquake catalogs**, totaling **~1.9 million events**:

1. **Bostock et al. 2015**: LFEs (Southern Vancouver Island), 269K events
2. **Plourde et al. 2015**: Southern Cascadia, 6K events
3. **Stone et al. 2018**: Offshore Cascadia, 237 events
4. **Wech 2021**: Cascadia Tremor, 740K events
5. **Merrill et al. 2022**: Nootka Fault Zone, 92K events
6. **Ducellier & Creager 2022**: Southern Cascadia, 478K events
7. **Morton et al. 2023**: Cascadia Subduction Zone, 5K events
8. **Littel et al. 2023**: Queen Charlotte Triple Junction, 18K events
9. **Shelly et al. 2025**: Southern Cascadia LFEs, 61K events
10. **Hirao et al. 2025**: Mount St. Helens, 31K events
11. **Journeau et al. 2026**: Blanco Transform Fault, 30K events

All catalogs include peer-reviewed publication DOI links accessible in the viewer.

---

## Technology Stack

| Component | Technology | Version |
|-----------|-----------|---------|
| Frontend Build | Vite | 7.3 |
| 2D Mapping | MapLibre GL JS | 5.24 |
| 3D Visualization | CesiumJS | Latest |
| Backend API | Node.js + Express | 18+ |
| Database | PostgreSQL + PostGIS | 16 / 3.4 |
| Tile Server | Martin | 1.16.1 (pinned) |
| Container Platform | Docker Compose | Latest |
| Infrastructure | AWS CDK (Python) | 2 |
| Hosting | S3 + CloudFront | n/a |

---

## Architecture Overview

![Architecture](docs/architecture.png)

CloudFront at `eqcat.cascadiaquakes.org` fans out to three origins by path:

| Path | Origin | Caching |
|------|--------|---------|
| `/*` | S3 `crescent-react-hosting` (static Vite bundle) | Cached |
| `/api/*` | `api-eq` on EC2, port 3002 | Disabled |
| `/tiles_zxy/*` | `martin-eq` on EC2, port 3000 | Disabled |

The backend is a single `t3.large` in a public subnet running three containers under Docker Compose on a private bridge network. `postgis-eq` exposes no ports and is reachable only by the other two containers. The `api-eq` image is pulled from ECR on boot. Martin comes from the public MapLibre image, pinned to a release that supports the PostGIS version in use.

Database state is not managed by CDK. The data lives on the instance's root disk, so a fresh instance starts with an empty database. A nightly job dumps the database to `s3://crescent-react-hosting/temp/nightly/`, and a new instance restores the newest dump on boot. See [CICD_SETUP.md](CICD_SETUP.md) under Database Recovery. The base image is pinned in the stack so an infrastructure deploy does not replace the instance by surprise. Take a dump right after adding a catalog instead of waiting for the nightly run.

The diagram is generated from [docs/architecture.py](docs/architecture.py). To regenerate after an infrastructure change:

```bash
pip install diagrams          # also needs the Graphviz `dot` binary on PATH
python docs/architecture.py   # writes docs/architecture.png
```

## Running Locally

### Prerequisites

- Node.js 18+ (LTS)
- Docker Desktop (latest)
- Git

### Installation

**1. Clone the repository**
```bash
git clone https://github.com/cascadiaquakes/cascadia-earthquake-viewer.git
cd cascadia-earthquake-viewer
```

**2. Start backend services**
```bash
cd backend
docker-compose up -d
```

**3. Start the API server**
```bash
cd backend
npm install
npm start
```

**4. Start the frontend**
```bash
cd frontend
npm install
npm run dev
```

**5. Open the application**
- 2D Map: http://localhost:5173
- 3D Globe: http://localhost:5173/viewer3d.html
- API: http://localhost:3002

### Environment Variables

**Frontend (`.env`):**
```env
VITE_CESIUM_TOKEN=your_cesium_token_here
```

**Backend (`.env`):**
```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=gis
DB_USER=postgres
DB_PASSWORD=postgres
PORT=3002
```

### Development Commands

**Frontend:**
```bash
cd frontend
npm run dev          # Start dev server with hot reload
npm run build        # Production build
npm run preview      # Preview production build
```

**Backend:**
```bash
cd backend

# Docker services
docker-compose up -d           # Start PostgreSQL
docker-compose down            # Stop services
docker-compose logs -f         # View logs

# API server
npm start                      # Start Express server
npm run dev                    # Start with nodemon (auto-restart)

# Database access
docker exec -it postgis-eq psql -U postgres -d gis
```

### Data Import

To import earthquake data:

```bash
cd backend
node scripts/import-earthquakes.js
```

Expected data format (CSV):
```
evid,latitude,longitude,depth,magnitude,origin_time,region,nsta,gap,max_err
20181120205341,45.123,-123.456,25.3,2.1,2018-11-20T20:53:41,W1,12,85.5,2.1
```

---

## Project Structure

```text
cascadia-earthquake-viewer/
├── backend/
│   ├── src/
│   │   ├── cesium3d.js         # Backend logic for 3D tiles
│   │   └── main.js             # API entry point
│   ├── api.js                  # Express API handlers
│   ├── config.yaml             # Martin Tile Server configuration
│   ├── eq-style.json           # Vector tile style definition
│   ├── Dockerfile              # Backend container definition
│   ├── docker-compose.yml      # Local development stack (DB + Backend)
│   ├── package.json            # Node dependencies
│   └── *.pbf                   # Local map tile cache/test files
│
├── frontend/
│   ├── public/
│   │   ├── geojson/            # Static data (US States, Canada provinces)
│   │   └── vite.svg
│   ├── src/
│   │   ├── maplibre/           # 2D MapLibre logic folder
│   │   │   ├── baselayer.js    # Base map configurations
│   │   │   ├── config.js       # Map constants and settings
│   │   │   ├── layers.js       # Layer management
│   │   │   └── viewer.js       # Viewer initialization
│   │   ├── analytics.js        # Insights on analytics
│   │   ├── cesium3d.js         # Frontend Cesium 3D logic
│   │   ├── config.js           # Frontend global config
│   │   ├── earthquake-filters-config.js # Filter UI settings
│   │   ├── filter-builder.js   # Logic to construct API queries
│   │   ├── filters.js          # Filter event listeners
│   │   ├── resize.js           # Window resize handlers
│   │   └── style.css           # Global application styles
│   ├── index.html              # Main entry point (2D Viewer)
│   ├── viewer3d.html           # Entry point for 3D Viewer
│   ├── main.js                 # Frontend application bootstrap
│   └── vite.config.js          # Vite build configuration
│
├── eq-infra/                   # AWS CDK Infrastructure as Code
│   ├── eq_infra/
│   │   ├── earthquake_stack.py # Defines AWS resources (EC2, RDS, VPC)
│   │   └── eq_infra_stack.py   # Infrastructure stack definition
│   ├── app.py                  # CDK Application entry point
│   ├── cdk.json                # CDK Context and settings
│   └── requirements.txt        # Python dependencies for CDK
│
├── docker-compose.yml          # Root orchestration
└── README.md                   # Project documentation
```

---

## API Endpoints

### GET `/api/earthquakes`

Fetch earthquake data with optional filters.

**Query Parameters:**
- `limit` (default: 10000) - Maximum number of events
- `minDepth` (default: 0) - Minimum depth in km
- `maxDepth` (default: 100) - Maximum depth in km
- `regions` (default: all) - Comma-separated region codes (W1,W2,W3,E1,E2,E3)
- `minStations` (default: 3) - Minimum number of recording stations
- `maxError` (default: 100) - Maximum location error in km
- `maxGap` (default: 360) - Maximum azimuthal gap in degrees

**Example:**
```bash
curl "http://localhost:3002/api/earthquakes?minDepth=20&maxDepth=40&regions=W1,W2&limit=5000"
```

**Response:**
```json
{
  "count": 5000,
  "earthquakes": [
    {
      "evid": "20181120205341",
      "latitude": 45.123,
      "longitude": -123.456,
      "depth": 25.3,
      "magnitude": 2.1,
      "origin_time": "2018-11-20T20:53:41.000Z",
      "region": "W1",
      "nsta": 12,
      "gap": 85.5,
      "max_err": 2.1
    }
  ]
}
```

---

## Database Schema

### `earthquake.events` Table

| Column | Type | Description |
|--------|------|-------------|
| evid | TEXT | Unique event identifier |
| latitude | FLOAT | Latitude (WGS84) |
| longitude | FLOAT | Longitude (WGS84) |
| depth | FLOAT | Depth in kilometers |
| magnitude | FLOAT | Event magnitude (optional) |
| origin_time | TIMESTAMP | Event time (UTC) |
| region | TEXT | Geographic region (W1-W3, E1-E3) |
| nsta | INTEGER | Number of recording stations |
| gap | FLOAT | Azimuthal gap (degrees) |
| max_err | FLOAT | Location error (km) |
| geom | GEOMETRY | PostGIS point geometry |

**Spatial index:** GIST index on `geom` for fast spatial queries.

---

## Deployment

Pull requests run CI (frontend build, backend Docker image, CDK synth). Production deploys of the frontend, backend and infrastructure are manual GitHub Actions workflows with a confirmation gate, authenticated to AWS through OIDC (no stored keys). The frontend is served from S3 + CloudFront and the API and tile server run on EC2.

See [CICD_SETUP.md](CICD_SETUP.md) for the full pipeline, environments and database recovery.

---

## Troubleshooting

### Backend

**PostgreSQL won't start:**
```bash
docker-compose down -v
docker-compose up -d
```

**API not responding:**
```bash
# Check if running
curl http://localhost:3002/api/earthquakes?limit=1

# Check logs
cd backend
npm start
```

**No earthquake data:**
```bash
cd backend
node scripts/import-earthquakes.js
```

### Frontend

**Map not loading:**
- Hard refresh: `Ctrl + Shift + R`
- Check the browser console (F12) for errors
- Verify the backend is running: `curl http://localhost:3002/api/earthquakes?limit=1`

**3D view blank:**
- Verify the Cesium token in the `.env` file
- Check that your browser supports WebGL: https://get.webgl.org/

**Clusters not showing:**
- Zoom out (clusters appear at zoom 0-14)
- Check that data loaded in the browser console

---

## Performance

**Optimizations:**
- 2D clustering reduces rendering from 279K to ~50-100 visible elements
- 3D view limits to 10K points by default (adjustable via filters)
- Spatial indexing for sub-second database queries
- Gzip compression for API responses
- Cesium request render mode for better 3D performance

**Recommended limits:**
- 2D: no limit (clustering handles it)
- 3D: 10,000 points (default, can increase to 50,000 on powerful machines)

---

## How to Cite

If you use the viewer or its code, please cite:

> Marfo, W., Thomas, A., Bachelot, L., Journeau, C., Ni, Y., Hirao, B., & Trugman, D. (2026). *The Cascadia Region Earthquake Science Center (CRESCENT) Earthquake Catalog Repository and Viewer* (v1.0.0). Zenodo. https://doi.org/10.5281/zenodo.18636678

Please also cite the original publication for each catalog you use. Their DOIs are linked in the viewer and in the [Jupyter Book](https://cascadiaquakes.github.io/earthquake_catalog_repository/).

---

## License

This project is licensed under the BSD 3-Clause License. See [LICENSE](LICENSE).

---

## Contacts

- **William Marfo**, University of California, Davis: [wmarfo@ucdavis.edu](mailto:wmarfo@ucdavis.edu)
- **Amanda M. Thomas**, University of California, Davis: [amthom@ucdavis.edu](mailto:amthom@ucdavis.edu)
- **Loïc Bachelot**, University of Oregon: [lbachelo@uoregon.edu](mailto:lbachelo@uoregon.edu)

For bugs or feature requests, please [open an issue](https://github.com/cascadiaquakes/cascadia-earthquake-viewer/issues).

---

## Acknowledgments

<table>
  <tr>
    <td align="center" valign="middle">
      <img src="https://raw.githubusercontent.com/cascadiaquakes/.github/main/assets/crescent-circle.png" alt="CRESCENT Logo" width="150" />
    </td>
    <td align="center" valign="middle">
      <img src="https://raw.githubusercontent.com/cascadiaquakes/.github/main/assets/nsf-logo.png" alt="NSF Logo" width="450" />
    </td>
  </tr>
</table>

This project is supported by the National Science Foundation through the Cascadia Region Earthquake Science Center (CRESCENT), Cooperative Agreement EAR-2225286. We thank the many researchers who contributed the earthquake catalogs and methodological advances that make this viewer possible.

- **Earthquake data:** Pacific Northwest Seismic Network and the catalog authors listed above
- **Basemap:** Esri World Imagery
- **3D engine:** CesiumJS
