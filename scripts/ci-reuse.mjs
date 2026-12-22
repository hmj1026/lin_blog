import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const required = [
  "Lint (Node 22)", "Type Check (Node 22)", "Unit Tests (Node 22)",
  "Integration Tests (PostgreSQL)", "Build (Node 22)",
];

/** 查詢 GitHub，逾時或格式錯誤交由呼叫端改跑完整 CI。 */
function github(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { timeout: 15000 }));
}

/** 推送時 CI 是 Docker 流程的子工作，不能只看外層結論或 PR 的 head_sha。 */
export function canReuse(repo, sha, api = github) {
  if (!repo || !/^[a-f0-9]{40}$/.test(sha)) return false;
  const base = `repos/${repo}/actions`;
  try {
    const { workflow_runs } = api(
      `${base}/workflows/docker-build.yml/runs?event=push&head_sha=${sha}&per_page=100`
    );
    return workflow_runs.some(run => {
      if (run.repository.full_name !== repo || run.path !== ".github/workflows/docker-build.yml" ||
          run.event !== "push" || run.head_sha !== sha ||
          run.status !== "completed" || run.conclusion !== "success" ||
          !run.referenced_workflows?.some(ref =>
            ref.sha === sha && ref.path === `${repo}/.github/workflows/ci.yml@${sha}`
          )) return false;

      const { jobs } = api(`${base}/runs/${run.id}/jobs?filter=latest&per_page=100`);
      return required.every(name => jobs.some(job =>
        job.name === "ci / " + name && job.head_sha === sha &&
        job.status === "completed" && job.conclusion === "success"
      ));
    });
  } catch (error) {
    console.warn("查詢失敗，重新執行完整 CI", error.message);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log("reuse=" + canReuse(process.env.GITHUB_REPOSITORY, process.env.GITHUB_SHA));
}
