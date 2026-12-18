import {afterEach, describe, expect, it} from '@jest/globals'
import {promises as fsPromises} from 'fs'
import {tmpdir} from 'os'
import {join} from 'path'
import {getCategories} from '../src/category.js'
import type {Inputs} from '../src/context.js'

let tempDir: string | undefined

afterEach(async () => {
  if (tempDir) {
    await fsPromises.rm(tempDir, {recursive: true, force: true})
    tempDir = undefined
  }
})

describe('getCategories', () => {
  it('trims string titles and defaults missing or non-string titles', async () => {
    tempDir = await fsPromises.mkdtemp(join(tmpdir(), 'draft-release-category-'))
    const configPath = join(tempDir, 'release.yml')
    await fsPromises.writeFile(
      configPath,
      `changelog:
  categories:
    - title: "  Features  "
      labels:
        - enhancement
    - labels:
        - bug
    - title: 123
      labels:
        - change
`,
    )

    const categories = await getCategories({configPath} as Inputs)

    expect(categories).toEqual([
      {title: 'Features', labels: ['enhancement']},
      {title: '', labels: ['bug']},
      {title: '', labels: ['change']},
    ])
  })
})
