# Lambda vs ECS: Database Connection Patterns

## The Problem

Traditional connection pooling doesn't work well with Lambda because:
1. Lambda instances are ephemeral and scale independently
2. Each instance needs its own connections
3. Connection pools can't be shared across instances
4. Database connection limits are easily exhausted

## Architecture Patterns

### Pattern 1: Lambda with RDS Proxy (Recommended)

**What it does:**
- RDS Proxy sits between Lambda and database
- Manages connection pooling at the proxy level
- Multiplexes Lambda connections to fewer DB connections
- Handles connection lifecycle automatically

**Benefits:**
- Reduces DB connections by 90%+
- Improves cold start time (proxy maintains connections)
- Handles failover automatically
- IAM authentication support

**Configuration:**
```typescript
// In your CDK stack
const dbProxy = new rds.DatabaseProxy(this, 'DBProxy', {
  proxyTarget: rds.ProxyTarget.fromCluster(dbCluster),
  secrets: [dbCluster.secret!],
  vpc,
  requireTLS: true
});

// Lambda connects to proxy instead of database
springBootFunction.addEnvironment('DB_HOST', dbProxy.endpoint);
```

**Cost:**
- $0.015/hour per vCPU (~$11/month for 1 vCPU)
- Worth it for >100 requests/minute

### Pattern 2: Lambda with Minimal Connection Pool

**Configuration:**
```properties
# application.properties for Lambda
spring.datasource.hikari.maximum-pool-size=2
spring.datasource.hikari.minimum-idle=0
spring.datasource.hikari.connection-timeout=10000
spring.datasource.hikari.idle-timeout=30000
spring.datasource.hikari.max-lifetime=60000
```

**Strategy:**
- Keep pool size very small (1-2 connections)
- Let connections close quickly when idle
- Accept the connection overhead per request

**When to use:**
- Low traffic (<100 requests/minute)
- Cost-sensitive applications
- Can tolerate higher latency

### Pattern 3: Lambda with Connection Caching

**Implementation:**
```java
@Configuration
public class DatabaseConfig {
    private static HikariDataSource dataSource;
    
    @Bean
    public DataSource dataSource() {
        // Reuse connection pool across warm invocations
        if (dataSource == null || dataSource.isClosed()) {
            dataSource = createDataSource();
        }
        return dataSource;
    }
    
    private HikariDataSource createDataSource() {
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(System.getenv("DB_URL"));
        config.setMaximumPoolSize(2);
        config.setMinimumIdle(1);
        config.setConnectionTimeout(5000);
        return new HikariDataSource(config);
    }
}
```

**Pros:**
- Reuses connections across warm invocations
- Reduces connection overhead by ~70%

**Cons:**
- Still creates connections on cold start
- Each Lambda instance has its own pool

### Pattern 4: ECS with Standard Connection Pool (Best for Databases)

**Configuration:**
```properties
# application-ecs.properties
spring.datasource.hikari.maximum-pool-size=20
spring.datasource.hikari.minimum-idle=5
spring.datasource.hikari.connection-timeout=30000
spring.datasource.hikari.idle-timeout=600000
spring.datasource.hikari.max-lifetime=1800000
```

**Benefits:**
- Connection pooling works as designed
- Predictable connection count
- No cold start penalty
- Optimal performance

**Connection Math:**
- 2 ECS tasks × 20 max connections = 40 total
- 10 ECS tasks × 20 max connections = 200 total
- Scales linearly and predictably

## Performance Comparison

### Scenario: 1000 requests/minute with database queries

#### Lambda WITHOUT RDS Proxy
```
Cold start rate: 10% (100 requests)
Warm requests: 90% (900 requests)

Cold start latency:
- Lambda init: 2000ms
- DB connection: 800ms
- Query execution: 50ms
Total: 2850ms × 100 = 285 seconds

Warm latency:
- Query execution: 50ms
Total: 50ms × 900 = 45 seconds

Average latency: (285 + 45) / 1000 = 330ms
DB connections: 50-200 (varies with concurrency)
```

#### Lambda WITH RDS Proxy
```
Cold start rate: 10%
Warm requests: 90%

Cold start latency:
- Lambda init: 2000ms
- Proxy connection: 100ms
- Query execution: 50ms
Total: 2150ms × 100 = 215 seconds

Warm latency:
- Query execution: 50ms
Total: 50ms × 900 = 45 seconds

Average latency: (215 + 45) / 1000 = 260ms
DB connections: 5-20 (proxy manages)
```

#### ECS with Connection Pool
```
Cold start rate: 0%
All requests: 100%

Request latency:
- Query execution: 50ms
Total: 50ms × 1000 = 50 seconds

Average latency: 50ms
DB connections: 40 (2 tasks × 20 pool size)
```

## Cost Comparison

### Low Traffic (100 requests/minute)

**Lambda + RDS Proxy:**
- Lambda: $5/month
- RDS Proxy: $11/month
- Database: $30/month
- **Total: $46/month**

**Lambda without Proxy:**
- Lambda: $5/month
- Database: $30/month
- **Total: $35/month**

**ECS:**
- ECS Fargate (2 tasks): $30/month
- Database: $30/month
- **Total: $60/month**

**Winner: Lambda without proxy** (but with connection challenges)

### High Traffic (1000 requests/minute)

**Lambda + RDS Proxy:**
- Lambda: $50/month
- RDS Proxy: $11/month
- Database: $50/month
- **Total: $111/month**

**Lambda without Proxy:**
- Lambda: $50/month
- Database: $80/month (larger instance for connections)
- **Total: $130/month**

**ECS:**
- ECS Fargate (4 tasks): $60/month
- Database: $50/month
- **Total: $110/month**

**Winner: Tie** (ECS slightly better performance)

## Recommendations by Use Case

### Choose Lambda When:
- ✅ Traffic is sporadic/unpredictable
- ✅ Cost optimization is critical
- ✅ You can use RDS Proxy
- ✅ Can tolerate occasional cold starts
- ✅ Read-heavy workloads

### Choose ECS When:
- ✅ Steady, predictable traffic
- ✅ Database-heavy operations
- ✅ Need consistent low latency
- ✅ Complex connection requirements
- ✅ Write-heavy workloads
- ✅ Need connection pooling to work optimally

### Use Both When:
- API endpoints: Lambda (variable load)
- Background jobs: Lambda (event-driven)
- Core services: ECS (steady load, DB-heavy)

## Implementation Example

### Lambda with RDS Proxy

```typescript
// CDK Stack
const vpc = new ec2.Vpc(this, 'VPC', { maxAzs: 2 });

const dbCluster = new rds.DatabaseCluster(this, 'Database', {
  engine: rds.DatabaseClusterEngine.auroraPostgres({
    version: rds.AuroraPostgresEngineVersion.VER_15_3
  }),
  writer: rds.ClusterInstance.serverlessV2('writer'),
  vpc,
  serverlessV2MinCapacity: 0.5,
  serverlessV2MaxCapacity: 2
});

const proxy = new rds.DatabaseProxy(this, 'Proxy', {
  proxyTarget: rds.ProxyTarget.fromCluster(dbCluster),
  secrets: [dbCluster.secret!],
  vpc,
  requireTLS: true,
  maxConnectionsPercent: 90,
  maxIdleConnectionsPercent: 50
});

const lambdaFunction = new lambda.Function(this, 'Function', {
  // ... other config
  vpc,
  vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  environment: {
    DB_HOST: proxy.endpoint,
    DB_PORT: '5432',
    DB_NAME: 'mydb'
  }
});

proxy.grantConnect(lambdaFunction);
```

### ECS with Optimized Pool

```typescript
// CDK Stack
const taskDefinition = new ecs.FargateTaskDefinition(this, 'Task', {
  memoryLimitMiB: 2048,
  cpu: 1024
});

taskDefinition.addContainer('app', {
  // ... other config
  environment: {
    SPRING_PROFILES_ACTIVE: 'ecs',
    DB_HOST: dbCluster.clusterEndpoint.hostname,
    DB_PORT: '5432',
    HIKARI_MAX_POOL_SIZE: '20',
    HIKARI_MIN_IDLE: '5'
  }
});
```

## Monitoring Metrics

### Lambda + Database
- ConcurrentExecutions (CloudWatch)
- DatabaseConnections (RDS)
- ProxyConnectionPoolUtilization (RDS Proxy)
- Duration (cold vs warm)

### ECS + Database
- DatabaseConnections (RDS)
- CPUUtilization (ECS)
- TargetResponseTime (ALB)
- ActiveConnectionCount (application metrics)

## Testing Strategy

1. **Baseline without DB**: Establish performance baseline
2. **Add DB with minimal load**: Measure connection overhead
3. **Ramp up concurrency**: Find connection limit breaking point
4. **Add RDS Proxy (Lambda)**: Measure improvement
5. **Compare steady-state**: ECS vs Lambda under sustained load

## Key Takeaway

**For database-heavy applications:**
- ECS is generally better due to connection pooling
- Lambda needs RDS Proxy to be competitive
- Lambda without proxy struggles at scale
- Cost difference is minimal at high traffic
- Performance difference is significant without proper architecture
