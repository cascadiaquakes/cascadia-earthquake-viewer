"""Renders docs/architecture.png for the README.

    pip install diagrams          # needs the Graphviz `dot` binary on PATH
    python docs/architecture.py

Three flows, one color each: requests (blue), deploys (orange), backup and restore (green).
The background is white so labels stay legible in GitHub's dark theme.
"""
import sys
from diagrams import Cluster, Diagram, Edge
from diagrams.aws.compute import EC2ContainerRegistry
from diagrams.aws.network import CloudFront
from diagrams.aws.storage import SimpleStorageServiceS3Bucket
from diagrams.onprem.ci import GithubActions
from diagrams.onprem.client import Users
from diagrams.onprem.container import Docker
from diagrams.onprem.database import PostgreSQL

OUT = sys.argv[1] if len(sys.argv) > 1 else "docs/architecture"
REQ, DEP, BAK = "#257de0", "#f47230", "#00b894"
FONT = "Helvetica"

def swatch(color):
    return f'<td width="34" height="8" fixedsize="true" bgcolor="{color}"></td>'


LEGEND = (
    '<<table border="0" cellborder="0" cellspacing="8" cellpadding="2">'
    '<tr><td colspan="6"><font point-size="26"><b>Cascadia Earthquake Catalog Viewer</b></font></td></tr>'
    f'<tr>{swatch(REQ)}<td align="left"><font point-size="16">user request</font></td>'
    f'{swatch(DEP)}<td align="left"><font point-size="16">deploy from GitHub Actions</font></td>'
    f'{swatch(BAK)}<td align="left"><font point-size="16">database backup and restore</font></td></tr>'
    "</table>>"
)
GRAPH = {"bgcolor": "white", "pad": "0.8", "nodesep": "0.9", "ranksep": "1.5", "splines": "spline",
         "labelloc": "t", "label": LEGEND, "fontname": FONT}
NODE = {"fontsize": "14", "fontname": FONT}
EDGE = {"fontsize": "13", "fontname": FONT, "penwidth": "2.2"}


def box(title, fill, line):
    return {"label": title, "fontsize": "16", "fontname": f"{FONT}-Bold", "fontcolor": "#1f2d3d", "bgcolor": fill,
            "pencolor": line, "penwidth": "1.6", "margin": "22", "style": "rounded"}


def req(label): return Edge(label=label, color=REQ, fontcolor=REQ)
def dep(label): return Edge(label=label, color=DEP, fontcolor=DEP, style="dashed", constraint="false")
def bak(label): return Edge(label=label, color=BAK, fontcolor=BAK, style="dotted")


with Diagram("", filename=OUT, show=False, direction="LR", graph_attr=GRAPH, node_attr=NODE, edge_attr=EDGE):
    users = Users("Researchers\nweb browser")

    with Cluster("AWS", graph_attr=box("AWS  us-west-2", "#f7f9fb", "#9aa7b4")):
        cdn = CloudFront("CloudFront\neqcat.cascadiaquakes.org\nHTTPS + security headers")
        site = SimpleStorageServiceS3Bucket("S3 static site\nVite bundle")

        with Cluster("EC2", graph_attr=box("EC2 t3.large, Docker Compose", "#eaf2fb", "#257de0")):
            martin = Docker("Martin tile server\nmartin-eq :3000")
            api = Docker("Express API\napi-eq :3002")
            db = PostgreSQL("PostGIS 16 / 3.4\npostgis-eq\nno public port")

        ecr = EC2ContainerRegistry("ECR\neq-api image")
        dumps = SimpleStorageServiceS3Bucket("S3 backups\nnewest 14 dumps")

    gha = GithubActions("GitHub Actions\nmanual prod deploys")

    users >> req("HTTPS") >> cdn
    cdn >> req("/*  cached") >> site
    cdn >> req("/tiles_zxy/*  vector tiles") >> martin
    cdn >> req("/api/*  JSON") >> api
    martin >> req("SQL") >> db
    api >> req("SQL") >> db

    gha >> dep("build bundle, sync") >> site
    # Label sits at the ECR end so it is not read as part of the user request arrow it crosses.
    gha >> Edge(headlabel="build + push image  ", color=DEP, fontcolor=DEP, style="dashed", constraint="false",
                labeldistance="8", labelangle="-50") >> ecr
    ecr >> dep("pull and restart") >> api

    db >> bak("nightly pg_dump") >> dumps
    dumps >> bak("restore on a new instance") >> db
