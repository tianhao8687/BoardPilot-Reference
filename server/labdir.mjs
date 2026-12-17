import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Keep disposable databases, native copies and browser runs next to this checkout.
export function tmpdir() {
  const dir = resolve('lab', 'runs')
  mkdirSync(dir, { recursive: true })
  return dir
}
