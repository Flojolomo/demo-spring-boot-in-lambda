# ECS Timeout Issue Analysis

## Problem Summary

**Symptom:** Load test hangs after ~500 requests with "apr_socket_recv: Operation timed out (60)"

**Current Status:**
- ✅ 4 ECS tasks running
- ✅ All 4 targets healthy in ALB
- ✅ Health endpoint responds in ~190ms
- ✅ Hello endpoint responds in ~82ms (when not under load)
- ❌ Timeouts occur after ~500 requests during load test

## Root Cause Analysis

### Likely Causes (in order of probability)

#### 1. Task Resource Exhaustion (Most Likely)
**Current Configuration:**
- CPU: 512 (0.5 vCPU per task)
- Memory: 1024 MB per task
- 4 tasks total = 2 vCPU, 4 GB RAM

**Problem:**
- Spring Boot on JVM is CPU-intensive
- 0.5 vCPU per task is very low
- Under load, tasks hit CPU throttling
- Requests queue up and timeout

**Evidence:**
- Works fine for first ~500 requests
- Then suddenly starts timing out
- Suggests gradual resource exhaustion

#### 2. Connection Pool Exhaustion
**Tomcat Default Settings:**
- Max threads: 200
- Max connections: 8192
- Accept count: 100

**Problem:**
- With 10 concurrent users hitting 4 tasks
- Each task handling ~2-3 concurrent requests
- Should be fine, but...
- If requests are slow due to CPU throttling
- Threads get tied up
- New connections timeout

#### 3. ALB Connection Limits
**Current Settings:**
- Idle timeout: 120s (we set this)
- Target connection limit: Default (not set)

**Problem:**
- ALB might be hitting connection limits per target
- Default is usually sufficient, but...
- Under sustained load, connections might not be released fast enough

#### 4. Network/NAT Gateway Bottleneck
**Current Setup:**
- 1 NAT Gateway for 2 AZs
- Tasks in private subnets

**Problem:**
- All outbound traffic goes through 1 NAT Gateway
- Could be a bottleneck under load
- Less likely since we're just returning JSON

## Diagnostic Evidence

### What Works
```bash
# Single request: 82ms ✅
curl http://ALB/api/hello

# Health check: 190ms ✅  
curl http://ALB/api/health

# First 500 requests: OK ✅
# Requests 500-600: Timeout ❌
```

### What This Tells Us
- Application code is fine
- Infrastructure is healthy
- Problem is resource capacity under sustained load

## Solutions (Ordered by Impact)

### Solution 1: Increase Task CPU/Memory (CRITICAL)

**Change:**
```typescript
const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
  memoryLimitMiB: 2048,  // 1024 → 2048 (2x)
  cpu: 1024              // 512 → 1024 (2x)
});
```

**Why:**
- Spring Boot needs more CPU for JVM
- 0.5 vCPU is insufficient under load
- 1 vCPU per task is minimum recommended
- 2 GB RAM gives JVM more headroom

**Expected Impact:** 
- Should handle 100+ req/sec per task
- Total capacity: 400+ req/sec
- Eliminates CPU throttling

**Cost Impact:**
- Current: 4 tasks × 0.5 vCPU × $0.04/hour = $0.08/hour
- New: 4 tasks × 1 vCPU × $0.04/hour = $0.16/hour
- Increase: $0.08/hour (~$58/month)

### Solution 2: Reduce Task Count, Increase Size

**Alternative Approach:**
```typescript
const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
  memoryLimitMiB: 4096,  // 4 GB
  cpu: 2048              // 2 vCPU
});

const service = new ecs.FargateService(this, 'SpringBootService', {
  desiredCount: 2,       // 4 → 2
  // ...
});
```

**Why:**
- Fewer, larger tasks
- Better resource utilization
- Less overhead
- Still have HA with 2 tasks

**Expected Impact:**
- Each task can handle 200+ req/sec
- Total capacity: 400+ req/sec
- Better performance per task

**Cost Impact:**
- 2 tasks × 2 vCPU × $0.04/hour = $0.16/hour
- Same cost as Solution 1
- But better performance

### Solution 3: Configure Tomcat Thread Pool

**Add to application-ecs.properties:**
```properties
# Increase Tomcat thread pool
server.tomcat.threads.max=400
server.tomcat.threads.min-spare=50
server.tomcat.max-connections=10000
server.tomcat.accept-count=200

# Connection timeout
server.tomcat.connection-timeout=30000

# Keep-alive
server.tomcat.keep-alive-timeout=60000
server.tomcat.max-keep-alive-requests=1000
```

**Why:**
- Allows more concurrent requests per task
- Better connection reuse
- Prevents connection exhaustion

**Expected Impact:**
- Moderate improvement
- Won't fix CPU throttling
- But helps with connection management

### Solution 4: Enable ALB Connection Draining

**Add to CDK:**
```typescript
const targetGroup = listener.addTargets('SpringBootTarget', {
  // ... existing config
  deregistrationDelay: cdk.Duration.seconds(60),  // Increased from 30
  connectionTerminationEnabled: true,              // New
});
```

**Why:**
- Gracefully closes connections
- Prevents abrupt terminations
- Better handling of slow requests

**Expected Impact:**
- Minor improvement
- Helps with cleanup
- Won't fix core issue

### Solution 5: Add More NAT Gateways

**Change:**
```typescript
const vpc = new ec2.Vpc(this, 'SpringBootVpc', {
  maxAzs: 2,
  natGateways: 2  // 1 → 2 (one per AZ)
});
```

**Why:**
- Eliminates NAT Gateway as bottleneck
- Better network throughput
- More resilient

**Expected Impact:**
- Minimal (likely not the issue)
- But good for production

**Cost Impact:**
- +$32/month per NAT Gateway
- Total: +$32/month

## Recommended Action Plan

### Phase 1: Quick Fix (Do This Now)

1. **Increase task resources** (Solution 1 or 2)
2. **Configure Tomcat** (Solution 3)
3. **Redeploy and test**

### Phase 2: Optimization (After Testing)

4. **Add connection draining** (Solution 4)
5. **Consider 2nd NAT Gateway** (Solution 5)
6. **Fine-tune based on results**

## Implementation

### Step 1: Update Task Definition

```bash
# Edit cdk/lib/spring-boot-ecs-stack.ts
# Change CPU from 512 to 1024
# Change Memory from 1024 to 2048
```

### Step 2: Update Tomcat Configuration

```bash
# Edit lambda/src/main/resources/application-ecs.properties
# Add Tomcat thread pool settings
```

### Step 3: Deploy

```bash
cd cdk
npx cdk deploy SpringBootEcsStack
```

### Step 4: Wait for Deployment

```bash
# Monitor deployment
aws ecs describe-services \
  --cluster <cluster-name> \
  --services <service-name> \
  --region eu-west-1 \
  --query 'services[0].events[0:5]'
```

### Step 5: Retest

```bash
# Wait 2-3 minutes for tasks to stabilize
sleep 180

# Run load test
./load-test.sh \
  http://ALB-DNS/api/hello \
  ecs-optimized \
  60 \
  10
```

## Expected Results After Fix

### Before (Current)
```
Requests completed: 524/600 (87%)
Timeouts: After ~500 requests
Throughput: N/A (test incomplete)
```

### After (Predicted)
```
Requests completed: 600/600 (100%)
Throughput: 200-400 req/sec
Mean Response: 30-50 ms
P95: 50-80 ms
P99: 80-120 ms
No timeouts
```

## Alternative: Use Provisioned Concurrency on Lambda

If ECS continues to have issues, Lambda with Provisioned Concurrency might be better:

**Lambda Advantages:**
- No infrastructure management
- Automatic scaling
- Pay per request
- No timeout issues under load

**Lambda with Provisioned Concurrency:**
- Eliminates cold starts
- Consistent performance
- Costs ~$35/month for 5 instances
- Can handle 100+ req/sec

**Recommendation:**
- Fix ECS first (it should work)
- If issues persist, consider Lambda + Provisioned Concurrency
- Or use both: Lambda for API, ECS for background jobs

## Monitoring After Fix

### Key Metrics to Watch

1. **CPU Utilization**
   - Should be: < 70% under load
   - If higher: Need more CPU

2. **Memory Utilization**
   - Should be: < 80%
   - If higher: Need more memory

3. **Target Response Time**
   - Should be: < 100ms average
   - P95 should be: < 150ms

4. **Active Connection Count**
   - Should be: Stable
   - No sudden spikes or drops

5. **Healthy Host Count**
   - Should be: 4 (all tasks)
   - If less: Check task logs

## Conclusion

The timeout issue is almost certainly due to insufficient CPU resources (0.5 vCPU per task). Doubling the CPU to 1 vCPU per task should resolve the issue and allow the service to handle sustained load without timeouts.

Cost increase is minimal (~$58/month) and worth it for reliable performance.
