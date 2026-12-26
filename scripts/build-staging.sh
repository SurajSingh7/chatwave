#!/usr/bin/env bash

set -Eeuo pipefail

# -----------------------------------------
# Configuration
# -----------------------------------------

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

BUILD_ROOT="$PROJECT_DIR/staging-builds"

TIMESTAMP="$(date +%d%m%y%H%M%S)"
RELEASE_ID="v1-${TIMESTAMP}"

RELEASE_DIR="$BUILD_ROOT/$RELEASE_ID"

cd "$PROJECT_DIR"

echo "======================================"
echo " Starting Staging Build"
echo "======================================"

echo "Release: $RELEASE_ID"

# -----------------------------------------
# Step 1: Clean previous local build
# -----------------------------------------

echo "[1/5] Cleaning previous local builds..."

rm -rf "$BUILD_ROOT"

mkdir -p "$BUILD_ROOT"

# -----------------------------------------
# Step 2: Install dependencies
# -----------------------------------------

echo "[2/5] Installing dependencies..."

npm ci

# -----------------------------------------
# Step 3: Generate staging build
# -----------------------------------------

echo "[3/5] Building staging application..."

npm run build:staging

if [[ ! -f ".next/BUILD_ID" ]]; then
    echo "ERROR: Next.js build output not found."
    exit 1
fi

# -----------------------------------------
# Step 4: Create release package
# -----------------------------------------

echo "[4/5] Creating release package..."

mkdir -p "$RELEASE_DIR"

cp -a .next "$RELEASE_DIR/"

if [[ -d public ]]; then
    cp -a public "$RELEASE_DIR/"
fi

cp package.json package-lock.json next.config.mjs .env.staging "$RELEASE_DIR/"

# -----------------------------------------
# Step 5: Install production dependencies
# -----------------------------------------

echo "[5/5] Installing production dependencies..."

cd "$RELEASE_DIR"

npm ci --omit=dev --no-audit --no-fund

echo ""
echo "======================================"
echo " Staging Build Completed"
echo "======================================"

echo "Release ID: $RELEASE_ID"
echo "Build Path: $RELEASE_DIR"

echo ""

echo "Next step: Upload this release to the server."