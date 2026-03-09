#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { SpringBootLambdaStack } from '../lib/spring-boot-lambda-stack';
import { SpringBootEcsStack } from '../lib/spring-boot-ecs-stack';

const app = new cdk.App();

new SpringBootLambdaStack(app, 'SpringBootLambdaStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
  description: 'Spring Boot Lambda Demo with API Gateway'
});

new SpringBootEcsStack(app, 'SpringBootEcsStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
  description: 'Spring Boot ECS Fargate Demo with ALB'
});
