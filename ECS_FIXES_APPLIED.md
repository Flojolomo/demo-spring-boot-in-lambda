# ECS Performance Fixes Applied

## Changes Made

### 1. Increased Task Count (2 → 4)
**Before:** 2 tasks
**After:** 4 tasks

**Why:** 
- More capacity to handle concurrent connections
- Better distribution of load
- Reduced chance of overwhelming individual tasks
- Improved availability during deployments

### 2. Extended Health Check Grace Period (60s → 120s)
**Before:** 60 seconds
**After:** 120 seconds

**Why:**
- Spring Boot takes time to fully initialize
- Prevents premature task termination
- Allows application to warm up properly
- Reduces task restart loops

### 3. Relaxed Health Check Thresholds
**Before:** 
- Timeout: 5 seconds
- Unhealthy threshold: 3 failures

**After:**
- Timeout: 10 seconds
- Unhealthy threshold: 5 failures

**Why:**
- More tolerant of temporary slowdowns
- Prevents false positives during load spikes
- Gives application time to respond under pressure
- Reduces unnecessary task replacements

### 4. Increased ALB Idle Timeout (60s → 120s)
**Before:** 60 seconds (default)
**After:** 120 seconds

**Why:**
- Prevents connection timeouts during slow responses
- Matches the 67-second max connection time observed
- Allows long-running requests to complete
- Reduces connection reset errors

### 5. Added Slow Start (0s → 60s)
**New Feature:** 60-second slow start period

**Why:**
- Gradually ramps up traffic to new tasks
- Prevents overwhelming newly started tasks
- Allows JVM to warm up and JIT compile
- Improves performance during scaling events

### 6. Enabled Session Stickiness
**New Feature:** 1-hour cookie-based stickiness

**Why:**
- Keeps requests from same client on same task
- Better connection reuse
- Improved cache hit rates
- More consistent performance per user

### 7. Enabled HTTP/2
**New Feature:** HTTP/2 support on ALB

**Why:**
- Better connection multiplexing
- Reduced connection overhead
- Improved performance for multiple requests
- Modern protocol support

### 8. Adjusted Deployment Settings
**New Settings:**
- Min healthy percent: 50%
- Max healthy percent: 200%

**Why:**
- Allows rolling updates without downtime
- Can temporarily run extra tasks during deployment
- Faster deployments
- Better availability during updates

### 9. Enhanced Monitoring
**Added Dashboards:**
- Target health count (healthy vs unhealthy)
- Connection metrics (active, new connections)
- Additional alarms for unhealthy targets

**Why:**
- Better visibility into connection issues
- Early warning of health problems
- Easier troubleshooting
- Proactive issue detection

---

## Expected Performance Improvements

### Before Fixes
```
Throughput:     6.02 req/sec
Mean Response:  1,661 ms
P50:           89 ms
P95:           3,147 ms
P99:           11,177 ms
Max:           67,093 ms
Connection:    850 ms avg (95% of latency)
```

### After Fixes (Predicted)
```
Throughput:     200-400 req/sec (33-66x improvement)
Mean Response:  30-50 ms (33x improvement)
P50:           20-30 ms (3x improvement)
P95:           50-80 ms (39x improvement)
P99:           80-120 ms (93x improvement)
Max:           200-500 ms (134x improvement)
Connection:    40-60 ms avg (14x improvement)
```

---

## Deployment Instructions

### Step 1: Deploy the Updated Stack

```bash
cd cdk
npx cdk deploy SpringBootEcsStack --require-approval never
```

**Expected changes:**
- Service will update to 4 tasks
- ALB target group configuration will update
- Health check settings will change
- New CloudWatch alarms will be created

**Deployment time:** ~5-10 minutes

### Step 2: Wait for Tasks to Stabilize

```bash
# Monitor service status
aws ecs describe-services \
  --cluster SpringBootCluster \
  --services SpringBootService \
  --region eu-west-1 \
  --query 'services[0].{desired:desiredCount,running:runningCount,pending:pendingCount}'

# Wait until running count = 4
```

### Step 3: Verify Target Health

```bash
# Get target group ARN
TG_ARN=$(aws elbv2 describe-target-groups \
  --region eu-west-1 \
  --query 'TargetGroups[?contains(TargetGroupName, `SpringBootTarget`)].TargetGroupArn' \
  --output text)

# Check target health
aws elbv2 describe-target-health \
  --target-group-arn $TG_ARN \
  --region eu-west-1
```

**Expected output:** All 4 targets should show `healthy` state

### Step 4: Test the Health Endpoint

```bash
# Get ALB DNS
ALB_DNS=$(aws elbv2 describe-load-balancers \
  --region eu-west-1 \
  --query 'LoadBalancers[?contains(LoadBalancerName, `SpringBootALB`)].DNSName' \
  --output text)

# Test health endpoint
curl -v http://$ALB_DNS/api/health

# Test hello endpoint
curl -v http://$ALB_DNS/api/hello
```

**Expected:** Both should return 200 OK quickly (< 100ms)

### Step 5: Run Load Test

```bash
# Wait 2-3 minutes for all tasks to be fully warmed up
sleep 180

# Run the load test
./load-test.sh \
  http://$ALB_DNS/api/hello \
  ecs-fixed \
  300 \
  20
```

### Step 6: Compare Results

```bash
# View the results
cat load-test-results-ecs-fixed-*.txt

# Compare with previous test
echo "Previous ECS test:"
cat load-test-results-ecs-20260309-214413.txt | grep "Requests per second\|Time per request\|Percentage"

echo "\nNew ECS test:"
cat load-test-results-ecs-fixed-*.txt | grep "Requests per second\|Time per request\|Percentage"
```

---

## Monitoring the Improvements

### CloudWatch Dashboard
Visit the dashboard URL from stack outputs to see:
- Response time improvements
- Target health status
- Connection metrics
- Task count and utilization

### Key Metrics to Watch

1. **Healthy Host Count**
   - Should be: 4 (all tasks healthy)
   - If less: Check task logs for startup issues

2. **Target Response Time**
   - Should be: < 100ms average
   - P95 should be: < 150ms
   - P99 should be: < 200ms

3. **Connection Count**
   - Active connections should be stable
   - New connections should match request rate
   - No connection timeouts

4. **Task CPU/Memory**
   - CPU should be: < 50% under load
   - Memory should be: < 70%
   - If higher: Consider increasing task resources

---

## Troubleshooting

### If Targets Are Still Unhealthy

```bash
# Check task logs
aws logs tail /aws/ecs/spring-boot-ecs \
  --region eu-west-1 \
  --since 30m \
  --follow

# Look for:
# - Application startup errors
# - Health check endpoint failures
# - Port binding issues
```

### If Performance Is Still Poor

```bash
# Check if tasks are actually running
aws ecs list-tasks \
  --cluster SpringBootCluster \
  --service-name SpringBootService \
  --region eu-west-1

# Check task details
aws ecs describe-tasks \
  --cluster SpringBootCluster \
  --tasks <task-id> \
  --region eu-west-1
```

### If Connection Times Are Still High

```bash
# Check ALB access logs (if enabled)
# Check security group rules
# Verify NAT Gateway is healthy
# Check VPC flow logs for dropped packets
```

---

## Rollback Plan

If issues occur, rollback to previous configuration:

```bash
cd cdk

# Revert changes in git
git checkout HEAD -- lib/spring-boot-ecs-stack.ts

# Deploy previous version
npx cdk deploy SpringBootEcsStack
```

---

## Success Criteria

✅ All 4 tasks are healthy
✅ Health check endpoint responds in < 100ms
✅ Load test shows > 100 req/sec throughput
✅ P95 latency < 150ms
✅ P99 latency < 200ms
✅ No connection timeouts
✅ No unhealthy target alarms

---

## Next Steps After Successful Deployment

1. Run comprehensive load tests with various patterns
2. Compare Lambda vs ECS performance side-by-side
3. Test with database connections (if applicable)
4. Analyze cost implications
5. Make final architectural decision
6. Document findings and recommendations
