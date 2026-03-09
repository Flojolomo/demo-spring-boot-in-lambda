# Spring Boot Lambda Demo

A demo AWS setup mimicking a Java 17 Spring Boot application hosted on AWS Lambda with public API access.

## Architecture

- **Lambda Function**: Java 17 Spring Boot application using AWS Serverless Java Container
- **API Gateway**: REST API with public access
- **Infrastructure**: AWS CDK with TypeScript
- **Well-Architected Framework**: Follows operational excellence, security, reliability, performance efficiency, and cost optimization pillars

## Prerequisites

- AWS CLI configured with credentials
- Node.js 18+ and npm
- Java 17 and Maven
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
│   └── package.json
└── README.md
```

## Build & Deploy

### 1. Build the Lambda function

```bash
cd lambda
mvn clean package
cd ..
```

### 2. Deploy infrastructure

```bash
cd cdk
npm install
cdk bootstrap  # First time only
cdk deploy
cd ..
```

## API Endpoints

After deployment, CDK will output the API Gateway URL. Test the endpoints:

```bash
# Replace <api-url> with your actual API Gateway URL from CDK output
API_URL="https://<api-id>.execute-api.<region>.amazonaws.com/prod"

# Health check
curl $API_URL/api/health

# Hello endpoint
curl $API_URL/api/hello
```

Example response:
```json
{"status":"healthy","service":"spring-boot-lambda-demo"}
{"message":"Hello from Spring Boot on AWS Lambda!"}
```

## Well-Architected Framework Alignment

- **Operational Excellence**: CloudWatch logging, X-Ray tracing, structured monitoring
- **Security**: IAM roles with least privilege, API Gateway with throttling
- **Reliability**: Lambda auto-scaling, API Gateway managed service
- **Performance Efficiency**: Optimized JVM settings, appropriate memory allocation
- **Cost Optimization**: Pay-per-use Lambda, log retention policies

## Clean Up

```bash
cd cdk
cdk destroy
```
