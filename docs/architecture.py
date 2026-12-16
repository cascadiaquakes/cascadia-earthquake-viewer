"""Renders docs/architecture.png for the README.

    pip install diagrams          # needs the Graphviz `dot` binary on PATH
    python docs/architecture.py

Background is explicitly white so the dark node labels stay legible in
GitHub's dark theme. A transparent background renders dark-on-dark there.
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.aws.compute import EC2ContainerRegistry
from diagrams.aws.network import CloudFront
from diagrams.aws.storage import SimpleStorageServiceS3Bucket
from diagrams.onprem.ci import GithubActions
from diagrams.onprem.client import Client, Users
from diagrams.onprem.container import Docker
from diagrams.onprem.database import PostgreSQL

GRAPH_ATTR = {
    "bgcolor": "white",
    "fontsize": "22",
    "fontname": "Helvetica-Bold",
    "pad": "0.7",
    "nodesep": "1.1",
    "ranksep": "2.0",
    "splines": "spline",
    "labelloc": "t",
}
NODE_ATTR = {"fontsize": "15", "fontname": "Helvetica"}
EDGE_ATTR = {"fontsize": "14", "fontname": "Helvetica"}

with Diagram(
    "Cascadia Earthquake Catalog Viewer",
    filename="docs/architecture",
    show=False,
    direction="LR",
    graph_attr=GRAPH_ATTR,
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    users = Users("Researchers")
    browser = Client("Browser\nMapLibre 2D · Cesium 3D")

    cdn = CloudFront("CloudFront\neqcat.cascadiaquakes.org")

    site = SimpleStorageServiceS3Bucket("S3 static hosting\nVite bundle")

    with Cluster(
        "EC2 t3.large  ·  public subnet  ·  docker compose",
        graph_attr={
            "fontsize": "16",
            "fontname": "Helvetica-Bold",
            "fontcolor": "#1F3F44",
            "bgcolor": "#EAF4F6",
            "penwidth": "1.4",
            "margin": "26",
        },
    ):
        martin = Docker("Martin tiles server\nmartin-eq  :3000")
        api = Docker("Express API\napi-eq  :3002")
        db = PostgreSQL("PostGIS 16-3.4\npostgis-eq\ninternal only")

        martin >> Edge(label="Query") >> db
        api >> Edge(label="Query") >> db

    gha = GithubActions("GitHub Actions\nOIDC")
    ecr = EC2ContainerRegistry("ECR\neq-api:latest")
    backups = SimpleStorageServiceS3Bucket("S3 temp/\npg_dump backups")

    # Request path. Each CloudFront behaviour is labelled with its cache policy,
    # because the two dynamic origins deliberately bypass the cache.
    users >> browser >> Edge(label="HTTPS") >> cdn
    cdn >> Edge(label="/*\ncached") >> site
    cdn >> Edge(label="/tiles_zxy/*\nvector tiles") >> martin
    cdn >> Edge(label="/api/*\nGeoJSON") >> api

    # Build and data paths.
    gha >> Edge(label="build + push", style="dashed") >> ecr
    ecr >> Edge(label="pulled on boot", style="dashed") >> api
    db >> Edge(label="pg_dump", style="dashed") >> backups
