#!/usr/bin/env bash
# Compares two releases of Devvit as npm has them, for what the emulator leans on.
#
#   bash diff-devvit.sh <old> <new> [folder]
#
# <old> and <new> are versions or tags: 0.15.6, latest, next. Each release's @devvit/web, every package it depends
# on, and the few the emulator reads besides (protos, blob, web-view-scripts, shared-types, build-pack) are fetched
# with `npm pack` into the folder (a new one in the system's temp folder unless given) and unpacked, never installed
# or run. Then it prints:
#
#   1. Which platform services the SDK reaches in one and not the other. A service the SDK starts to call is one the
#      emulator has to answer, even when the service itself isn't new and so no .proto changed.
#   2. Every .proto that changed, with the rpc lines that were added or taken away.
#   3. Every other file that changed, leaving out what's built from another file there (.min.js, .map, .d.ts beside
#      its .js) and the protos' copies of their dependencies.
#
# Read the files themselves under the folder it names at the end, `diff -u <old>/<package>/package/<file>
# <new>/<package>/package/<file>`.
set -euo pipefail

old=${1:?"which release to compare from: bash diff-devvit.sh 0.15.6 next"}
new=${2:?"which release to compare to: bash diff-devvit.sh 0.15.6 next"}
root=${3:-$(mktemp -d "${TMPDIR:-/tmp}/devvit-diff.XXXX")}
mkdir -p "$root"

fetch() {
	local tag=$1 version deps
	version=$(npm view "@devvit/web@$tag" version | tail -1)
	deps=$(npm view "@devvit/web@$version" dependencies --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(Object.keys(JSON.parse(s)).filter(n=>n.startsWith("@devvit/")).map(n=>n.slice(8)).join(" ")))')
	mkdir -p "$root/$version"
	for package in web protos blob web-view-scripts shared-types build-pack $deps; do
		[ -d "$root/$version/$package" ] && continue
		local file
		file=$(cd "$root/$version" && npm pack "@devvit/$package@$version" --silent 2>/dev/null | tail -1) || { echo "  (no @devvit/$package@$version)" >&2; continue; }
		mkdir -p "$root/$version/$package"
		tar xzf "$root/$version/$file" -C "$root/$version/$package"
		rm "$root/$version/$file"
	done
	echo "$version"
}

echo "Fetching $old and $new into $root" >&2
a=$(fetch "$old")
b=$(fetch "$new")
cd "$root"

services() {
	grep -rhoE '\b[A-Z][A-Za-z0-9]+Definition\b' $(ls -d "$1"/*/ | grep -v '/protos/$') --include='*.js' | grep -v '^ServiceDefinition$' | sort -u
}
echo
echo "== Services the SDK reaches ($a → $b)"
reached=$(diff <(services "$a") <(services "$b") | grep '^[<>]' | sed "s/^</  only in $a:/; s/^>/  only in $b:/" || true)
echo "${reached:-  the same}"

echo
echo "== .proto files that changed"
protos=$(diff -rq "$a/protos/package/schema" "$b/protos/package/schema" 2>/dev/null | grep -v 'snootobuf' || true)
if [ -z "$protos" ]; then echo "  none"; fi
echo "$protos" | grep -E '^Files .* differ$' | while read -r _ left _ right _; do
	echo "  ${right#"$b"/protos/package/schema/}"
	diff "$left" "$right" | grep -E '^[<>] +rpc ' | sed 's/^</    removed/; s/^>/    added  /' || true
done || true
echo "$protos" | grep '^Only in' | sed "s|$root/||; s/^/  /" || true

echo
echo "== Other files that changed"
other=$(diff -rq "$a" "$b" | grep -v '/protos/' | grep -vE '\.(map|min\.js|min\.css)( |$)|package\.json|README\.md' | grep -vE '\.d\.ts( |$)' \
	| sed -E "s|^Files $a/([^/]*)/package/([^ ]*) and .* differ$|  changed      \1: \2|; s|^Only in $a/([^/:]*)/package/?([^:]*): (.*)$|  only in old  \1: \2/\3|; s|^Only in $b/([^/:]*)/package/?([^:]*): (.*)$|  only in new  \1: \2/\3|; s|: /|: |" || true)
echo "${other:-  none}"

echo
echo "Unpacked in $root/$a and $root/$b"
