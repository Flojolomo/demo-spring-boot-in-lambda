import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import { Construct } from 'constructs';

export class SpringBootLambdaStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Lambda function for Spring Boot application
    const springBootFunction = new lambda.Function(this, 'SpringBootFunction', {
      runtime: lambda.Runtime.JAVA_17,
      handler: 'com.demo.StreamLambdaHandler::handleRequest',
      code: lambda.Code.fromAsset('../lambda', {
        bundling: {
          image: lambda.Runtime.JAVA_17.bundlingImage,
          command: [
            '/bin/sh',
            '-c',
            'mvn clean package && cp target/spring-boot-lambda-demo-1.0.0.jar /asset-output/'
          ],
          user: 'root'
        }
      }),
      memorySize: 1024,
      timeout: cdk.Duration.seconds(30),
      environment: {
        JAVA_TOOL_OPTIONS: '-XX:+TieredCompilation -XX:TieredStopAtLevel=1',
        OTEL_SERVICE_NAME: 'spring-boot-lambda',
        OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=prod'
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      tracing: lambda.Tracing.ACTIVE
    });

    // API Gateway REST API
    const api = new apigateway.RestApi(this, 'SpringBootApi', {
      restApiName: 'Spring Boot Lambda API',
      description: 'Public API for Spring Boot Lambda Demo',
      deployOptions: {
        stageName: 'prod',
        loggingLevel: apigateway.MethodLoggingLevel.INFO,
        dataTraceEnabled: true,
        metricsEnabled: true,
        tracingEnabled: true
      },
      cloudWatchRole: true
    });

    // Lambda integration
    const lambdaIntegration = new apigateway.LambdaIntegration(springBootFunction, {
      proxy: true
    });

    // Add proxy resource to handle all paths
    api.root.addProxy({
      defaultIntegration: lambdaIntegration,
      anyMethod: true
    });

    // CloudWatch Dashboard for Performance Monitoring
    const dashboard = new cloudwatch.Dashboard(this, 'LambdaPerformanceDashboard', {
      dashboardName: 'SpringBoot-Lambda-Performance'
    });

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda Duration (ms)',
        left: [springBootFunction.metricDuration({ statistic: 'Average' })],
        right: [
          springBootFunction.metricDuration({ statistic: 'p95', label: 'P95' }),
          springBootFunction.metricDuration({ statistic: 'p99', label: 'P99' })
        ]
      }),
      new cloudwatch.GraphWidget({
        title: 'Lambda Invocations & Errors',
        left: [springBootFunction.metricInvocations()],
        right: [springBootFunction.metricErrors()]
      })
    );

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'API Gateway Latency (ms)',
        left: [api.metricLatency({ statistic: 'Average' })],
        right: [
          api.metricLatency({ statistic: 'p95', label: 'P95' }),
          api.metricLatency({ statistic: 'p99', label: 'P99' })
        ]
      }),
      new cloudwatch.GraphWidget({
        title: 'API Gateway Requests',
        left: [api.metricCount()],
        right: [api.metricClientError(), api.metricServerError()]
      })
    );

    // Performance Alarms
    const highLatencyAlarm = new cloudwatch.Alarm(this, 'HighLatencyAlarm', {
      metric: springBootFunction.metricDuration({ statistic: 'p95' }),
      threshold: 3000,
      evaluationPeriods: 2,
      alarmDescription: 'Lambda P95 latency exceeds 3 seconds'
    });

    const errorRateAlarm = new cloudwatch.Alarm(this, 'ErrorRateAlarm', {
      metric: springBootFunction.metricErrors({ statistic: 'Sum' }),
      threshold: 10,
      evaluationPeriods: 1,
      alarmDescription: 'Lambda error count exceeds 10 in 5 minutes'
    });

    // Outputs
    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url,
      description: 'API Gateway URL'
    });

    new cdk.CfnOutput(this, 'FunctionName', {
      value: springBootFunction.functionName,
      description: 'Lambda Function Name'
    });

    new cdk.CfnOutput(this, 'DashboardUrl', {
      value: `https://console.aws.amazon.com/cloudwatch/home?region=${this.region}#dashboards:name=SpringBoot-Lambda-Performance`,
      description: 'CloudWatch Dashboard URL'
    });
  }
}
