/** Experiment posts: the registry data plus the Markdown bodies.

The data lives in ./registry-data.ts so that a Node script can read it without
Vite. This module adds the post bodies, which need `import.meta.glob`.
*/

import { EXPERIMENTS, type Experiment } from './registry-data'

export * from './registry-data'

const POSTS = import.meta.glob('./posts/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export function experimentBySlug(slug: string): Experiment | undefined {
  return EXPERIMENTS.find((e) => e.slug === slug)
}

export function postBody(slug: string, page?: string): string | null {
  return POSTS[page ? `./posts/${slug}/${page}.md` : `./posts/${slug}.md`] ?? null
}
