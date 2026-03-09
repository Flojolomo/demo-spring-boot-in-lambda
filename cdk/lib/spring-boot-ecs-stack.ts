import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Platform } from 'aws-cdk-lib/aws-ecr-assets';
import { Construct } from 'constructs';

export class SpringBootEcsStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // VPC with public and private subnets
    const vpc = new ec2.Vpc(this, 'SpringBootVpc', {
      maxAzs: 2,
      natGateways: 1
    });

    // ECS Cluster
    const cluster = new ecs.Cluster(this, 'SpringBootCluster', {
      vpc,
      containerInsights: true
    });

    // Task Definition
    const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
      memoryLimitMiB: 1024,
      cpu: 512
    });

    // Container from Dockerfile
    const container = taskDefinition.addContainer('SpringBootContainer', {
      image: ecs.ContainerImage.fromAsset('..', {
        file: 'Dockerfile',
        platform: Platform.LINUX_AMD64
      }),
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'spring-boot-ecs',
        logRetention: logs.RetentionDays.ONE_WEEK
      }),
      environment: {
        SPRING_PROFILES_ACTIVE: 'ecs'
      }
    });

    container.addPortMappings({
      containerPort: 8080,
      protocol: ecs.Protocol.TCP
    });

    // Fargate Service
    const service = new ecs.FargateService(this, 'SpringBootService', {
      cluster,
      taskDefinition,
      desiredCount: 2,
      assignPublicIp: false,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS
      },
      healthCheckGracePeriod: cdk.Duration.seconds(60)
    });

    // Application Load Balancer
    const alb = new elbv2.ApplicationLoadBalancer(this, 'SpringBootALB', {
      vpc,
      internetFacing: true
    });

    const listener = alb.addListener('HttpListener', {
      port: 80,
      open: true
    });

    listener.addTargets('SpringBootTarget', {
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [service],
      healthCheck: {
        path: '/api/health',
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3
      },
      deregistrationDelay: cdk.Duration.seconds(30)
    });

    // Auto Scaling
    const scaling = service.autoScaleTaskCount({
      minCapacity: 2,
      maxCapacity: 10
    });

    scaling.scaleOnCpuUtilization('CpuScaling', {
      targetUtilizationPercent: 70
    });

    scaling.scaleOnMemoryUtilization('MemoryScaling', {
      targetUtilizationPercent: 80
    });

    // Outputs
    new cdk.CfnOutput(this, 'LoadBalancerDNS', {
      value: alb.loadBalancerDnsName,
      description: 'Application Load Balancer DNS'
    });

    new cdk.CfnOutput(this, 'ServiceUrl', {
      value: `http://${alb.loadBalancerDnsName}`,
      description: 'Service URL'
    });
  }
}
