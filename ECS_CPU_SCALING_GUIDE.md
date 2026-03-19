# ECS vCPU Scaling Guide

## Current Configuration

```typescript
// cdk/lib/spring-boot-ecs-stack.ts
const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
  memoryLimitMiB: 2048,  // 2 GB
  cpu: 1024              // 1 vCPU
});
```

## Valid Fargate CPU/Memory Combinations

AWS Fargate has specific valid combinations:

| CPU (vCPU) | Memory Options (GB) | Cost/Hour | Use Case |
|------------|---------------------|-----------|----------|
| 256 (0.25) | 0.5, 1, 2 | $0.01 | Very light workloads |
| 512 (0.5) | 1, 2, 3, 4 | $0.02 | Light workloads |
| 1024 (1) | 2, 3, 4, 5, 6, 7, 8 | $0.04 | **Current - Recommended** |
| 2048 (2) | 4-16 GB | $0.08 | Heavy workloads |
| 4096 (4) | 8-30 GB | $0.16 | Very heavy workloads |

## Recommended Configurations

### Option 1: Current (1 vCPU, 2 GB) - RECOMMENDED
```typescript
cpu: 1024,
memoryLimitMiB: 2048
```
**Cost:** $0.16/hour × 4 tasks = $0.64/hour (~$460/month)
**Capacity:** ~100 req/sec per task, 400 req/sec total
**Best for:** Most Spring Boot applications

### Option 2: High Performance (2 vCPU, 4 GB)
```typescript
cpu: 2048,
memoryLimitMiB: 4096
```
**Cost:** $0.32/hour × 4 tasks = $1.28/hour (~$920/month)
**Capacity:** ~200 req/sec per task, 800 req/sec total
**Best for:** High-traffic applications

### Option 3: Balanced (1 vCPU, 4 GB)
```typescript
cpu: 1024,
memoryLimitMiB: 4096
```
**Cost:** $0.20/hour × 4 tasks = $0.80/hour (~$576/month)
**Capacity:** ~100 req/sec per task, 400 req/sec total
**Best for:** Memory-intensive applications

### Option 4: Cost-Optimized (2 vCPU, 4 GB, 2 tasks)
```typescript
cpu: 2048,
memoryLimitMiB: 4096,
desiredCount: 2  // Reduce from 4 to 2
```
**Cost:** $0.32/hour × 2 tasks = $0.64/hour (~$460/month)
**Capacity:** ~200 req/sec per task, 400 req/sec total
**Best for:** Same capacity, fewer tasks, same cost

## How to Change

### Step 1: Edit the Stack

Open `cdk/lib/spring-boot-ecs-stack.ts` and modify:

```typescript
const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
  memoryLimitMiB: 4096,  // Change this
  cpu: 2048              // Change this
});
```

### Step 2: Deploy

```bash
cd cdk
npx cdk deploy SpringBootEcsStack
```

### Step 3: Monitor Deployment

```bash
# Watch service update
aws ecs describe-services \
  --cluster <cluster-name> \
  --services <service-name> \
  --region eu-west-1 \
  --query 'services[0].events[0:5]'
```

### Step 4: Verify New Tasks

```bash
# Check task definition
aws ecs describe-task-definition \
  --task-definition <task-def-arn> \
  --region eu-west-1 \
  --query 'taskDefinition.{CPU:cpu,Memory:memory}'
```

## Deployment Behavior

When you change CPU/Memory:
1. ECS creates new task definition revision
2. Service updates with rolling deployment
3. New tasks start with new resources
4. Old tasks drain and terminate
5. Takes ~5-10 minutes

## Monitoring After Change

### Check CPU Utilization

```bash
# Via CloudWatch
aws cloudwatch get-metric-statistics \
  --namespace AWS/ECS \
  --metric-name CPUUtilization \
  --dimensions Name=ServiceName,Value=<service> Name=ClusterName,Value=<cluster> \
  --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%S) \
  --period 300 \
  --statistics Average,Maximum \
  --region eu-west-1
```

### Target CPU Utilization

- **< 50%**: Over-provisioned (can reduce)
- **50-70%**: Optimal range
- **70-85%**: Acceptable under load
- **> 85%**: Under-provisioned (increase CPU)

## Cost Comparison

### Current Setup (4 tasks × 1 vCPU)
- Per task: $0.04/hour
- Total: $0.16/hour
- Monthly: ~$115/month
- With 4 tasks: ~$460/month

### If You Double CPU (4 tasks × 2 vCPU)
- Per task: $0.08/hour
- Total: $0.32/hour
- Monthly: ~$230/month
- With 4 tasks: ~$920/month
- **Increase: $460/month**

### Alternative: Fewer, Larger Tasks (2 tasks × 2 vCPU)
- Per task: $0.08/hour
- Total: $0.16/hour
- Monthly: ~$230/month
- With 2 tasks: ~$460/month
- **Same cost, same capacity!**

## Recommendation

### For Your Current Issue (Timeouts)

**Deploy the current changes first:**
```bash
cd cdk
npx cdk deploy SpringBootEcsStack
```

This will update from 0.5 vCPU → 1 vCPU, which should fix the timeout issue.

### If Still Having Issues

Try Option 4 (2 tasks × 2 vCPU):
- Same cost as current
- Better performance per task
- Simpler to manage
- Less connection overhead

### How to Implement Option 4

```typescript
// cdk/lib/spring-boot-ecs-stack.ts

// Task Definition
const taskDefinition = new ecs.FargateTaskDefinition(this, 'SpringBootTaskDef', {
  memoryLimitMiB: 4096,  // 4 GB
  cpu: 2048              // 2 vCPU
});

// Service
const service = new ecs.FargateService(this, 'SpringBootService', {
  cluster,
  taskDefinition,
  desiredCount: 2,  // Reduce from 4 to 2
  // ... rest of config
});

// Auto Scaling
const scaling = service.autoScaleTaskCount({
  minCapacity: 2,  // Reduce from 4
  maxCapacity: 8   // Reduce from 10
});
```

## Testing After Change

### Step 1: Wait for Deployment
```bash
# Wait 5-10 minutes for new tasks to be healthy
```

### Step 2: Verify Health
```bash
# Check all targets are healthy
aws elbv2 describe-target-health \
  --target-group-arn <tg-arn> \
  --region eu-west-1
```

### Step 3: Test Manually
```bash
# Should respond quickly
curl -w "Time: %{time_total}s\n" http://your-alb/api/hello
```

### Step 4: Run Load Test
```bash
./load-test.sh \
  http://your-alb/api/hello \
  ecs-after-cpu-increase \
  60 \
  10
```

### Step 5: Compare Results
```bash
# Should complete all 600 requests
# No timeouts
# Throughput: 100-200 req/sec
# Mean latency: 30-50ms
```

## Rollback Plan

If issues occur:

```bash
# Revert changes in git
git checkout HEAD -- cdk/lib/spring-boot-ecs-stack.ts

# Redeploy
cd cdk
npx cdk deploy SpringBootEcsStack
```

## Summary

1. **Current change (0.5 → 1 vCPU)**: Already in code, just deploy
2. **If still issues**: Try 2 vCPU per task
3. **Cost optimization**: Use fewer, larger tasks
4. **Monitor**: CPU utilization should be 50-70%
5. **Test**: Run load test after each change
