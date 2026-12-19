import {jest, describe, expect, it, beforeEach} from '@jest/globals'
import * as githubfix from '../__fixtures__/github.js'
import * as corefix from '../__fixtures__/core.js'

const contextModule = {
  ContextSource: {workflow: 'workflow', git: 'git'},
  getInputs: jest.fn(),
  getContext: jest.fn(),
}

const releaseModule = {
  getRelease: jest.fn(),
  createOrUpdateRelease: jest.fn(),
  resolveReleaseTarget: jest.fn(),
}

const notesModule = {
  generateReleaseNotes: jest.fn(),
}

jest.unstable_mockModule('@actions/github', () => githubfix)
jest.unstable_mockModule('@actions/core', () => corefix)
jest.unstable_mockModule('../src/context.js', () => contextModule)
jest.unstable_mockModule('../src/release.js', () => releaseModule)
jest.unstable_mockModule('../src/notes.js', () => notesModule)

const core = await import('@actions/core')
const {ContextSource, getInputs, getContext} = await import('../src/context.js')
const {getRelease, createOrUpdateRelease, resolveReleaseTarget} = await import('../src/release.js')
const {generateReleaseNotes} = await import('../src/notes.js')
const {run} = await import('../src/main.js')
import type {Inputs} from '../src/context.js'
import type {ReleaseData} from '../src/release.js'
import type {ReleaseNotes} from '../src/notes.js'

const makeInputs = (): Inputs => ({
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
  groupDependencies: true,
  removeConventionalPrefixes: false,
  context: ContextSource.workflow,
})

const makeNotes = (overrides: Partial<ReleaseNotes> = {}): ReleaseNotes => ({
  body: 'rendered body',
  sections: {enhancement: ['* Added a feature']},
  header: ' My Header ',
  footer: ' My Footer ',
  nextVersion: 'v1.1.0',
  ...overrides,
})

function makeReleaseData(overrides: Partial<ReleaseData> = {}): ReleaseData {
  return {
    latestRelease: 'v1.0.0',
    releases: [],
    branch: 'main',
    isTag: false,
    nextRelease: '',
    ...overrides,
  }
}

const placeholderTagPattern = /^next-placeholder-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('run', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(getInputs).mockReturnValue(makeInputs())
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.mocked(getContext).mockResolvedValue(githubfix.context as any)
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: []})
    jest.mocked(githubfix.getRef).mockResolvedValue({data: {object: {sha: 'abc123'}}})
    jest.mocked(getRelease).mockResolvedValue(makeReleaseData())
    jest.mocked(generateReleaseNotes).mockResolvedValue(makeNotes())
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: undefined, targetCommitish: 'main'})
    jest
      .mocked(createOrUpdateRelease)
      .mockResolvedValue({releaseId: '2', releaseUrl: 'https://github.com/lucacome/draft-release/releases/tag/v1.1.0'})
  })

  it('should generate notes once for a branch run, compute the version, publish, and set outputs', async () => {
    const inputs = makeInputs()
    const notes = makeNotes()

    await run()

    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(generateReleaseNotes).toHaveBeenCalledWith(expect.anything(), inputs, {
      tagName: expect.stringMatching(placeholderTagPattern),
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })
    expect(resolveReleaseTarget).toHaveBeenCalledTimes(1)
    expect(resolveReleaseTarget).toHaveBeenCalledWith(
      expect.objectContaining({nextRelease: 'v1.1.0', branch: 'main', isTag: false}),
      'abc123',
    )
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, expect.objectContaining({nextRelease: 'v1.1.0'}), notes, {
      releaseToUpdate: undefined,
      targetCommitish: 'main',
    })
    expect(githubfix.listMatchingRefs).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      ref: 'tags/v1.1.0',
    })
    expect(core.setOutput).toHaveBeenCalledWith('previous-version', 'v1.0.0')
    expect(core.setOutput).toHaveBeenCalledWith('version', 'v1.1.0')
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'rendered body')
    expect(core.setOutput).toHaveBeenCalledWith('release-sections', JSON.stringify(notes.sections))
    expect(core.setOutput).toHaveBeenCalledWith('release-header', 'My Header')
    expect(core.setOutput).toHaveBeenCalledWith('release-footer', 'My Footer')
    expect(core.setOutput).toHaveBeenCalledWith('release-id', '2')
    expect(core.setOutput).toHaveBeenCalledWith('release-url', 'https://github.com/lucacome/draft-release/releases/tag/v1.1.0')
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it('should regenerate notes against the computed tag and reuse its draft when that tag exists', async () => {
    const inputs = makeInputs()
    const draft = {
      id: 5,
      tag_name: 'v1.1.0',
      target_commitish: 'main',
      draft: true,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [draft]})
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'body for v1.1.0 tag', header: undefined, footer: undefined})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: draft, targetCommitish: 'main'})
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(githubfix.listMatchingRefs).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      ref: 'tags/v1.1.0',
    })
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    const firstRequest = jest.mocked(generateReleaseNotes).mock.calls[0][2]
    expect(firstRequest).toEqual({
      tagName: expect.stringMatching(placeholderTagPattern),
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })
    expect(generateReleaseNotes).toHaveBeenNthCalledWith(2, expect.anything(), inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(resolveReleaseTarget).toHaveBeenCalledWith(releaseData, 'abc123')
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'body for v1.1.0 tag')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, releaseData, tagNotes, {
      releaseToUpdate: draft,
      targetCommitish: 'main',
    })
  })

  it('should create a new draft when the computed tag exists without a draft', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'body for v1.1.0 tag', header: undefined, footer: undefined})
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(generateReleaseNotes).toHaveBeenNthCalledWith(2, expect.anything(), inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(resolveReleaseTarget).toHaveBeenCalledWith(
      expect.objectContaining({releases: [], nextRelease: 'v1.1.0', isTag: false}),
      'abc123',
    )
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      inputs,
      expect.objectContaining({nextRelease: 'v1.1.0'}),
      tagNotes,
      {releaseToUpdate: undefined, targetCommitish: 'main'},
    )
  })

  it('should fail before publishing when the computed tag exists with a published release and no draft', async () => {
    const published = {
      id: 8,
      tag_name: 'v1.1.0',
      target_commitish: 'release/1.x',
      draft: false,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published]})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(
      "Release for tag 'v1.1.0' already exists and is published; refusing to create a duplicate draft.",
    )
    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(createOrUpdateRelease).not.toHaveBeenCalled()
  })

  it('should fail before publishing when the existing tag is published and the target draft has another tag', async () => {
    const fallbackDraft = {
      id: 6,
      tag_name: 'v1.2.0',
      target_commitish: 'main',
      draft: true,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const published = {
      id: 8,
      tag_name: 'v1.1.0',
      target_commitish: 'release/1.x',
      draft: false,
      created_at: '2024-03-01T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published, fallbackDraft]})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: fallbackDraft, targetCommitish: 'main'})
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(
      "Release for tag 'v1.1.0' already exists and is published; refusing to create a duplicate draft.",
    )
    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(createOrUpdateRelease).not.toHaveBeenCalled()
  })

  it('should not fail on an existing published release during a dry run', async () => {
    const inputs = {...makeInputs(), dryRun: true}
    const published = {
      id: 8,
      tag_name: 'v1.1.0',
      target_commitish: 'release/1.x',
      draft: false,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published]})
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'body for v1.1.0 tag', header: undefined, footer: undefined})
    jest.mocked(getInputs).mockReturnValue(inputs)
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(core.setFailed).not.toHaveBeenCalled()
    expect(core.setOutput).toHaveBeenCalledWith('version', 'v1.1.0')
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'body for v1.1.0 tag')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, releaseData, tagNotes, {
      releaseToUpdate: undefined,
      targetCommitish: 'main',
    })
  })

  it('should fail before publishing when a published release exists without a matching tag ref', async () => {
    const published = {
      id: 8,
      tag_name: 'v1.1.0',
      target_commitish: 'release/1.x',
      draft: false,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published]})
    jest.mocked(getRelease).mockResolvedValue(releaseData)

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(
      "Release for tag 'v1.1.0' already exists and is published; refusing to create a duplicate draft.",
    )
    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(createOrUpdateRelease).not.toHaveBeenCalled()
  })

  it('should ignore prefix-only tag matches when deciding whether to regenerate notes', async () => {
    const notes = makeNotes()
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0-rc.1'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValue(notes)

    await run()

    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'rendered body')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      makeInputs(),
      expect.objectContaining({nextRelease: 'v1.1.0'}),
      notes,
      {
        releaseToUpdate: undefined,
        targetCommitish: 'main',
      },
    )
  })

  it('should reuse a same-tag draft even when a published release exists for that tag', async () => {
    const draft = {
      id: 5,
      tag_name: 'v1.1.0',
      target_commitish: 'main',
      draft: true,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const published = {
      id: 8,
      tag_name: 'v1.1.0',
      target_commitish: 'release/1.x',
      draft: false,
      created_at: '2024-03-01T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published, draft]})
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'body for v1.1.0 tag', header: undefined, footer: undefined})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: draft, targetCommitish: 'main'})
    jest.mocked(githubfix.listMatchingRefs).mockResolvedValue({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(core.setFailed).not.toHaveBeenCalled()
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), makeInputs(), releaseData, tagNotes, {
      releaseToUpdate: draft,
      targetCommitish: 'main',
    })
  })

  it('should refresh notes and recompute the bump when the branch advances before publishing', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const refreshedNotes = makeNotes({body: 'refreshed body', nextVersion: 'v2.0.0'})
    jest
      .mocked(githubfix.getRef)
      .mockResolvedValueOnce({data: {object: {sha: 'abc123'}}})
      .mockResolvedValueOnce({data: {object: {sha: 'def456'}}})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(refreshedNotes)

    await run()

    expect(githubfix.getRef).toHaveBeenCalledTimes(2)
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    expect(generateReleaseNotes).toHaveBeenNthCalledWith(2, expect.anything(), inputs, {
      tagName: expect.stringMatching(placeholderTagPattern),
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: false,
    })
    expect(resolveReleaseTarget).toHaveBeenCalledTimes(2)
    expect(resolveReleaseTarget).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({nextRelease: 'v2.0.0', branch: 'main', isTag: false}),
      'abc123',
    )
    expect(core.setOutput).toHaveBeenCalledWith('version', 'v2.0.0')
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'refreshed body')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      inputs,
      expect.objectContaining({nextRelease: 'v2.0.0'}),
      refreshedNotes,
      {releaseToUpdate: undefined, targetCommitish: 'main'},
    )
  })

  it('should refresh notes without resolving the target again when the branch advances but the version stays the same', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const refreshedNotes = makeNotes({body: 'refreshed same-version body'})
    jest
      .mocked(githubfix.getRef)
      .mockResolvedValueOnce({data: {object: {sha: 'abc123'}}})
      .mockResolvedValueOnce({data: {object: {sha: 'def456'}}})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(refreshedNotes)

    await run()

    expect(resolveReleaseTarget).toHaveBeenCalledTimes(1)
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'refreshed same-version body')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      inputs,
      expect.objectContaining({nextRelease: 'v1.1.0'}),
      refreshedNotes,
      {releaseToUpdate: undefined, targetCommitish: 'main'},
    )
  })

  it('should repeat tag checks when the refreshed branch version changes', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const refreshedNotes = makeNotes({body: 'refreshed body', nextVersion: 'v2.0.0'})
    const tagNotes = makeNotes({body: 'v2 tag body', nextVersion: 'v2.0.0', header: undefined, footer: undefined})
    jest
      .mocked(githubfix.getRef)
      .mockResolvedValueOnce({data: {object: {sha: 'abc123'}}})
      .mockResolvedValueOnce({data: {object: {sha: 'def456'}}})
    jest
      .mocked(githubfix.listMatchingRefs)
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: [{ref: 'refs/tags/v2.0.0'}]})
    jest
      .mocked(generateReleaseNotes)
      .mockResolvedValueOnce(firstNotes)
      .mockResolvedValueOnce(refreshedNotes)
      .mockResolvedValueOnce(tagNotes)

    await run()

    expect(generateReleaseNotes).toHaveBeenCalledTimes(3)
    expect(generateReleaseNotes).toHaveBeenNthCalledWith(3, expect.anything(), inputs, {
      tagName: 'v2.0.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'v2 tag body')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      inputs,
      expect.objectContaining({nextRelease: 'v2.0.0'}),
      tagNotes,
      {releaseToUpdate: undefined, targetCommitish: 'main'},
    )
  })

  it('should fail when the refreshed branch version collides with a published release', async () => {
    const published = {
      id: 8,
      tag_name: 'v2.0.0',
      target_commitish: 'main',
      draft: false,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({releases: [published]})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest
      .mocked(githubfix.getRef)
      .mockResolvedValueOnce({data: {object: {sha: 'abc123'}}})
      .mockResolvedValueOnce({data: {object: {sha: 'def456'}}})
    jest
      .mocked(generateReleaseNotes)
      .mockResolvedValueOnce(makeNotes())
      .mockResolvedValueOnce(makeNotes({body: 'refreshed body', nextVersion: 'v2.0.0'}))

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(
      "Release for tag 'v2.0.0' already exists and is published; refusing to create a duplicate draft.",
    )
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    expect(createOrUpdateRelease).not.toHaveBeenCalled()
  })

  it('should reconcile the release body if the computed tag appears during publication', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'tag reconciled body', header: undefined, footer: undefined})
    const updateRelease = jest.fn().mockResolvedValue({data: {id: 2, html_url: 'https://example.test/release'}})
    const getReleaseById = jest.fn().mockResolvedValue({
      data: {draft: true, tag_name: 'v1.1.0', body: 'rendered body'},
    })

    const client = {
      rest: {
        git: {getRef: githubfix.getRef, listMatchingRefs: githubfix.listMatchingRefs},
        repos: {updateRelease, getRelease: getReleaseById},
      },
    } as unknown as ReturnType<typeof githubfix.getOctokit>
    jest.mocked(githubfix.getOctokit).mockReturnValueOnce(client)
    jest
      .mocked(githubfix.listMatchingRefs)
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(generateReleaseNotes).toHaveBeenNthCalledWith(2, expect.anything(), inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(getReleaseById).toHaveBeenCalledWith({owner: 'monalisa', repo: 'helloworld', release_id: 2})
    expect(updateRelease).toHaveBeenCalledWith({
      owner: 'monalisa',
      repo: 'helloworld',
      release_id: 2,
      body: 'tag reconciled body',
    })
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'tag reconciled body')
    expect(core.setOutput).toHaveBeenCalledWith('release-sections', JSON.stringify(tagNotes.sections))
  })

  it('should not overwrite a release that was published or reused before reconciliation', async () => {
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'tag reconciled body', header: undefined, footer: undefined})
    const updateRelease = jest.fn()
    const getReleaseById = jest.fn().mockResolvedValue({
      data: {draft: false, tag_name: 'v1.1.0', body: 'rendered body'},
    })
    const client = {
      rest: {
        git: {getRef: githubfix.getRef, listMatchingRefs: githubfix.listMatchingRefs},
        repos: {updateRelease, getRelease: getReleaseById},
      },
    } as unknown as ReturnType<typeof githubfix.getOctokit>
    jest.mocked(githubfix.getOctokit).mockReturnValueOnce(client)
    jest
      .mocked(githubfix.listMatchingRefs)
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(getReleaseById).toHaveBeenCalledWith({owner: 'monalisa', repo: 'helloworld', release_id: 2})
    expect(updateRelease).not.toHaveBeenCalled()
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'rendered body')
    expect(core.setFailed).not.toHaveBeenCalled()
  })

  it('should set release outputs before reconciliation fails', async () => {
    const client = {
      rest: {
        git: {getRef: githubfix.getRef, listMatchingRefs: githubfix.listMatchingRefs},
      },
    } as unknown as ReturnType<typeof githubfix.getOctokit>
    jest.mocked(githubfix.getOctokit).mockReturnValueOnce(client)
    jest
      .mocked(githubfix.listMatchingRefs)
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: []})
      .mockRejectedValueOnce(new Error('reconcile failure'))

    await run()

    expect(core.setOutput).toHaveBeenCalledWith('release-id', '2')
    expect(core.setOutput).toHaveBeenCalledWith('release-url', 'https://github.com/lucacome/draft-release/releases/tag/v1.1.0')
    expect(core.setFailed).toHaveBeenCalledWith('reconcile failure')
  })

  it('should regenerate notes if the computed tag appears on revalidation', async () => {
    const inputs = makeInputs()
    const firstNotes = makeNotes()
    const tagNotes = makeNotes({body: 'body for v1.1.0 tag', header: undefined, footer: undefined})
    jest
      .mocked(githubfix.listMatchingRefs)
      .mockResolvedValueOnce({data: []})
      .mockResolvedValueOnce({data: [{ref: 'refs/tags/v1.1.0'}]})
    jest.mocked(generateReleaseNotes).mockResolvedValueOnce(firstNotes).mockResolvedValueOnce(tagNotes)

    await run()

    expect(githubfix.listMatchingRefs).toHaveBeenCalledTimes(2)
    expect(generateReleaseNotes).toHaveBeenCalledTimes(2)
    expect(generateReleaseNotes).toHaveBeenNthCalledWith(2, expect.anything(), inputs, {
      tagName: 'v1.1.0',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'body for v1.1.0 tag')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(
      expect.anything(),
      inputs,
      expect.objectContaining({nextRelease: 'v1.1.0'}),
      tagNotes,
      {releaseToUpdate: undefined, targetCommitish: 'main'},
    )
  })

  it('should use a fresh placeholder tag on branch runs even when a release is tagged next', async () => {
    const existingNext = {
      id: 9,
      tag_name: 'next',
      target_commitish: 'main',
      draft: false,
      created_at: '2024-03-01T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    jest.mocked(getRelease).mockResolvedValue(makeReleaseData({releases: [existingNext]}))

    await run()

    const request = jest.mocked(generateReleaseNotes).mock.calls[0][2]
    expect(request.tagName).toMatch(placeholderTagPattern)
    expect(request.tagName).not.toBe('next')
  })

  it('should generate notes once for a tag run using the matched release target commitish', async () => {
    const inputs = makeInputs()
    const draft = {
      id: 5,
      tag_name: 'v1.2.3',
      target_commitish: 'main',
      draft: true,
      created_at: '2024-03-02T00:00:00Z',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any
    const releaseData = makeReleaseData({
      releases: [draft],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.2.3',
    })
    const tagNotes = makeNotes({nextVersion: 'v1.2.3', header: undefined, footer: undefined})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: draft, targetCommitish: 'main'})
    jest.mocked(generateReleaseNotes).mockResolvedValue(tagNotes)

    await run()

    expect(resolveReleaseTarget).toHaveBeenCalledTimes(1)
    expect(resolveReleaseTarget).toHaveBeenCalledWith(releaseData, 'abc123')
    expect(generateReleaseNotes).toHaveBeenCalledTimes(1)
    expect(generateReleaseNotes).toHaveBeenCalledWith(expect.anything(), inputs, {
      tagName: 'v1.2.3',
      latestRelease: 'v1.0.0',
      targetCommitish: 'main',
      isTag: true,
    })
    expect(core.setOutput).toHaveBeenCalledWith('version', 'v1.2.3')
    const outputNames = jest.mocked(core.setOutput).mock.calls.map(([name]) => name)
    expect(outputNames).not.toContain('release-header')
    expect(outputNames).not.toContain('release-footer')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, releaseData, tagNotes, {
      releaseToUpdate: draft,
      targetCommitish: 'main',
    })
  })

  it('should use the resolved target commitish for tag runs without a matching release', async () => {
    const inputs = makeInputs()
    const releaseData = makeReleaseData({branch: 'tag', isTag: true, nextRelease: 'v1.2.3'})
    const notes = makeNotes({nextVersion: 'v1.2.3'})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: undefined, targetCommitish: 'abc123'})
    jest.mocked(generateReleaseNotes).mockResolvedValue(notes)

    await run()

    expect(resolveReleaseTarget).toHaveBeenCalledWith(releaseData, 'abc123')
    expect(generateReleaseNotes).toHaveBeenCalledWith(expect.anything(), inputs, {
      tagName: 'v1.2.3',
      latestRelease: 'v1.0.0',
      targetCommitish: 'abc123',
      isTag: true,
    })
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, releaseData, notes, {
      releaseToUpdate: undefined,
      targetCommitish: 'abc123',
    })
  })

  it('should treat a tag named next as a tag run', async () => {
    const inputs = makeInputs()
    const releaseData = makeReleaseData({branch: 'tag', isTag: true, nextRelease: 'next'})
    const tagNotes = makeNotes({nextVersion: 'next'})
    jest.mocked(getRelease).mockResolvedValue(releaseData)
    jest.mocked(resolveReleaseTarget).mockReturnValue({releaseToUpdate: undefined, targetCommitish: 'abc123'})
    jest.mocked(generateReleaseNotes).mockResolvedValue(tagNotes)

    await run()

    expect(resolveReleaseTarget).toHaveBeenCalledWith(releaseData, 'abc123')
    expect(generateReleaseNotes).toHaveBeenCalledWith(expect.anything(), inputs, {
      tagName: 'next',
      latestRelease: 'v1.0.0',
      targetCommitish: 'abc123',
      isTag: true,
    })
    expect(core.setOutput).toHaveBeenCalledWith('version', 'next')
    expect(createOrUpdateRelease).toHaveBeenCalledWith(expect.anything(), inputs, releaseData, tagNotes, {
      releaseToUpdate: undefined,
      targetCommitish: 'abc123',
    })
  })

  it('should set empty release-id and release-url outputs returned by publish', async () => {
    jest.mocked(createOrUpdateRelease).mockResolvedValue({releaseId: '', releaseUrl: ''})

    await run()

    expect(core.setOutput).toHaveBeenCalledWith('release-id', '')
    expect(core.setOutput).toHaveBeenCalledWith('release-url', '')
    expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'rendered body')
  })

  it('should report errors through core.setFailed and skip publishing', async () => {
    jest.mocked(generateReleaseNotes).mockRejectedValue(new Error('API failure'))

    await run()

    expect(core.setFailed).toHaveBeenCalledWith('API failure')
    expect(createOrUpdateRelease).not.toHaveBeenCalled()
  })

  it('should set generated notes outputs before the release API call fails', async () => {
    jest.mocked(createOrUpdateRelease).mockImplementation(async () => {
      expect(core.setOutput).toHaveBeenCalledWith('version', 'v1.1.0')
      expect(core.setOutput).toHaveBeenCalledWith('release-notes', 'rendered body')
      expect(core.setOutput).toHaveBeenCalledWith('release-sections', JSON.stringify({enhancement: ['* Added a feature']}))
      expect(core.setOutput).toHaveBeenCalledWith('release-header', 'My Header')
      expect(core.setOutput).toHaveBeenCalledWith('release-footer', 'My Footer')
      throw new Error('publish failure')
    })

    await run()

    expect(core.setFailed).toHaveBeenCalledWith('publish failure')
  })
})
