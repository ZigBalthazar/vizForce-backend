#!/usr/bin/env bash
# Run this on your LAPTOP.
#
# Builds the app image and pushes it to your private Docker Hub repo. Nothing
# server-side to do after this — deploy/portainer-stack.yml pulls straight
# from Docker Hub, so Portainer handles the rest:
#   1. First time: Stacks -> Add stack -> Web editor -> paste
#      deploy/portainer-stack.yml -> set DB_PASSWORD (required) under
#      "Environment variables" -> Deploy the stack.
#   2. Later updates: after this script pushes a new tag, set IMAGE_TAG to
#      that tag in the stack's environment variables, tick "Re-pull image",
#      and click "Update the stack".
#
# Configure via the variables below, or override on the command line, e.g.:
#   IMAGE_TAG=v1.2.0 ./deploy/build-and-push.sh
set -euo pipefail

# --- edit these for your setup ---
DOCKERHUB_REPO="${DOCKERHUB_REPO:-zigbalthazar/vizforce}"
IMAGE_TAG="${IMAGE_TAG:-latest}"
# Set to e.g. "linux/amd64" if your laptop's CPU architecture differs from the
# server's (common case: Apple Silicon laptop -> a typical x86_64 Linux server).
# Leave empty to build for your laptop's own architecture.
PLATFORM="${PLATFORM:-}"
# --- end config ---

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

full_image="${DOCKERHUB_REPO}:${IMAGE_TAG}"

echo "==> Building ${full_image}"
if [[ -n "$PLATFORM" ]]; then
  docker build --platform "$PLATFORM" -t "$full_image" .
else
  docker build -t "$full_image" .
fi

echo "==> Pushing ${full_image} to Docker Hub"
if ! docker push "$full_image"; then
  echo "ERROR: push failed. If you're not authenticated yet, run 'docker login' and retry." >&2
  exit 1
fi

echo
echo "==> Done. In Portainer, set IMAGE_TAG=${IMAGE_TAG} in the stack's environment"
echo "    variables, tick \"Re-pull image\", and click \"Update the stack\"."
