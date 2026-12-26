#!/usr/bin/env bash

set -Eeuo pipefail

# --------------------------------------------------
# Configuration
# --------------------------------------------------

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

BUILD_ROOT="$PROJECT_DIR/staging-builds"
CONFIG_FILE="$PROJECT_DIR/deploy-staging.conf"

# --------------------------------------------------
# Error handling
# --------------------------------------------------

trap '
    echo ""
    echo "ERROR: Staging deployment upload failed."
    exit 1
' ERR

# --------------------------------------------------
# Step 1: Load deployment configuration
# --------------------------------------------------

if [[ ! -f "$CONFIG_FILE" ]]; then
    echo "ERROR: Deployment configuration not found."
    echo "Expected: $CONFIG_FILE"
    exit 1
fi

source "$CONFIG_FILE"

# Validate configuration
: "${DEPLOY_USER:?Missing DEPLOY_USER}"
: "${DEPLOY_HOST:?Missing DEPLOY_HOST}"
: "${REMOTE_BASE:?Missing REMOTE_BASE}"

SSH_PORT="${SSH_PORT:-22}"

REMOTE="${DEPLOY_USER}@${DEPLOY_HOST}"

# --------------------------------------------------
# Step 2: Identify local release
# --------------------------------------------------

echo "======================================"
echo " Starting Staging Deployment"
echo "======================================"

if [[ ! -d "$BUILD_ROOT" ]]; then
    echo "ERROR: staging-builds directory not found."
    echo "Run build-staging.sh first."
    exit 1
fi

mapfile -t RELEASES < <(
    find "$BUILD_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n'
)

if [[ ${#RELEASES[@]} -ne 1 ]]; then
    echo "ERROR: Expected exactly one release directory."
    echo "Found: ${#RELEASES[@]}"
    exit 1
fi

RELEASE_ID="${RELEASES[0]}"
RELEASE_DIR="$BUILD_ROOT/$RELEASE_ID"

echo "Release ID : $RELEASE_ID"
echo "Server     : $REMOTE"
echo "Destination: $REMOTE_BASE/incoming/$RELEASE_ID"

# --------------------------------------------------
# Step 3: Validate local release
# --------------------------------------------------

echo ""
echo "[1/3] Validating local release..."

for item in .next/BUILD_ID package.json package-lock.json next.config.mjs node_modules; do
    if [[ ! -e "$RELEASE_DIR/$item" ]]; then
        echo "ERROR: Required release artifact missing: $item"
        exit 1
    fi
done

# --------------------------------------------------
# Step 4: Create remote incoming directory
# --------------------------------------------------

echo ""
echo "[2/3] Preparing remote incoming directory..."

REMOTE_RELEASE_DIR="$REMOTE_BASE/incoming/$RELEASE_ID"

printf -v QUOTED_REMOTE_DIR '%q' "$REMOTE_RELEASE_DIR"

ssh -p "$SSH_PORT" "$REMOTE" \
    "mkdir -p $QUOTED_REMOTE_DIR"

# --------------------------------------------------
# Step 5: Upload using rsync
# --------------------------------------------------

echo ""
echo "[3/3] Uploading release to staging server..."

rsync -avz --delete --partial \
    --human-readable \
    --info=progress2 \
    -e "ssh -p $SSH_PORT" \
    "$RELEASE_DIR/" \
    "$REMOTE:$REMOTE_RELEASE_DIR/"

# --------------------------------------------------
# Complete
# --------------------------------------------------

echo ""
echo "======================================"
echo " Deployment Upload Completed"
echo "======================================"

echo "Release ID : $RELEASE_ID"
echo "Remote Path: $REMOTE_RELEASE_DIR"

echo ""
echo "Next step: Validate and activate the release on the server."