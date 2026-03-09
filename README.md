# Spring Boot Lambda Demo

A demo AWS setup mimicking a Java 17 Spring Boot application that can be deployed to both AWS Lambda and ECS Fargate.

## Architecture

### Lambda Deployment
- **Lambda Function**: Java 17 Spring Boot application using AWS Serverless Java Container
- **API Gateway**: REST API with public access
- **Infrastructure**: AWS CDK with TypeScript

### ECS Deployment
- **ECS Fargate**: Containerized Spring Boot application
- **Application Load Balancer**: Public HTTP access with health checks
- **Auto Scaling**: CPU and memory-based scaling (2-10 tasks)
- **VPC**: Multi-AZ with public and private subnets
- **Infrastructure**: AWS CDK with TypeScript

Both deployments follow the Well-Architected Framework principles.

## Prerequisites

- AWS CLI configured with credentials
- Node.js 18+ and npm
- Java 17 and Maven (for local development)
- Docker (for ECS deployment)
- AWS CDK CLI: `npm install -g aws-cdk`

## Project Structure

```
.
├── lambda/                 # Java Spring Boot application
│   ├── src/main/java/
│   └── pom.xml
├── cdk/                    # CDK infrastructure code
│   ├── bin/
│   ├── lib/
│   │   ├── spring-boot-lambda-stack.ts
│   │   └── spring-boot-ecs-stack.ts
│   └── package.json
├── Dockerfile              # Container image for ECS
└── README.md
```

## Deploy to Lambda

### 1. Deploy Lambda infrastructure

```bash
cd cdk
npm install
cdk bootstrap  # First time only
cdk deploy SpringBootLambdaStack
cd ..
```

### 2. Test Lambda endpoints

```bash
# Use the API URL from CDK output
curl https://<api-id>.execute-api.<region>.amazonaws.com/prod/api/health
curl https://<api-id>.execute-api.<region>.amazonaws.com/prod/api/hello
```

## Deploy to ECS

### 1. Deploy ECS infrastructure

```bash
cd cdk
npm install
cdk bootstrap  # First time only
cdk deploy SpringBootEcsStack
cd ..
```

This will:
- Build the Docker image from the Dockerfile
- Create a VPC with public and private subnets
- Deploy an ECS Fargate cluster with 2 tasks
- Set up an Application Load Balancer
- Configure auto-scaling based on CPU and memory

### 2. Test ECS endpoints

```bash
# Use the LoadBalancerDNS from CDK output
ALB_URL="http://<alb-dns-name>"

curl $ALB_URL/api/health
curl $ALB_URL/api/hello
```

## API Endpoints

Both deployments expose the same endpoints:

- `GET /api/health` - Health check endpoint
- `GET /api/hello` - Hello world endpoint

Example responses:
```json
{"status":"healthy","service":"spring-boot-lambda-demo"}
{"message":"Hello from Spring Boot on AWS Lambda!"}
```

## Well-Architected Framework Alignment

### Lambda Deployment
- **Operational Excellence**: CloudWatch logging, X-Ray tracing, structured monitoring
- **Security**: IAM roles with least privilege, API Gateway with throttling
- **Reliability**: Lambda auto-scaling, API Gateway managed service
- **Performance Efficiency**: Optimized JVM settings, appropriate memory allocation
- **Cost Optimization**: Pay-per-use Lambda, log retention policies

### ECS Deployment
- **Operational Excellence**: Container Insights, CloudWatch logging, health checks
- **Security**: VPC isolation, private subnets for tasks, security groups, IAM task roles
- **Reliability**: Multi-AZ deployment, auto-scaling, ALB health checks, graceful draining
- **Performance Efficiency**: Fargate serverless compute, right-sized tasks, auto-scaling
- **Cost Optimization**: Fargate Spot (optional), auto-scaling to match demand, efficient resource allocation

## Comparison: Lambda vs ECS

| Feature | Lambda | ECS Fargate |
|---------|--------|-------------|
| Cold Start | Yes (~1-2s) | No |
| Max Timeout | 15 minutes | Unlimited |
| Scaling | Automatic, instant | Automatic, ~1-2 min |
| Cost Model | Per request | Per hour (task running) |
| Best For | Event-driven, sporadic traffic | Long-running, consistent traffic |
| Container Support | Limited (via adapter) | Native |

## Clean Up

```bash
cd cdk

# Delete Lambda stack
cdk destroy SpringBootLambdaStack

# Delete ECS stack (includes VPC, ALB, etc.)
cdk destroy SpringBootEcsStack
```
