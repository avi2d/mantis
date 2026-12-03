#!/usr/bin/env bun

if (process.argv[2] === "--help") {
  console.log("mantis: usage: mantis check <gate> | mantis lint | mantis --help\nGates: comments");
} else {
  console.log("mantis: comments (tree): no findings");
}
