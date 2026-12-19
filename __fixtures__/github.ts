import type * as github from '@actions/github'
import {jest} from '@jest/globals'

export const context: Partial<typeof github.context> = {
  payload: {
    pull_request: {
      number: 123,
    },
  },
  repo: {
    owner: 'monalisa',
    repo: 'helloworld',
  },
  ref: 'refs/heads/main',
  sha: 'abc123',
}

const paginateImpl = async (method: (options: Record<string, unknown>) => Promise<{data: unknown[]}>, options: Record<string, unknown>) => {
  const response = await method(options)
  return response.data
}

export const listMatchingRefs = jest.fn().mockResolvedValue({data: []})
export const getRef = jest.fn().mockResolvedValue({data: {object: {sha: 'abc123'}}})

export const getOctokit = jest.fn<typeof github.getOctokit>().mockImplementation(
  () =>
    ({
      rest: {
        git: {
          getRef,
          listMatchingRefs,
        },
        repos: {
          listReleases: jest.fn(),
          createRelease: jest.fn(),
          updateRelease: jest.fn(),
          generateReleaseNotes: jest.fn(),
        },
      },
      paginate: jest.fn(paginateImpl),
    }) as unknown as ReturnType<typeof github.getOctokit>,
)
