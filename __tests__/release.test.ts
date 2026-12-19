import {jest, describe, expect, it, beforeEach} from '@jest/globals'
import * as githubfix from '../__fixtures__/github.js'
import * as corefix from '../__fixtures__/core.js'

jest.unstable_mockModule('@actions/github', () => githubfix)
jest.unstable_mockModule('@actions/core', () => corefix)
jest.unstable_mockModule('../src/context.js', () => ({
  ContextSource: {workflow: 'workflow', git: 'git'},
  getContext: jest.fn(),
  getInputs: jest.fn(),
}))

const github = await import('@actions/github')
const {ContextSource, getContext} = await import('../src/context.js')

const {getRelease, createOrUpdateRelease, selectReleaseToUpdate, resolveReleaseTarget} = await import('../src/release.js')
import type {Inputs} from '../src/context.js'
import type {ReleaseData} from '../src/release.js'
import type {ReleaseNotes} from '../src/notes.js'

let gh: ReturnType<typeof github.getOctokit>

const makeReleaseNotes = (): ReleaseNotes => ({
  body: 'header',
  sections: {},
  nextVersion: 'v1.0.1',
})

const workflowInputs: Inputs = {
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
  groupDependencies: true,
  removeConventionalPrefixes: false,
  context: ContextSource.workflow,
}

describe('getRelease', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    gh = github.getOctokit('_')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.mocked(getContext).mockResolvedValue(githubfix.context as any)
  })

  it('should return the latest release when multiple releases exist', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.2',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.releases).toHaveLength(3)
    expect(releaseData.latestRelease).toBe('v1.0.2')
  })

  it('should return the latest for the current branch', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.2',
          target_commitish: 'dev',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.releases).toHaveLength(3)
    expect(releaseData.latestRelease).toBe('v1.0.1')
  })

  it('should return the latest non-draft release', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.2',
          target_commitish: 'dev',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.releases).toHaveLength(3)
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should return v0.0.0 when no releases exist', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.releases).toHaveLength(0)
    expect(releaseData.latestRelease).toBe('v0.0.0')
  })

  it('should use local git state when context is git', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/heads/feature-branch',
      sha: 'abc1234',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v2.0.0',
          target_commitish: 'feature-branch',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const gitInputs: Inputs = {...workflowInputs, context: ContextSource.git}
    const releaseData = await getRelease(gh, gitInputs)

    expect(getContext).toHaveBeenCalledWith(ContextSource.git)
    expect(releaseData.branch).toBe('feature-branch')
    expect(releaseData.isTag).toBe(false)
    expect(releaseData.latestRelease).toBe('v2.0.0')
  })

  it('should set nextRelease to tag name and branch to "tag" for tag-triggered events', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.2.3',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.branch).toBe('tag')
    expect(releaseData.isTag).toBe(true)
    expect(releaseData.nextRelease).toBe('v1.2.3')
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should exclude the current tag when finding the previous release on a tag rerun', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.0.1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.nextRelease).toBe('v1.0.1')
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should select the release before an older tag when rerunning it after a newer release', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.0.1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v2.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.nextRelease).toBe('v1.0.1')
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should select a lower semver release even when its created_at is later than the current tag', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.2.0',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.2.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
        {
          tag_name: 'v1.3.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-04T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.nextRelease).toBe('v1.2.0')
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should select the latest older release when releasing an older tag for the first time', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.0.5',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v2.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.nextRelease).toBe('v1.0.5')
    expect(releaseData.latestRelease).toBe('v1.0.0')
  })

  it('should return v0.0.0 when only newer releases exist for a new older tag', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.0.5',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v2.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.nextRelease).toBe('v1.0.5')
    expect(releaseData.latestRelease).toBe('v0.0.0')
  })

  it('should return v0.0.0 when the only published release is the current tag', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/tags/v1.0.1',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.latestRelease).toBe('v0.0.0')
  })

  it('should not treat a branch named "tag" as a tag-triggered run', async () => {
    jest.mocked(getContext).mockResolvedValue({
      ...githubfix.context,
      ref: 'refs/heads/tag',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.1',
          target_commitish: 'tag',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.branch).toBe('tag')
    expect(releaseData.isTag).toBe(false)
    expect(releaseData.latestRelease).toBe('v1.0.1')
  })

  it('should return v0.0.0 when all releases are drafts', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mockResponse: any = {
      headers: {},
      status: 200,
      data: [
        {
          tag_name: 'v1.0.2',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-01T00:00:00Z',
        },
      ],
    }

    jest.spyOn(gh.rest.repos, 'listReleases').mockResolvedValue(mockResponse)

    const releaseData = await getRelease(gh, workflowInputs)

    expect(releaseData.latestRelease).toBe('v0.0.0')
  })

  it('should propagate API errors from paginate', async () => {
    jest.spyOn(gh.rest.repos, 'listReleases').mockRejectedValue(new Error('API error'))

    await expect(getRelease(gh, workflowInputs)).rejects.toThrow('API error')
  })
})

describe('createOrUpdateRelease', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockResponse: any
  const inputs: Inputs = {
    githubToken: '_',
    majorLabel: 'major',
    minorLabel: 'minor',
    header: 'header',
    footer: 'footer',
    variables: [],
    collapseAfter: 0,
    publish: false,
    configPath: '.github/release.yml',
    dryRun: false,
    groupDependencies: true,
    removeConventionalPrefixes: false,
    context: ContextSource.workflow,
  }
  beforeEach(() => {
    jest.clearAllMocks()
    gh = github.getOctokit('_')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    jest.mocked(getContext).mockResolvedValue(githubfix.context as any)
    mockResponse = {
      headers: {},
      status: 200,
      data: {
        id: 2,
        tag_name: 'v1.0.1',
        target_commitish: 'main',
        html_url: 'https://github.com/lucacome/draft-release/releases/tag/v1.0.1',
        draft: true,
        body: 'header',
      },
    }
  })

  it('should create a new release draft', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [],
      branch: 'main',
      isTag: false,
      nextRelease: 'v1.0.1',
    }

    const mockReleases = jest.spyOn(gh.rest.repos, 'createRelease')
    mockReleases.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockReleases).toHaveBeenCalledTimes(1)
    expect(mockReleases).toHaveBeenCalledWith(expect.objectContaining({body: 'header'}))
  })

  it('should update an existing release draft', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 1,
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-01T00:00:00Z',
        },
        {
          id: 2,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'main',
      isTag: false,
      nextRelease: 'v1.0.1',
    }

    const mockReleases = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockReleases.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockReleases).toHaveBeenCalledTimes(1)
  })

  it('should skip API calls and return empty release id and url when dryRun is true', async () => {
    const dryRunInputs: Inputs = {...inputs, dryRun: true}

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')

    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [],
      branch: 'main',
      isTag: false,
      nextRelease: 'v1.0.1',
    }

    const result = await createOrUpdateRelease(
      gh,
      dryRunInputs,
      releaseData,
      makeReleaseNotes(),
      resolveReleaseTarget(releaseData, 'abc123'),
    )

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockUpdate).not.toHaveBeenCalled()
    expect(result).toEqual({releaseId: '', releaseUrl: ''})
  })

  it('should create a new draft when branch is tag but no matching draft exists', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v1.0.1',
        target_commitish: 'abc123',
        draft: true,
      }),
    )
  })

  it('should use branch-mode matching when branch name is "tag" but isTag is false', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 6,
          tag_name: 'v1.0.1',
          target_commitish: 'tag',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: false,
      nextRelease: 'v1.1.0',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        release_id: 6,
        tag_name: 'v1.1.0',
        target_commitish: 'tag',
        draft: true,
      }),
    )
  })

  it('should update existing draft when branch is tag and matching draft exists', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 5,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v1.0.1',
        // uses the draft's target_commitish (the branch it was prepared on), not the tag name
        target_commitish: 'main',
        release_id: 5,
        draft: true,
      }),
    )
  })

  it('should prefer same-tag draft over same-tag published release', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.1',
      releases: [
        {
          id: 4,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-03T00:00:00Z',
        },
        {
          id: 5,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        release_id: 5,
        target_commitish: 'main',
        draft: true,
      }),
    )
  })

  it('should update an existing same-tag published release and keep it published when publish is false', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 5,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: false,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        release_id: 5,
        tag_name: 'v1.0.1',
        target_commitish: 'main',
        draft: false,
      }),
    )
  })

  it('should create a non-draft release when branch is tag and publish is true', async () => {
    const publishInputs: Inputs = {...inputs, publish: true}

    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, publishInputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v1.0.1',
        target_commitish: 'abc123',
        draft: false,
      }),
    )
  })

  it('should publish existing draft when branch is tag and publish is true', async () => {
    const publishInputs: Inputs = {...inputs, publish: true}

    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 5,
          tag_name: 'v1.0.1',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v1.0.1',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, publishInputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v1.0.1',
        target_commitish: 'main',
        release_id: 5,
        draft: false,
      }),
    )
  })

  it('should create a new release when no same-tag release exists even if older drafts exist', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 6,
          tag_name: 'v1.0.0',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v2.0.0',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v2.0.0',
        // falls back to context.sha when no matching release exists (__fixtures__/github.ts context.sha = 'abc123')
        target_commitish: 'abc123',
        draft: true,
      }),
    )
  })

  it('should create a new release when no same-tag release exists and old draft is on another branch', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [
        {
          id: 7,
          tag_name: 'v1.0.0',
          target_commitish: 'release/1.x',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'tag',
      isTag: true,
      nextRelease: 'v2.0.0',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v2.0.0',
        // falls back to context.sha when no matching release exists (__fixtures__/github.ts context.sha = 'abc123')
        target_commitish: 'abc123',
        draft: true,
      }),
    )
  })

  it('should update stale same-branch draft when tag does not match nextRelease', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v2.0.4',
      releases: [
        {
          id: 10,
          tag_name: 'v2.0.5',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-01T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'main',
      isTag: false,
      nextRelease: 'v2.1.0',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v2.1.0',
        target_commitish: 'main',
        release_id: 10,
        draft: true,
      }),
    )
  })

  it('should create a new draft when the only existing draft targets a different branch', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v2.0.4',
      releases: [
        {
          id: 10,
          tag_name: 'v2.0.5',
          target_commitish: 'release/2.x',
          draft: true,
          created_at: '2024-03-01T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'main',
      isTag: false,
      nextRelease: 'v2.1.0',
    }

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v2.1.0',
        target_commitish: 'main',
        draft: true,
      }),
    )
  })

  it('should not reuse a draft with the same tag that targets a different branch', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v2.0.4',
      releases: [
        {
          id: 99,
          tag_name: 'v2.1.0',
          target_commitish: 'release/2.x',
          draft: true,
          created_at: '2024-03-01T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'main',
      isTag: false,
      nextRelease: 'v2.1.0',
    }

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')
    mockCreate.mockResolvedValue(mockResponse)

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockUpdate).not.toHaveBeenCalled()
    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        tag_name: 'v2.1.0',
        target_commitish: 'main',
        draft: true,
      }),
    )
  })

  it('should pick the most recent draft when multiple drafts exist on the same branch', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v2.0.4',
      releases: [
        {
          id: 20,
          tag_name: 'v2.0.5',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-02T00:00:00Z',
        },
        {
          id: 10,
          tag_name: 'v2.0.4',
          target_commitish: 'main',
          draft: true,
          created_at: '2024-03-01T00:00:00Z',
        },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ] as any[],
      branch: 'main',
      isTag: false,
      nextRelease: 'v2.1.0',
    }

    const mockUpdate = jest.spyOn(gh.rest.repos, 'updateRelease')
    mockUpdate.mockResolvedValue(mockResponse)

    const mockCreate = jest.spyOn(gh.rest.repos, 'createRelease')

    await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledTimes(1)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        release_id: 20,
        tag_name: 'v2.1.0',
        target_commitish: 'main',
        draft: true,
      }),
    )
  })

  it('should return release-id and release-url from the API response', async () => {
    const releaseData: ReleaseData = {
      latestRelease: 'v1.0.0',
      releases: [],
      branch: 'main',
      isTag: false,
      nextRelease: 'v1.0.1',
    }

    jest.spyOn(gh.rest.repos, 'createRelease').mockResolvedValue(mockResponse)

    const result = await createOrUpdateRelease(gh, inputs, releaseData, makeReleaseNotes(), resolveReleaseTarget(releaseData, 'abc123'))

    expect(result).toEqual({
      releaseId: '2',
      releaseUrl: 'https://github.com/lucacome/draft-release/releases/tag/v1.0.1',
    })
  })
})

describe('selectReleaseToUpdate', () => {
  it('prefers a same-tag draft over a same-tag published release on tag runs', () => {
    const releases = [
      {id: 4, tag_name: 'v1.0.1', target_commitish: 'main', draft: false},
      {id: 5, tag_name: 'v1.0.1', target_commitish: 'main', draft: true},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any[]

    const selected = selectReleaseToUpdate({releases, nextRelease: 'v1.0.1', isTag: true, branch: 'tag'})

    expect(selected?.id).toBe(5)
  })

  it('matches the next release on the branch before falling back to another draft on the branch', () => {
    const releases = [
      {id: 20, tag_name: 'v2.0.5', target_commitish: 'main', draft: true, created_at: '2024-03-02T00:00:00Z'},
      {id: 21, tag_name: 'v2.1.0', target_commitish: 'main', draft: true, created_at: '2024-03-01T00:00:00Z'},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any[]

    const selected = selectReleaseToUpdate({releases, nextRelease: 'v2.1.0', isTag: false, branch: 'main'})

    expect(selected?.id).toBe(21)
  })

  it('returns undefined when no draft targets the branch', () => {
    const releases = [
      {id: 10, tag_name: 'v2.0.5', target_commitish: 'release/2.x', draft: true},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any[]

    const selected = selectReleaseToUpdate({releases, nextRelease: 'v2.1.0', isTag: false, branch: 'main'})

    expect(selected).toBeUndefined()
  })
})

describe('resolveReleaseTarget', () => {
  it('resolves the target commitish from the matched release for tag runs and falls back to the context sha', () => {
    const releases = [
      {id: 5, tag_name: 'v1.2.3', target_commitish: 'main', draft: true},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any[]

    expect(resolveReleaseTarget({releases, nextRelease: 'v1.2.3', isTag: true, branch: 'tag'}, 'abc123')).toEqual({
      releaseToUpdate: releases[0],
      targetCommitish: 'main',
    })
    expect(resolveReleaseTarget({releases: [], nextRelease: 'v1.2.3', isTag: true, branch: 'tag'}, 'abc123')).toEqual({
      releaseToUpdate: undefined,
      targetCommitish: 'abc123',
    })
  })

  it('uses the branch as the target commitish for branch runs', () => {
    const releases = [
      {id: 20, tag_name: 'v2.0.5', target_commitish: 'main', draft: true},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any[]

    expect(resolveReleaseTarget({releases, nextRelease: 'v2.1.0', isTag: false, branch: 'main'}, 'abc123')).toEqual({
      releaseToUpdate: releases[0],
      targetCommitish: 'main',
    })
  })
})
