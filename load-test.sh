#!/bin/bash

# Load Testing Script for Lambda vs ECS Comparison
# Usage: ./load-test.sh <endpoint-url> <test-name> <duration-seconds> <concurrent-users>

set -e

ENDPOINT_URL=$1
TEST_NAME=$2
DURATION=${3:-60}
CONCURRENT_USERS=${4:-10}

if [ -z "$ENDPOINT_URL" ] || [ -z "$TEST_NAME" ]; then
    echo "Usage: $0 <endpoint-url> <test-name> [duration-seconds] [concurrent-users]"
    echo "Example: $0 https://api.example.com lambda-test 60 10"
    exit 1
fi

echo "Starting load test: $TEST_NAME"
echo "Endpoint: $ENDPOINT_URL"
echo "Duration: ${DURATION}s"
echo "Concurrent Users: $CONCURRENT_USERS"
echo "---"

# Check if Apache Bench is installed
if ! command -v ab &> /dev/null; then
    echo "Apache Bench (ab) not found. Installing..."
    if [[ "$OSTYPE" == "darwin"* ]]; then
        echo "Apache Bench should be pre-installed on macOS"
    elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
        sudo apt-get update && sudo apt-get install -y apache2-utils
    fi
fi

# Run the load test
RESULTS_FILE="load-test-results-${TEST_NAME}-$(date +%Y%m%d-%H%M%S).txt"

echo "Running test..."
ab -n $((DURATION * CONCURRENT_USERS)) \
   -c $CONCURRENT_USERS \
   -s 120 \
   -g "${RESULTS_FILE}.tsv" \
   "${ENDPOINT_URL}" | tee "$RESULTS_FILE"

echo ""
echo "Results saved to: $RESULTS_FILE"
echo "TSV data saved to: ${RESULTS_FILE}.tsv"
echo ""
echo "Key Metrics:"
grep -E "Time per request|Requests per second|Percentage of the requests" "$RESULTS_FILE" || true
