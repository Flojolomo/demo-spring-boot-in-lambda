# Spring Boot Application Setup Guide

## Overview

This is a Spring Boot 3.2 application designed to run on both AWS Lambda and ECS Fargate, demonstrating how the same codebase can be deployed to different compute platforms.

---

## Project Structure

```
demo-spring-boot-in-lambda/
├── lambda/                          # Spring Boot application
│   ├── src/
│   │   └── main/
│   │       ├── java/com/demo/
│   │       │   ├── Application.java              # Main Spring Boot app
│   │       │   ├── StreamLambdaHandler.java      # Lambda entry point
│   │       │   └── controller/
│   │       │       └── DemoController.java       # REST endpoints
│   │       └── resources/
│   │           ├── application.properties        # Default config (Lambda)
│   │           └── application-ecs.properties    # ECS-specific config
│   ├── pom.xml                      # Maven dependencies & build config
│   └── target/                      # Build output (JAR files)
├── cdk/                             # Infrastructure as Code
│   ├── lib/
│   │   ├── spring-boot-lambda-stack.ts  # Lambda + API Gateway
│   │   └── spring-boot-ecs-stack.ts     # ECS + ALB
│   └── bin/
│       └── app.ts                   # CDK app entry point
├── Dockerfile                       # Container image for ECS
└── load-test.sh                     # Performance testing script
```

---

## Application Components

### 1. Main Application Class

**File:** `lambda/src/main/java/com/demo/Application.java`

```java
@SpringBootApplication
public class Application {
    public static void main(String[] args) {
        SpringApplication.run(Application.class, args);
    }
}
```

**Purpose:**
- Standard Spring Boot entry point
- Used when running as a standalone application (ECS)
- Scans for components, controllers, and configurations
- Starts embedded Tomcat server on ECS

**When it runs:**
- ✅ ECS: Yes (main entry point)
- ❌ Lambda: No (uses StreamLambdaHandler instead)

### 2. Lambda Handler

**File:** `lambda/src/main/java/com/demo/StreamLambdaHandler.java`

```java
public class StreamLambdaHandler implements RequestStreamHandler {
    private static SpringBootLambdaContainerHandler<AwsProxyRequest, AwsProxyResponse> handler;

    static {
        try {
            handler = SpringBootLambdaContainerHandler.getAwsProxyHandler(Application.class);
        } catch (ContainerInitializationException e) {
            throw new RuntimeException("Could not initialize Spring Boot application", e);
        }
    }

    @Override
    public void handleRequest(InputStream input, OutputStream output, Context context) 
            throws IOException {
        handler.proxyStream(input, output, context);
    }
}
```

**Purpose:**
- Adapts Spring Boot to work with AWS Lambda
- Converts API Gateway events to HTTP requests
- Converts HTTP responses back to API Gateway format
- Initializes Spring Boot context once (static block)
- Reuses context across warm invocations

**How it works:**
1. Lambda receives API Gateway event
2. `handleRequest()` is called
3. Event is converted to HTTP request
4. Spring Boot processes the request
5. Response is converted back to API Gateway format

**When it runs:**
- ❌ ECS: No (not needed)
- ✅ Lambda: Yes (required entry point)

### 3. REST Controllers

**File:** `lambda/src/main/java/com/demo/controller/DemoController.java`

```java
@RestController
@RequestMapping("/api")
public class DemoController {

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "healthy", "service", "spring-boot-lambda-demo");
    }

    @GetMapping("/hello")
    public Map<String, String> hello() {
        return Map.of("message", "Hello from Spring Boot on AWS Lambda!");
    }
}

@RestController
class RootController {
    @GetMapping("/")
    public Map<String, String> root() {
        return Map.of(
            "message", "Spring Boot Demo API",
            "endpoints", "/api/health, /api/hello"
        );
    }
}
```

**Endpoints:**

1. **GET /** - Root endpoint
   - Returns API information
   - URL: `http://alb-dns/` or `https://api-gateway/prod/`

2. **GET /api/health** - Health check
   - Used by ALB health checks
   - Returns service status
   - URL: `http://alb-dns/api/health`

3. **GET /api/hello** - Demo endpoint
   - Returns hello message
   - Used for load testing
   - URL: `http://alb-dns/api/hello`

**Response Format:**
All endpoints return JSON:
```json
{
  "message": "Hello from Spring Boot on AWS Lambda!"
}
```

---

## Configuration Files

### 1. Default Configuration (Lambda)

**File:** `lambda/src/main/resources/application.properties`

```properties
spring.main.web-application-type=servlet
server.port=8080
logging.level.root=INFO
logging.level.com.demo=DEBUG
```

**Used by:** Lambda (default profile)

**Settings:**
- `web-application-type=servlet`: Use servlet-based web (not reactive)
- `server.port=8080`: Port for embedded Tomcat (not used in Lambda)
- `logging.level`: Log configuration

### 2. ECS Configuration

**File:** `lambda/src/main/resources/application-ecs.properties`

```properties
spring.main.web-application-type=servlet
server.port=8080
logging.level.root=INFO
logging.level.com.demo=DEBUG

# Tomcat thread pool configuration
server.tomcat.threads.max=400
server.tomcat.threads.min-spare=50
server.tomcat.max-connections=10000
server.tomcat.accept-count=200

# Connection timeouts
server.tomcat.connection-timeout=30000

# Keep-alive settings
server.tomcat.keep-alive-timeout=60000
server.tomcat.max-keep-alive-requests=1000
```

**Used by:** ECS (when `SPRING_PROFILES_ACTIVE=ecs`)

**Additional Settings:**
- **Thread pool**: 400 max threads for high concurrency
- **Connections**: 10,000 max connections
- **Timeouts**: 30s connection, 60s keep-alive
- **Keep-alive**: Reuse connections for better performance

---

## Maven Build Configuration

**File:** `lambda/pom.xml`

### Key Dependencies

```xml
<!-- Spring Boot Web -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
    <version>3.2.0</version>
</dependency>

<!-- AWS Serverless Java Container (Lambda) -->
<dependency>
    <groupId>com.amazonaws.serverless</groupId>
    <artifactId>aws-serverless-java-container-springboot3</artifactId>
    <version>2.0.0</version>
</dependency>

<!-- AWS Lambda Java Core -->
<dependency>
    <groupId>com.amazonaws</groupId>
    <artifactId>aws-lambda-java-core</artifactId>
    <version>1.2.3</version>
</dependency>
```

### Build Profiles

#### Lambda Profile (Default)

```xml
<profile>
    <id>lambda</id>
    <activation>
        <activeByDefault>true</activeByDefault>
    </activation>
    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-shade-plugin</artifactId>
                <!-- Creates uber JAR with all dependencies -->
            </plugin>
        </plugins>
    </build>
</profile>
```

**Output:** `spring-boot-lambda-demo-1.0.0.jar` (~23-25 MB)
**Contains:** All dependencies bundled
**Used by:** Lambda deployment

#### ECS Profile

```xml
<profile>
    <id>ecs</id>
    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
                <!-- Creates Spring Boot executable JAR -->
            </plugin>
        </plugins>
    </build>
</profile>
```

**Output:** `spring-boot-lambda-demo-1.0.0.jar` (~17-20 MB)
**Contains:** Application + Spring Boot launcher
**Used by:** Docker image for ECS

---

## Deployment Architectures

### Lambda Architecture

```
Internet
   ↓
API Gateway (HTTPS)
   ↓ (API Gateway Event)
Lambda Function
   ↓ (StreamLambdaHandler)
Spring Boot Container
   ↓ (HTTP Request)
DemoController
   ↓ (JSON Response)
API Gateway
   ↓
Client
```

**Flow:**
1. Client makes HTTPS request to API Gateway
2. API Gateway creates event with request details
3. Lambda invokes `StreamLambdaHandler.handleRequest()`
4. Handler converts event to HTTP request
5. Spring Boot processes request through controller
6. Response converted back to API Gateway format
7. API Gateway returns HTTPS response to client

**Key Points:**
- No embedded Tomcat (uses Lambda runtime)
- Cold start: 2-4 seconds (Spring Boot initialization)
- Warm requests: 50-100ms
- Auto-scales to handle traffic
- Pay per request

### ECS Architecture

```
Internet
   ↓
Application Load Balancer (HTTP)
   ↓ (HTTP Request)
ECS Task (Container)
   ↓ (Embedded Tomcat)
Spring Boot Application
   ↓ (HTTP Request)
DemoController
   ↓ (JSON Response)
ALB
   ↓
Client
```

**Flow:**
1. Client makes HTTP request to ALB
2. ALB routes to healthy ECS task
3. Request hits embedded Tomcat on port 8080
4. Spring Boot processes request through controller
5. Response sent back through ALB
6. ALB returns HTTP response to client

**Key Points:**
- Embedded Tomcat server
- No cold starts (always running)
- Consistent 30-50ms response time
- Manual scaling (2-10 tasks)
- Pay per hour (always on)

---

## How to Build

### For Lambda

```bash
cd lambda
mvn clean package

# Output: target/spring-boot-lambda-demo-1.0.0.jar
# Size: ~23-25 MB
# Profile: lambda (default)
```

### For ECS

```bash
cd lambda
mvn clean package -Pecs

# Output: target/spring-boot-lambda-demo-1.0.0.jar
# Size: ~17-20 MB
# Profile: ecs
```

### Docker Build (ECS)

```bash
docker build -t spring-boot-ecs .

# Uses Dockerfile which:
# 1. Builds with Maven using -Pecs profile
# 2. Creates runtime image with JRE
# 3. Copies JAR and sets entrypoint
```

---

## How to Run Locally

### As Standalone Application (ECS Mode)

```bash
cd lambda
mvn spring-boot:run -Dspring-boot.run.profiles=ecs

# Or with JAR:
mvn clean package -Pecs
java -jar target/spring-boot-lambda-demo-1.0.0.jar --spring.profiles.active=ecs

# Access at: http://localhost:8080
```

### Test Endpoints

```bash
# Root
curl http://localhost:8080/

# Health
curl http://localhost:8080/api/health

# Hello
curl http://localhost:8080/api/hello
```

### With Docker (ECS Mode)

```bash
# Build image
docker build -t spring-boot-ecs .

# Run container
docker run -p 8080:8080 \
  -e SPRING_PROFILES_ACTIVE=ecs \
  spring-boot-ecs

# Access at: http://localhost:8080
```

### Lambda Local Testing

Lambda is harder to test locally. Options:

1. **AWS SAM CLI**
```bash
sam local start-api
```

2. **LocalStack**
```bash
localstack start
```

3. **Unit Tests**
```bash
mvn test
```

---

## Environment Variables

### Lambda

Set in CDK stack:
```typescript
environment: {
  JAVA_TOOL_OPTIONS: '-XX:+TieredCompilation -XX:TieredStopAtLevel=1',
  OTEL_SERVICE_NAME: 'spring-boot-lambda',
  OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=prod'
}
```

- `JAVA_TOOL_OPTIONS`: JVM optimization for Lambda
- `OTEL_SERVICE_NAME`: OpenTelemetry service name
- `OTEL_RESOURCE_ATTRIBUTES`: Additional telemetry metadata

### ECS

Set in CDK stack:
```typescript
environment: {
  SPRING_PROFILES_ACTIVE: 'ecs',
  OTEL_SERVICE_NAME: 'spring-boot-ecs',
  OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=prod'
}
```

- `SPRING_PROFILES_ACTIVE`: Activates ECS configuration
- `OTEL_SERVICE_NAME`: OpenTelemetry service name
- `OTEL_RESOURCE_ATTRIBUTES`: Additional telemetry metadata

---

## Adding New Endpoints

### Step 1: Create Controller Method

```java
@RestController
@RequestMapping("/api")
public class DemoController {
    
    @GetMapping("/users")
    public List<User> getUsers() {
        return List.of(
            new User("1", "Alice"),
            new User("2", "Bob")
        );
    }
    
    @PostMapping("/users")
    public User createUser(@RequestBody User user) {
        // Save user logic
        return user;
    }
}
```

### Step 2: Test Locally

```bash
mvn spring-boot:run

curl http://localhost:8080/api/users
```

### Step 3: Deploy

```bash
cd cdk

# Deploy to Lambda
cdk deploy SpringBootLambdaStack

# Deploy to ECS
cdk deploy SpringBootEcsStack
```

### Step 4: Test Deployed

```bash
# Lambda
curl https://your-api-gateway-url/prod/api/users

# ECS
curl http://your-alb-dns/api/users
```

---

## Adding Database Support

### Step 1: Add Dependencies

```xml
<!-- PostgreSQL Driver -->
<dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
</dependency>

<!-- Spring Data JPA -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-jpa</artifactId>
</dependency>
```

### Step 2: Configure Database

**application-ecs.properties:**
```properties
spring.datasource.url=jdbc:postgresql://db-host:5432/mydb
spring.datasource.username=${DB_USERNAME}
spring.datasource.password=${DB_PASSWORD}

# Connection pool for ECS
spring.datasource.hikari.maximum-pool-size=20
spring.datasource.hikari.minimum-idle=5
```

**application.properties (Lambda):**
```properties
spring.datasource.url=jdbc:postgresql://db-host:5432/mydb
spring.datasource.username=${DB_USERNAME}
spring.datasource.password=${DB_PASSWORD}

# Minimal pool for Lambda
spring.datasource.hikari.maximum-pool-size=2
spring.datasource.hikari.minimum-idle=0
```

### Step 3: Create Entity & Repository

```java
@Entity
public class User {
    @Id
    @GeneratedValue
    private Long id;
    private String name;
    // getters/setters
}

@Repository
public interface UserRepository extends JpaRepository<User, Long> {
}
```

### Step 4: Use in Controller

```java
@RestController
@RequestMapping("/api")
public class DemoController {
    
    @Autowired
    private UserRepository userRepository;
    
    @GetMapping("/users")
    public List<User> getUsers() {
        return userRepository.findAll();
    }
}
```

### Step 5: Add RDS Proxy (Recommended for Lambda)

See `DATABASE_ARCHITECTURE_GUIDE.md` for details.

---

## Troubleshooting

### Issue: Lambda Returns 502 Bad Gateway

**Cause:** Handler not found or initialization error

**Solution:**
```bash
# Check handler configuration in CDK
handler: 'com.demo.StreamLambdaHandler::handleRequest'

# Check logs
aws logs tail /aws/lambda/your-function-name --follow
```

### Issue: ECS Tasks Unhealthy

**Cause:** Health check failing

**Solution:**
```bash
# Test health endpoint
curl http://task-ip:8080/api/health

# Check logs
aws logs tail your-log-group --follow

# Verify port mapping
# Container port: 8080
# ALB target port: 8080
```

### Issue: Slow Performance

**Cause:** Insufficient resources

**Solution:**
- Lambda: Increase memory (more CPU)
- ECS: Increase CPU/memory in task definition
- Both: Check CloudWatch metrics

### Issue: ClassNotFoundException

**Cause:** Dependencies not included in JAR

**Solution:**
```bash
# Ensure using correct profile
mvn clean package  # Lambda (includes all deps)
mvn clean package -Pecs  # ECS (Spring Boot JAR)

# Check JAR contents
jar tf target/spring-boot-lambda-demo-1.0.0.jar | grep ClassName
```

---

## Best Practices

### 1. Logging
```java
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@RestController
public class DemoController {
    private static final Logger log = LoggerFactory.getLogger(DemoController.class);
    
    @GetMapping("/hello")
    public Map<String, String> hello() {
        log.info("Hello endpoint called");
        return Map.of("message", "Hello!");
    }
}
```

### 2. Error Handling
```java
@RestControllerAdvice
public class GlobalExceptionHandler {
    
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> handleException(Exception e) {
        return ResponseEntity
            .status(HttpStatus.INTERNAL_SERVER_ERROR)
            .body(Map.of("error", e.getMessage()));
    }
}
```

### 3. Health Checks
```java
@GetMapping("/api/health")
public Map<String, Object> health() {
    return Map.of(
        "status", "healthy",
        "timestamp", System.currentTimeMillis(),
        "version", "1.0.0"
    );
}
```

### 4. Configuration Management
```java
@Configuration
public class AppConfig {
    
    @Value("${app.feature.enabled:false}")
    private boolean featureEnabled;
    
    @Bean
    public FeatureService featureService() {
        return new FeatureService(featureEnabled);
    }
}
```

---

## Next Steps

1. ✅ Understand the application structure
2. ✅ Run locally to test
3. ✅ Deploy to Lambda and ECS
4. ✅ Run load tests
5. 📝 Add your business logic
6. 📝 Add database integration
7. 📝 Add authentication/authorization
8. 📝 Add monitoring and alerting
9. 📝 Set up CI/CD pipeline
10. 📝 Production hardening

---

## Additional Resources

- [Spring Boot Documentation](https://docs.spring.io/spring-boot/docs/current/reference/html/)
- [AWS Serverless Java Container](https://github.com/awslabs/aws-serverless-java-container)
- [AWS Lambda Best Practices](https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html)
- [ECS Best Practices](https://docs.aws.amazon.com/AmazonECS/latest/bestpracticesguide/intro.html)
