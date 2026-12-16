from aws_cdk import (
    Stack,
    aws_ec2 as ec2,
    aws_s3 as s3,
    aws_cloudfront as cloudfront,
    aws_certificatemanager as acm,
    aws_cloudfront_origins as origins,
    aws_iam as iam,
    CfnOutput,
)
from constructs import Construct


class EarthquakeStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs):
        super().__init__(scope, construct_id, **kwargs)

        # Import existing VPC
        vpc = ec2.Vpc.from_lookup(
            self,
            "ExistingVpc",
            vpc_id="vpc-0e7aacf72d6e093e7",
        )

        # Security group for backend EC2 instance
        backend_sg = ec2.SecurityGroup(
            self,
            "BackendSecurityGroup",
            vpc=vpc,
            description="Security group for backend Docker server",
            allow_all_outbound=True,
        )

        # Allow inbound traffic for Martin tile server (port 3000)
        backend_sg.add_ingress_rule(
            ec2.Peer.any_ipv4(),
            ec2.Port.tcp(3000),
            "Martin tile server"
        )

        # Allow inbound traffic for API server (port 3002)
        backend_sg.add_ingress_rule(
            ec2.Peer.any_ipv4(),
            ec2.Port.tcp(3002),
            "API server"
        )

        # IAM role for EC2 instance with SSM, ECR, and S3 access.
        #
        # S3ReadOnlyAccess was attached manually to this role before this
        # commit; declaring it here so a future cdk deploy doesn't strip it.
        # The inline S3WriteDumpsToTemp policy lets the cron job that pushes
        # nightly pg_dump output up to s3://crescent-react-hosting/temp/
        # actually call PutObject. Scope is intentionally tight: writes are
        # confined to the temp/ prefix, deletes used for retention rotation
        # are also bound there.
        backend_role = iam.Role(
            self,
            "BackendRole",
            assumed_by=iam.ServicePrincipal("ec2.amazonaws.com"),
            managed_policies=[
                iam.ManagedPolicy.from_aws_managed_policy_name(
                    "AmazonSSMManagedInstanceCore"
                ),
                iam.ManagedPolicy.from_aws_managed_policy_name(
                    "AmazonEC2ContainerRegistryReadOnly"
                ),
                iam.ManagedPolicy.from_aws_managed_policy_name(
                    "AmazonS3ReadOnlyAccess"
                ),
            ],
            inline_policies={
                "S3WriteDumpsToTemp": iam.PolicyDocument(
                    statements=[
                        iam.PolicyStatement(
                            effect=iam.Effect.ALLOW,
                            actions=[
                                "s3:PutObject",
                                "s3:AbortMultipartUpload",
                                "s3:DeleteObject",
                            ],
                            resources=[
                                "arn:aws:s3:::crescent-react-hosting/temp/*",
                            ],
                        ),
                    ],
                ),
            },
        )

        # User data script to bootstrap EC2 instance
        user_data = ec2.UserData.for_linux()
        user_data.add_commands(
            "#!/bin/bash",
            "set -e",
            "exec > >(tee /var/log/user-data.log) 2>&1",

            # Install Docker and Git
            "yum update -y",
            "yum install -y docker git",
            "systemctl enable docker",
            "systemctl start docker",
            "usermod -aG docker ec2-user",

            # Install Docker Compose
            "curl -L https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m) -o /usr/local/bin/docker-compose",
            "chmod +x /usr/local/bin/docker-compose",

            # Clone application repository
            "cd /home/ec2-user",
            "rm -rf cascadia-earthquake-viewer || true",
            "git clone https://github.com/cascadiaquakes/cascadia-earthquake-viewer.git",
            "chown -R ec2-user:ec2-user cascadia-earthquake-viewer",
            "cd cascadia-earthquake-viewer",

            # Authenticate to ECR so docker-compose can pull api-eq:latest. Without
            # this step, "docker-compose up" fails with "no basic auth credentials"
            # for 818214664804.dkr.ecr.us-west-2.amazonaws.com/eq-api:latest, and
            # none of the containers start. Caught the hard way on 2026-06-12 when
            # an instance replacement left prod down until the login was run
            # manually via SSM.
            "sudo -u ec2-user bash -c 'aws ecr get-login-password --region us-west-2 | docker login --username AWS --password-stdin 818214664804.dkr.ecr.us-west-2.amazonaws.com'",

            # Start Docker Compose services using production compose.
            #
            # NOTE on database state: the postgis-eq container starts with an
            # empty database. On a fresh instance the operator must restore
            # from the latest pg_dump in s3://crescent-react-hosting/temp/
            # (see CICD_SETUP.md "Database Recovery"). We deliberately do NOT
            # auto-restore from user-data: a CDK deploy that triggers instance
            # replacement should not silently wipe any in-flight catalog
            # additions that haven't been dumped yet.
            "sudo -u ec2-user /usr/local/bin/docker-compose -f docker-compose.prod.yml up -d",

            # Log deployment completion
            "echo 'Deployment complete' > /home/ec2-user/deployment.log",
        )

        # EC2 instance for backend services
        backend_instance = ec2.Instance(
            self,
            "BackendInstance",
            vpc=vpc,
            instance_type=ec2.InstanceType.of(
                ec2.InstanceClass.BURSTABLE3,
                ec2.InstanceSize.LARGE,
            ),
            # Pinned: a new 'latest' image replaces the instance and wipes the database on its root disk.
            # Bump deliberately, after taking a dump (see CICD_SETUP.md, Database Recovery).
            machine_image=ec2.MachineImage.generic_linux({"us-west-2": "ami-09233953b3b64def8"}),
            security_group=backend_sg,
            role=backend_role,
            user_data=user_data,
            vpc_subnets=ec2.SubnetSelection(
                subnet_type=ec2.SubnetType.PUBLIC
            ),
            block_devices=[
                ec2.BlockDevice(
                    device_name="/dev/xvda",
                    volume=ec2.BlockDeviceVolume.ebs(
                        volume_size=50,
                        volume_type=ec2.EbsDeviceVolumeType.GP3,
                        delete_on_termination=True,
                    ),
                )
            ],
        )

        # Import existing S3 bucket for frontend hosting
        site_bucket = s3.Bucket.from_bucket_name(
            self,
            "ExistingReactBucket",
            "crescent-react-hosting",
        )

        # S3 origin for frontend static files
        s3_origin = origins.S3BucketOrigin.with_origin_access_control(
            site_bucket,
            origin_path="/earthquake-viewer",
        )

        # HTTP origin for Martin tile server (port 3000)
        martin_origin = origins.HttpOrigin(
            domain_name=backend_instance.instance_public_dns_name,
            protocol_policy=cloudfront.OriginProtocolPolicy.HTTP_ONLY,
            http_port=3000,
        )

        # HTTP origin for API server (port 3002)
        api_origin = origins.HttpOrigin(
            domain_name=backend_instance.instance_public_dns_name,
            protocol_policy=cloudfront.OriginProtocolPolicy.HTTP_ONLY,
            http_port=3002,
        )

        # CloudFront distribution
        distribution = cloudfront.Distribution(
            self,
            "EqDistribution",
            domain_names=["eqcat.cascadiaquakes.org"],
            certificate=acm.Certificate.from_certificate_arn(
                self,
                "EqCert",
                "arn:aws:acm:us-east-1:818214664804:certificate/7240596e-50ed-4c9f-bda5-491908c2583a"
            ),
            default_root_object="index.html",
            default_behavior=cloudfront.BehaviorOptions(
                origin=s3_origin,
                viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                response_headers_policy=cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
                cache_policy=cloudfront.CachePolicy.CACHING_OPTIMIZED,
            ),
            additional_behaviors={
                # Route tile requests to Martin server (port 3000)
                "/tiles_zxy/*": cloudfront.BehaviorOptions(
                    origin=martin_origin,
                    viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                response_headers_policy=cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
                    allowed_methods=cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
                    cache_policy=cloudfront.CachePolicy.CACHING_DISABLED,
                    origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER,
                ),
                # Route API requests to API server (port 3002)
                "/api/*": cloudfront.BehaviorOptions(
                    origin=api_origin,
                    viewer_protocol_policy=cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
                response_headers_policy=cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
                    allowed_methods=cloudfront.AllowedMethods.ALLOW_ALL,
                    cache_policy=cloudfront.CachePolicy.CACHING_DISABLED,
                    origin_request_policy=cloudfront.OriginRequestPolicy.ALL_VIEWER,
                ),
            },
        )

        # Stack outputs
        frontend_url = f"https://{distribution.distribution_domain_name}"

        CfnOutput(
            self,
            "FrontendURL",
            value=f"{frontend_url}/index.html",
            description="Earthquake Viewer"
        )

        CfnOutput(
            self,
            "TilesEndpoint",
            value=f"{frontend_url}/tiles_zxy/0/0/0.pbf",
            description="Test tile endpoint"
        )

        CfnOutput(
            self,
            "ApiEndpoint",
            value=f"{frontend_url}/api/catalogs",
            description="Test API endpoint"
        )

        CfnOutput(
            self,
            "BackendIP",
            value=backend_instance.instance_public_ip,
            description="Backend EC2 IP"
        )

        CfnOutput(
            self,
            "DebugCommand",
            value=f"aws ssm start-session --target {backend_instance.instance_id}",
            description="Connect to backend via SSM"
        )