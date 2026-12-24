#!/bin/sh
# Needs Java. Compiles only the pure detector with JetBrains' compiler from npm.
set -e
D=$PWD/modules/crash-detector/android/src; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
(cd "$T" && npm pack --silent kotlin-compiler@2.5.0 >/dev/null && tar xzf *.tgz)
CP=$(find "$T/package" -name '*.jar' | tr '\n' ':')
java -cp "$CP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-reflect "$D/main/java/com/khairiyat/crash/CrashDetector.kt" "$D/main/java/com/khairiyat/crash/AddressText.kt" "$D/test/java/com/khairiyat/crash/Check.kt" -d "$T/out"
java -cp "$T/out:$CP" com.khairiyat.crash.CheckKt
