import {mkdtemp, rm, writeFile} from 'fs/promises'
import {tmpdir} from 'os'
import {join} from 'path'
import {jest, describe, expect, it, beforeEach} from '@jest/globals'

import * as githubfix from '../__fixtures__/github.js'
import * as corefix from '../__fixtures__/core.js'
import {markdown} from '../__fixtures__/markdown.js'

jest.unstable_mockModule('@actions/github', () => githubfix)
jest.unstable_mockModule('@actions/core', () => corefix)

const github = await import('@actions/github')
const core = await import('@actions/core')

const {generateReleaseNotes} = await import('../src/notes.js')
const {ContextSource} = await import('../src/context.js')
import type {Inputs} from '../src/context.js'

let gh: ReturnType<typeof github.getOctokit>

describe('generateReleaseNotes', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    gh = github.getOctokit('_')
  })

  it('should generate release notes for the given header and footer', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: 'header with version-number {{version-number}} and foo {{foo}}',
      footer: 'footer with version {{version}} and baz {{baz}}',
      variables: ['foo=bar', 'baz=qux'],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: true,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: 'This is the body',
      },
    }

    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes')
    mockNotes.mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(typeof notes.body).toEqual('string')
    expect(notes.body).toContain('header with version-number 1.1.0 and foo bar')
    expect(notes.body).toContain('This is the body')
    expect(notes.body).toContain('footer with version v1.1.0 and baz qux')
    expect(notes.header).toBe('header with version-number 1.1.0 and foo bar')
    expect(notes.footer).toBe('footer with version v1.1.0 and baz qux')
    expect(notes.nextVersion).toBe('v1.1.0')
  })

  it('should collapse the section if it has more than collapseAfter items', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: 'header with version-number {{version-number}}',
      footer: 'footer with version {{version}}',
      variables: [],
      collapseAfter: 3,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: true,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: `## What's Changed
### 🚀 Features
* feature 1
* feature 2
* feature 3
* feature 4
* feature 5

### 🐛 Bug Fixes
* revert(bug): fix 1
* revert(bug): bug fix 2
* revert(bug): bug fix 3

### 💣 Breaking Changes
* breaking change 1
* breaking change 2
* breaking change 3
* breaking change 4

### 📝 Documentation
* doc 1
* doc 2
* doc 3

### 🔨 Maintenance
* chore 1
* chore 2
* chore 3
* chore 4
* chore 5
* chore 6

## New Contributors
* foo bar

**Full Changelog**: https://github.com/somewhere/compare/v5.0.4...v5.0.5`,
      },
    }

    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes')
    mockNotes.mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(typeof notes.body).toEqual('string')
    expect(notes.body).toContain('header with version-number 1.1.0')
    expect(notes.body).toContain('footer with version v1.1.0')
    expect(notes.body).toContain('<details><summary>5 changes</summary>')
    expect(notes.body).toContain('<details><summary>4 changes</summary>')
    expect(notes.body).toContain('<details><summary>6 changes</summary>')

    // assert that the result doesn't contain a collapsed section for 3 items
    expect(notes.body).not.toContain('<details><summary>3 changes</summary>')
    expect(notes.body).not.toContain('revert')
  })

  it('should work without new contributors', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: 'header with version-number {{version-number}}',
      footer: 'footer with version {{version}}',
      variables: [],
      collapseAfter: 5,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: true,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: `## What's Changed
### 🚀 Features
* feature 1
* feature 2
* feature 3
* feature 4
* feature 5


**Full Changelog**: https://github.com/somewhere/compare/v5.0.4...v5.0.5`,
      },
    }

    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes')
    mockNotes.mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(typeof notes.body).toEqual('string')
    expect(notes.body).toContain('header with version-number 1.1.0')
    expect(notes.body).toContain('footer with version v1.1.0')
    expect(notes.body).toContain('**Full Changelog**')
  })

  it('should work with all the features enabled', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: 'header with version-number {{version-number}}',
      footer: 'footer with version {{version}}',
      variables: [],
      collapseAfter: 4,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: true,
      removeConventionalPrefixes: true,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: markdown,
      },
    }

    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes')
    mockNotes.mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(typeof notes.body).toEqual('string')
    expect(notes.body).toContain('header with version-number 1.1.0')
    expect(notes.body).toContain('footer with version v1.1.0')
    expect(notes.body).toContain('<details><summary>5 changes</summary>')
    expect(notes.body).toContain('<details><summary>6 changes</summary>')

    expect(notes.body).toContain(
      '* Update dependency eslint-plugin-jest to ^28.8.3 by @renovate in https://github.com/lucacome/draft-release/pull/320, https://github.com/lucacome/draft-release/pull/321',
    )

    expect(notes.body).toContain('## New Contributors')
    expect(notes.body).toContain('**Full Changelog**: https://github.com/lucacome/draft-release/compare/v1.1.1...v1.2.0')
  })

  it('should make a single GitHub request with the request values', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🐛 Bug Fixes\n* Fix a bug'}}
    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(mockNotes).toHaveBeenCalledTimes(1)
    expect(mockNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'next',
        previous_tag_name: 'v1.0.0',
        target_commitish: 'main',
        configuration_file_path: '.github/release.yml',
      }),
    )
  })

  it('should compute the next version and render templates from structured sections on branch runs', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: 'header {{version}}',
      footer: 'footer {{version}}',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {body: "## What's Changed\n### 🚀 Features\n* Added a feature\n### 🐛 Bug Fixes\n* Fixed a bug"},
    }
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.1.0')
    expect(notes.header).toBe('header v1.1.0')
    expect(notes.footer).toBe('footer v1.1.0')
    expect(notes.body).toContain('header v1.1.0')
    expect(notes.body).toContain('footer v1.1.0')
  })

  it('should ignore a populated breaking-changes header template when choosing the version bump', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '### 💣 Breaking Changes\n* Header breaking change',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🚀 Features\n* Added a feature'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.1.0')
    expect(notes.body).toContain('Header breaking change')
  })

  it('should ignore a populated breaking-changes footer template when choosing the version bump', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '### 💣 Breaking Changes\n* Footer breaking change',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🚀 Features\n* Added a feature'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.1.0')
    expect(notes.body).toContain('Footer breaking change')
  })

  it('should default to a patch bump when no major or minor category entries are present', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🐛 Bug Fixes\n* Fixed a bug'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.0.1')
  })

  it('should ignore empty major and minor labels when choosing the bump', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: '',
      minorLabel: '',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🚀 Features\n* Added a feature'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.0.1')
  })

  it('should give the major bump precedence over the minor bump', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {body: '### 🚀 Features\n* Added a feature\n### 💣 Breaking Changes\n* Changed something'},
    }
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v2.0.0')
  })

  it('should map minor labels to their configured category', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'bug',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🐛 Bug Fixes\n* Fixed a bug'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.1.0')
  })

  it('should determine the bump from the selected category heading rather than shared labels', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'draft-release-'))
    const configPath = join(dir, 'release.yml')
    try {
      await writeFile(
        configPath,
        [
          'changelog:',
          '  exclude:',
          '    labels:',
          '      - skip-changelog',
          '  categories:',
          '    - title: Breaking',
          '      labels:',
          '        - shared',
          '        - breaking',
          '    - title: Docs',
          '      labels:',
          '        - shared',
          '',
        ].join('\n'),
      )
      const inputs: Inputs = {
        githubToken: '_',
        majorLabel: 'breaking',
        minorLabel: 'enhancement',
        header: '',
        footer: '',
        variables: [],
        collapseAfter: 0,
        publish: false,
        configPath,
        dryRun: false,
        groupDependencies: false,
        removeConventionalPrefixes: false,
        context: ContextSource.workflow,
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mockResponse: any = {data: {body: "## What's Changed\n### Docs\n* Documentation change"}}
      jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

      const notes = await generateReleaseNotes(gh, inputs, {
        tagName: 'next',
        latestRelease: 'v1.0.0',
        targetCommitish: 'main',
        isTag: false,
      })

      expect(notes.nextVersion).toBe('v1.0.1')
    } finally {
      await rm(dir, {recursive: true, force: true})
    }
  })

  it('should not count an empty category heading as entries for the bump', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {body: "## What's Changed\n### 💣 Breaking Changes\n### 🐛 Bug Fixes\n* Fixed a bug"},
    }
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.0.1')
  })

  it('should use the tag as the next version on tag runs without validating latestRelease', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: 'header {{version}}',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🐛 Bug Fixes\n* Fixed a bug'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.2.3',
      latestRelease: 'not-semver',
      targetCommitish: 'abc123',
      isTag: true,
    })

    expect(notes.nextVersion).toBe('v1.2.3')
    expect(notes.header).toBe('header v1.2.3')
  })

  it('should rewrite the placeholder tag in the Full Changelog compare URL on branch runs', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: 'next header',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: '### 🐛 Bug Fixes\n* Fixed a bug\n\n**Full Changelog**: https://github.com/lucacome/draft-release/compare/v1.0.0...next',
      },
    }
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.0.1')
    expect(notes.body).toContain('**Full Changelog**: https://github.com/lucacome/draft-release/compare/v1.0.0...v1.0.1')
    expect(notes.body).not.toContain('compare/v1.0.0...next')
    expect(notes.body).toContain('next header')
  })

  it('should rewrite the placeholder tag in the Full Changelog commits URL on branch runs', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      data: {
        body: '### 🐛 Bug Fixes\n* Fixed a bug\n\n**Full Changelog**: https://github.com/lucacome/draft-release/commits/next',
      },
    }
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v0.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v0.0.1')
    expect(notes.body).toContain('**Full Changelog**: https://github.com/lucacome/draft-release/commits/v0.0.1')
    expect(notes.body).not.toContain('/commits/next')
  })

  it('should compute a minor bump when the major label is empty', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: '',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🚀 Features\n* Added a feature'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })

    expect(notes.nextVersion).toBe('v1.1.0')
  })

  it('should throw when latestRelease cannot be bumped on a branch run', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'change',
      minorLabel: 'enhancement',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: '### 🐛 Bug Fixes\n* Fixed a bug'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    await expect(
      generateReleaseNotes(gh, inputs, {
        tagName: 'next',
        latestRelease: 'not-a-version',
        targetCommitish: 'main',
        isTag: false,
      }),
    ).rejects.toThrow("Could not compute next version from latest release 'not-a-version'. Ensure it is a valid semver tag.")
  })

  it('should propagate API errors instead of returning empty notes', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }

    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockRejectedValue(new Error('API failure'))

    await expect(
      generateReleaseNotes(gh, inputs, {
        tagName: 'v1.1.0',
        latestRelease: 'v1.0.0',
        targetCommitish: 'main',
        isTag: true,
      }),
    ).rejects.toThrow('API failure')
    expect(core.error).not.toHaveBeenCalled()
    expect(core.setOutput).not.toHaveBeenCalled()
  })

  it('should pass empty previous_tag_name when latestRelease is v0.0.0', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: '',
      footer: '',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: 'first release notes'}}
    const mockNotes = jest.spyOn(gh.rest.repos, 'generateReleaseNotes')
    mockNotes.mockResolvedValue(mockResponse)

    await generateReleaseNotes(gh, inputs, {
      tagName: 'v0.0.1',
      latestRelease: 'v0.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(mockNotes).toHaveBeenCalledWith(
      expect.objectContaining({
        previous_tag_name: '',
      }),
    )
  })

  it('should return rendered header, footer, and sections without setting outputs', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      header: 'My Header',
      footer: 'My Footer',
      variables: [],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: "## What's Changed\n### 🐛 Bug Fixes\n* Fix something"}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(notes.header).toBe('My Header')
    expect(notes.footer).toBe('My Footer')
    expect(notes.sections.bug).toEqual(['* Fix something'])
    expect(notes.body).toContain('My Header')
    expect(notes.body).toContain('My Footer')
    expect(core.setOutput).not.toHaveBeenCalled()
  })

  it('should correctly parse variables with = in the value', async () => {
    const inputs: Inputs = {
      githubToken: '_',
      majorLabel: 'major',
      minorLabel: 'minor',
      // Use triple-brace {{{}}} syntax to avoid Handlebars HTML-escaping special chars in URLs
      header: '{{{url}}}',
      footer: '',
      variables: ['url=https://example.com?foo=bar&baz=qux'],
      collapseAfter: 0,
      publish: false,
      configPath: '.github/release.yml',
      dryRun: false,
      groupDependencies: false,
      removeConventionalPrefixes: false,
      context: ContextSource.workflow,
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {data: {body: 'body'}}
    jest.spyOn(gh.rest.repos, 'generateReleaseNotes').mockResolvedValue(mockResponse)

    const notes = await generateReleaseNotes(gh, inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })

    expect(notes.body).toContain('https://example.com?foo=bar&baz=qux')
  })
})
