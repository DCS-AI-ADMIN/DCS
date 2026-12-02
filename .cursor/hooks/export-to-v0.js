#!/usr/bin/env node
/**
 * After a successful `git commit`, push the current branch to origin
 * so the v0-linked GitHub remote (and v0 chat sync) receive the change.
 *
 * Reads afterShellExecution JSON from stdin. Always exits 0 (fail-open).
 */
const { execSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')

function readInput() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  } catch {
    return {}
  }
}

function sh(cmd, opts = {}) {
  return execSync(cmd, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  }).trim()
}

function log(msg) {
  try {
    fs.appendFileSync('.cursor/hooks/export-to-v0.log', `${new Date().toISOString()} ${msg}\n`)
  } catch {
    // ignore logging failures
  }
}

const input = readInput()
const command = String(input.command ?? input.cmd ?? '')
const exitCode = Number(input.exitCode ?? input.exit_code ?? input.status ?? 0)

if (!/\bgit\b[\s\S]*\bcommit\b/i.test(command)) {
  process.exit(0)
}
if (exitCode !== 0) {
  process.exit(0)
}
// Skip dry-runs / amend-only probes that did not create a commit if status is clean ahead check fails later.
try {
  const branch = sh('git rev-parse --abbrev-ref HEAD')
  if (!branch || branch === 'HEAD') {
    log('skip: detached HEAD')
    process.exit(0)
  }

  // Prefer configured upstream; otherwise compare to origin/<branch> when it exists.
  let remoteRef = null
  const upstream = spawnSync('git', ['rev-parse', '--abbrev-ref', '@{upstream}'], {
    encoding: 'utf8',
  })
  if (upstream.status === 0) {
    remoteRef = '@{upstream}'
  } else {
    const remoteBranch = spawnSync('git', ['rev-parse', '--verify', `origin/${branch}`], {
      encoding: 'utf8',
    })
    if (remoteBranch.status === 0) remoteRef = `origin/${branch}`
  }

  if (remoteRef) {
    const ahead = sh(`git rev-list --count ${remoteRef}..HEAD`)
    if (ahead === '0') {
      log(`skip: ${branch} already on origin`)
      process.exit(0)
    }
  }

  const push = spawnSync('git', ['push', '-u', 'origin', 'HEAD'], {
    encoding: 'utf8',
  })
  if (push.status === 0) {
    log(`pushed ${branch} → origin (v0 export)`)
  } else {
    log(`push failed on ${branch}: ${push.stderr || push.stdout || push.status}`)
  }
} catch (err) {
  log(`error: ${err instanceof Error ? err.message : String(err)}`)
}

process.exit(0)
