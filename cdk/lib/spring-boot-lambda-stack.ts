import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as logs from 'aws-cdk-lib/aws-logs';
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
        JAVA_TOOL_OPTIONS: '-XX:+TieredCompilation -XX:TieredStopAtLevel=1'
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

    // Outputs
    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url,
      description: 'API Gateway URL'
    });

    new cdk.CfnOutput(this, 'FunctionName', {
      value: springBootFunction.functionName,
      description: 'Lambda Function Name'
    });
  }
}
