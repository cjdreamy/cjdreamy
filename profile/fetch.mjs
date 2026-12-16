import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.GITHUB_TOKEN;
const config = JSON.parse(await readFile(resolve(root, 'profile/config.json'), 'utf8'));

if (!token) {
  console.log('GITHUB_TOKEN is not set; skipping GitHub data fetch.');
  process.exit(0);
}

const query = `
  query ProfileData($login: String!) {
    user(login: $login) {
      login name avatarUrl location followers { totalCount }
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { contributionCount contributionLevel date weekday } }
        }
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalRepositoryContributions
        restrictedContributionsCount
        startedAt
        endedAt
      }
      repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, orderBy: {field: UPDATED_AT, direction: DESC}) {
        totalCount
        nodes {
          name url description stargazerCount primaryLanguage { name color }
          languages(first: 20, orderBy: {field: SIZE, direction: DESC}) {
            edges { size node { name color } }
          }
          defaultBranchRef {
            target { ... on Commit { history(first: 3) { nodes { messageHeadline committedDate } } } }
          }
        }
      }
    }
  }
`;

const response = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'user-agent': 'cjdreamy-profile-cards'
  },
  body: JSON.stringify({ query, variables: { login: config.username } })
});

if (!response.ok) {
  throw new Error(`GitHub GraphQL request failed (${response.status}): ${await response.text()}`);
}

const payload = await response.json();
if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join('\n'));
const user = payload.data?.user;
if (!user) throw new Error('GitHub user cjdreamy was not returned by the API.');

const repositories = user.repositories.nodes.map((repo) => ({
  name: repo.name,
  url: repo.url,
  description: repo.description,
  stars: repo.stargazerCount,
  language: repo.primaryLanguage,
  languages: repo.languages.edges.map(({ size, node }) => ({ name: node.name, color: node.color, size })),
  commits: repo.defaultBranchRef?.target?.history?.nodes ?? []
}));
const data = {
  fetchedAt: new Date().toISOString(),
  profile: {
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
    location: user.location,
    followers: user.followers.totalCount,
    publicRepos: user.repositories.totalCount
  },
  contributions: user.contributionsCollection,
  stats: {
    commits: user.contributionsCollection.totalCommitContributions,
    pullRequests: user.contributionsCollection.totalPullRequestContributions,
    issues: user.contributionsCollection.totalIssueContributions,
    stars: repositories.reduce((sum, repo) => sum + repo.stars, 0),
    repos: user.repositories.totalCount,
    followers: user.followers.totalCount
  },
  activity: {
    contributionPeriod: {
      from: user.contributionsCollection.startedAt,
      to: user.contributionsCollection.endedAt
    },
    restrictedContributions: user.contributionsCollection.restrictedContributionsCount
  },
  repositories,
  languages: repositories.reduce((totals, repo) => {
    for (const language of repo.languages) totals[language.name] = (totals[language.name] ?? 0) + language.size;
    return totals;
  }, {})
};

const output = resolve(root, 'profile/data/github.json');
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Saved public GitHub data to ${output}`);
