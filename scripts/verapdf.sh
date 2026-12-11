#!/usr/bin/env bash
# Validates PDF files against PDF/A with the veraPDF greenfield CLI.
#
# Dev-only helper: NinoxDocumentViewer itself never calls veraPDF. On first run it
#   1. installs a Java runtime through mise (java@temurin-21) unless one is already installed there,
#   2. downloads the veraPDF installer into .tools/verapdf-download and installs the CLI headlessly
#      into .tools/verapdf (gitignored).
#
# Usage:
#   scripts/verapdf.sh [--flavour 1b|2b|3b|0] [--format text|xml|html|json] [-v] FILE.pdf...
#
# `--flavour 0` (the default) lets veraPDF pick the flavour from the file's XMP `pdfaid` entry.
# Any other option starting with `-` is passed to veraPDF unchanged (`-v` lists failed rules).
# Exit code is non-zero when any file fails validation or veraPDF cannot run.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$ROOT/.tools"
VERAPDF_HOME="$TOOLS/verapdf"
DOWNLOAD_DIR="$TOOLS/verapdf-download"
JAVA_TOOL="java@temurin-21"
INSTALLER_URL="https://software.verapdf.org/releases/verapdf-installer.zip"

flavour="0"
format="text"
files=()
extra=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    -f|--flavour) flavour="$2"; shift 2 ;;
    --format) format="$2"; shift 2 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    -*) extra+=("$1"); shift ;;
    *) files+=("$1"); shift ;;
  esac
done

if [[ ${#files[@]} -eq 0 ]]; then
  echo "usage: scripts/verapdf.sh [--flavour 1b|2b|3b|0] [--format text|xml|html|json] FILE.pdf..." >&2
  exit 2
fi

if ! command -v mise >/dev/null 2>&1; then
  echo "mise is required to install Java (https://mise.jdx.dev)" >&2
  exit 1
fi

# macOS ships a /usr/bin/java stub without a JDK, so always use the mise-managed runtime.
if ! mise where "$JAVA_TOOL" >/dev/null 2>&1; then
  echo "Installing $JAVA_TOOL via mise..." >&2
  mise install "$JAVA_TOOL" >&2
fi
JAVA_HOME="$(mise where "$JAVA_TOOL")"
if [[ -d "$JAVA_HOME/Contents/Home" ]]; then
  JAVA_HOME="$JAVA_HOME/Contents/Home"
fi
export JAVA_HOME
JAVA="$JAVA_HOME/bin/java"

if [[ ! -x "$VERAPDF_HOME/verapdf" ]]; then
  echo "Installing veraPDF greenfield CLI into $VERAPDF_HOME..." >&2
  rm -rf "$DOWNLOAD_DIR"
  mkdir -p "$DOWNLOAD_DIR"
  curl -fsSL "$INSTALLER_URL" -o "$DOWNLOAD_DIR/verapdf-installer.zip"
  unzip -q "$DOWNLOAD_DIR/verapdf-installer.zip" -d "$DOWNLOAD_DIR/unpacked"
  installer_jar="$(find "$DOWNLOAD_DIR/unpacked" -name 'verapdf-izpack-installer-*.jar' | head -n 1)"
  if [[ -z "$installer_jar" ]]; then
    echo "veraPDF installer jar not found in the downloaded archive" >&2
    exit 1
  fi
  # IzPack auto-install descriptor; pack names match the packs the installer offers.
  cat >"$DOWNLOAD_DIR/auto-install.xml" <<EOF
<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<AutomatedInstallation langpack="eng">
  <com.izforge.izpack.panels.htmlhello.HTMLHelloPanel id="welcome"/>
  <com.izforge.izpack.panels.target.TargetPanel id="install_dir">
    <installpath>$VERAPDF_HOME</installpath>
  </com.izforge.izpack.panels.target.TargetPanel>
  <com.izforge.izpack.panels.packs.PacksPanel id="sdk_pack_select">
    <pack index="0" name="veraPDF GUI" selected="true"/>
    <pack index="1" name="veraPDF CLI" selected="true"/>
  </com.izforge.izpack.panels.packs.PacksPanel>
  <com.izforge.izpack.panels.install.InstallPanel id="install"/>
  <com.izforge.izpack.panels.finish.FinishPanel id="finish"/>
</AutomatedInstallation>
EOF
  "$JAVA" -jar "$installer_jar" "$DOWNLOAD_DIR/auto-install.xml" >&2
  rm -rf "$DOWNLOAD_DIR"
fi

exec "$VERAPDF_HOME/verapdf" --flavour "$flavour" --format "$format" ${extra[@]+"${extra[@]}"} "${files[@]}"
