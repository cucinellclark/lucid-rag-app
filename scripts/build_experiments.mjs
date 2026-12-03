// Build frontend/public/experiments.json from the experiment registry.
//
// Reads frontend/src/experiments/registry-data.ts (the single source; do not
// hand-edit the output) and the dose-rate tables in frontend/src/lib/doseRates.ts,
// bundling both with rolldown (installed in frontend/node_modules through Vite).
// The chat tools (lucid_rag/app/chat_tools.py) and scripts/build_hypotheses.py
// read the output.
//
// Usage, from the repo root:
//     node scripts/build_experiments.mjs [--check]
//
// --check compares against the existing output without writing, and fails if
// it is stale.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FRONTEND = path.join(REPO, 'frontend')
const OUT = path.join(FRONTEND, 'public', 'experiments.json')
const ENTRIES = {
  registry: path.join(FRONTEND, 'src', 'experiments', 'registry-data.ts'),
  doseRates: path.join(FRONTEND, 'src', 'lib', 'doseRates.ts'),
}

async function loadModules() {
  const require = createRequire(path.join(FRONTEND, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  const bundle = await rolldown({ input: ENTRIES, logLevel: 'warn' })
  const { output } = await bundle.generate({ format: 'esm' })
  await bundle.close()
  const modules = {}
  for (const chunk of output) {
    if (chunk.type !== 'chunk' || !chunk.isEntry) continue
    if (chunk.imports.length) throw new Error(`${chunk.name} imports other chunks; expected none`)
    const url = `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`
    modules[chunk.name] = await import(url)
  }
  return modules
}

function build({ registry, doseRates }) {
  const experiments = registry.EXPERIMENTS
  const slugs = new Set()
  for (const e of experiments) {
    if (slugs.has(e.slug)) throw new Error(`duplicate experiment slug ${e.slug}`)
    slugs.add(e.slug)
  }
  return {
    source: 'frontend/src/experiments/registry-data.ts',
    groups: Object.fromEntries(registry.GROUP_ORDER.map((g) => [g, registry.GROUP_LABELS[g]])),
    experiments,
    doseRates: {
      unit: 'mGy/h',
      note:
        'Predicted and measured dose rates per code, from Study_RPE1_Recovery/actual_dose_rates.txt. ' +
        'd0 is the unirradiated control. Experiment 3 labels doses by their predicted rate; ' +
        'experiment3Labels maps each label to its dA-dE code.',
      codes: doseRates.RATES,
      experiment3Labels: doseRates.EXP3_TO_CAMPAIGN,
    },
  }
}

async function main() {
  const check = process.argv.includes('--check')
  const text = JSON.stringify(build(await loadModules()), null, 1) + '\n'
  if (check) {
    const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
    if (current !== text) {
      console.error(`build_experiments: ${path.relative(REPO, OUT)} is stale; rerun without --check`)
      process.exit(1)
    }
    console.log('build_experiments: ok')
    return
  }
  writeFileSync(OUT, text)
  console.log(`build_experiments: wrote ${path.relative(REPO, OUT)}`)
}

main().catch((e) => {
  console.error(`build_experiments: ${e.message}`)
  process.exit(1)
})
