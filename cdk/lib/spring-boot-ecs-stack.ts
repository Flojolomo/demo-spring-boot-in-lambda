import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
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
      memoryLimitMiB: 2048, // Increased from 1024 to handle load better
      cpu: 1024 // Increased from 512 - Spring Boot needs more CPU under load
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
        SPRING_PROFILES_ACTIVE: 'ecs',
        OTEL_SERVICE_NAME: 'spring-boot-ecs',
        OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=prod'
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
      desiredCount: 4, // Increased from 2 to 4 for better availability
      assignPublicIp: false,
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS
      },
      healthCheckGracePeriod: cdk.Duration.seconds(120), // Increased from 60 to 120 for Spring Boot startup
      minHealthyPercent: 50, // Allow rolling updates
      maxHealthyPercent: 200 // Allow extra tasks during deployment
    });

    // Application Load Balancer
    const alb = new elbv2.ApplicationLoadBalancer(this, 'SpringBootALB', {
      vpc,
      internetFacing: true,
      idleTimeout: cdk.Duration.seconds(120), // Increased from default 60 to handle slow connections
      http2Enabled: true // Enable HTTP/2 for better performance
    });

    const listener = alb.addListener('HttpListener', {
      port: 80,
      open: true
    });

    const targetGroup = listener.addTargets('SpringBootTarget', {
      port: 8080,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targets: [service],
      healthCheck: {
        path: '/api/health',
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(10), // Increased from 5 to 10 seconds
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 5, // Increased from 3 to 5 to be more tolerant
        healthyHttpCodes: '200' // Explicitly set expected status code
      },
      deregistrationDelay: cdk.Duration.seconds(30),
      slowStart: cdk.Duration.seconds(60), // Gradually ramp up traffic to new targets
      stickinessCookieDuration: cdk.Duration.hours(1) // Enable session stickiness
    });

    // Auto Scaling
    const scaling = service.autoScaleTaskCount({
      minCapacity: 4, // Increased from 2 to match desiredCount
      maxCapacity: 10
    });

    scaling.scaleOnCpuUtilization('CpuScaling', {
      targetUtilizationPercent: 70
    });

    scaling.scaleOnMemoryUtilization('MemoryScaling', {
      targetUtilizationPercent: 80
    });

    // CloudWatch Dashboard for Performance Monitoring
    const dashboard = new cloudwatch.Dashboard(this, 'EcsPerformanceDashboard', {
      dashboardName: 'SpringBoot-ECS-Performance'
    });

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'ALB Target Response Time (ms)',
        left: [alb.metricTargetResponseTime({ statistic: 'Average' })],
        right: [
          alb.metricTargetResponseTime({ statistic: 'p95', label: 'P95' }),
          alb.metricTargetResponseTime({ statistic: 'p99', label: 'P99' })
        ]
      }),
      new cloudwatch.GraphWidget({
        title: 'ALB Request Count & Errors',
        left: [alb.metricRequestCount()],
        right: [
          alb.metricHttpCodeTarget(elbv2.HttpCodeTarget.TARGET_4XX_COUNT),
          alb.metricHttpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT)
        ]
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'ECS Service CPU & Memory',
        left: [
          service.metricCpuUtilization(),
          service.metricMemoryUtilization()
        ]
      }),
      new cloudwatch.GraphWidget({
        title: 'ECS Task Count',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ECS',
            metricName: 'RunningTaskCount',
            dimensionsMap: {
              ServiceName: service.serviceName,
              ClusterName: cluster.clusterName
            },
            statistic: 'Average'
          })
        ]
      })
    );

    // Add Target Health monitoring
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'ALB Target Health',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApplicationELB',
            metricName: 'HealthyHostCount',
            dimensionsMap: {
              TargetGroup: targetGroup.targetGroupFullName,
              LoadBalancer: alb.loadBalancerFullName
            },
            statistic: 'Average',
            label: 'Healthy Targets'
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/ApplicationELB',
            metricName: 'UnHealthyHostCount',
            dimensionsMap: {
              TargetGroup: targetGroup.targetGroupFullName,
              LoadBalancer: alb.loadBalancerFullName
            },
            statistic: 'Average',
            label: 'Unhealthy Targets'
          })
        ]
      }),
      new cloudwatch.GraphWidget({
        title: 'ALB Connection Metrics',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApplicationELB',
            metricName: 'ActiveConnectionCount',
            dimensionsMap: {
              LoadBalancer: alb.loadBalancerFullName
            },
            statistic: 'Sum',
            label: 'Active Connections'
          }),
          new cloudwatch.Metric({
            namespace: 'AWS/ApplicationELB',
            metricName: 'NewConnectionCount',
            dimensionsMap: {
              LoadBalancer: alb.loadBalancerFullName
            },
            statistic: 'Sum',
            label: 'New Connections'
          })
        ]
      })
    );

    // Performance Alarms
    const highResponseTimeAlarm = new cloudwatch.Alarm(this, 'HighResponseTimeAlarm', {
      metric: alb.metricTargetResponseTime({ statistic: 'p95' }),
      threshold: 3,
      evaluationPeriods: 2,
      alarmDescription: 'ALB P95 response time exceeds 3 seconds'
    });

    const target5xxAlarm = new cloudwatch.Alarm(this, 'Target5xxAlarm', {
      metric: alb.metricHttpCodeTarget(elbv2.HttpCodeTarget.TARGET_5XX_COUNT),
      threshold: 10,
      evaluationPeriods: 1,
      alarmDescription: 'Target 5xx errors exceed 10 in 5 minutes'
    });

    // Alarm for unhealthy targets
    const unhealthyTargetAlarm = new cloudwatch.Alarm(this, 'UnhealthyTargetAlarm', {
      metric: new cloudwatch.Metric({
        namespace: 'AWS/ApplicationELB',
        metricName: 'UnHealthyHostCount',
        dimensionsMap: {
          TargetGroup: targetGroup.targetGroupFullName,
          LoadBalancer: alb.loadBalancerFullName
        },
        statistic: 'Average'
      }),
      threshold: 1,
      evaluationPeriods: 2,
      alarmDescription: 'One or more targets are unhealthy'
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

    new cdk.CfnOutput(this, 'HealthCheckUrl', {
      value: `http://${alb.loadBalancerDnsName}/api/health`,
      description: 'Health Check URL'
    });

    new cdk.CfnOutput(this, 'DashboardUrl', {
      value: `https://console.aws.amazon.com/cloudwatch/home?region=${this.region}#dashboards:name=SpringBoot-ECS-Performance`,
      description: 'CloudWatch Dashboard URL'
    });

    new cdk.CfnOutput(this, 'TaskCount', {
      value: '4',
      description: 'Number of ECS tasks running'
    });

    new cdk.CfnOutput(this, 'ClusterName', {
      value: cluster.clusterName,
      description: 'ECS Cluster Name'
    });

    new cdk.CfnOutput(this, 'ServiceName', {
      value: service.serviceName,
      description: 'ECS Service Name'
    });
  }
}
