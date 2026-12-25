#!/bin/sh
# Installs the pinned Blood compiler into a directory: packaging/blood.sh DIR
set -eu
version=0.0.22
sum=f2189452575967f00d754e8a9c67dc6a915f9d8e8110b65514dcf52547e20b7b
mkdir -p "$1"
curl -fsSL --retry 3 -o "$1/blood.tar.gz" "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-linux-x86_64.tar.gz"
echo "$sum  $1/blood.tar.gz" | sha256sum -c -
tar -xzf "$1/blood.tar.gz" -C "$1"
rm "$1/blood.tar.gz"
"$1/blood" --version
