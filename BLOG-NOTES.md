# BLOG-NOTES

Running notes for the post "Turning agentic multitasking into a literal game".
Append-only. Each entry: date, what happened, anything surprising, screenshot worth taking?

## 2026-09-30 — Setting up the office

- **Isolation first.** agent-office workers inherit the whole environment of the
  user running it, with no sandbox. My user holds the SSH key to the hypervisor
  and `~/projects` has real `.env` files. So the office runs as a second WSL user,
  `agents`, that has GitHub and Claude logins and nothing else. Verified from that
  user: `ssh ser8` can't even resolve the alias, `ssh root@<host>` gets
  "Permission denied (publickey)", and `ls ~matt/projects` is "Permission denied".
  My home dir was already 750, so no chmod was needed.
- **Surprise 1: `sudo -i` expands `$VARS` before your script runs.** Spent three
  attempts symlinking Node 22 into the agents user's PATH before noticing the
  symlinks all pointed at system Node 12. `sudo -u agents -H bash -lc` fixed it.
- **Surprise 2: the snap-packaged `gh` can't clone.** Its bundled git has no
  `remote-https` helper, so every floor clone failed. Dropping the official gh
  binary into `~/.local/bin` fixed it. Also: my own fine-grained PAT can't
  create repos, but the agents user's OAuth login can. The "restricted" user
  ended up with more GitHub power than me for a moment.
- **Pinned to v0.1.183.** Twelve releases shipped in the 24 hours before I
  installed. Tracking main would have been chaos.
- Office is running on 127.0.0.1:4600 with four floors (beachbribe, matt.butner,
  pihole, homelab-observability) and zero workers.
  📸 **"Before it got busy" screenshot: empty office, four floors in the elevator.**
  HUMAN capture, must happen before the first hire.

## 2026-09-30 — The pit stop

Hands-on with the office before dividing the work. What actually happened:

- **First worker, first stall.** Hired "Pixel" on the pihole floor with a
  CONTRIBUTING.md stub task. It sat at "needs input" for a minute: Claude Code's
  first-run wizard (theme, login) under the fresh `agents` user, then the
  per-folder trust prompt. Fixed by marking onboarding complete in the agents
  user's Claude config. Trust is recorded at the repo root and inherited by
  worktrees, so it's once per floor, not once per worker.
- **Workers run in Claude Code auto mode.** No permission prompts for edits or
  git commits. The same classifier refused *my* attempt to squash-merge a PR
  from the lead session ("merge without review"). Merges stay with Matt.
- **The PR the office writes is minimal.** Title = first ~70 chars of the
  prompt. Body = task text, commit list, "Opened from Agent Office". The
  "For the blog" section has to come from the worker itself (gh pr create or
  gh pr edit), so every prompt gets a one-line title first and tells the
  worker to open its own PR with a template.
- **Queue works unattended.** Two trivial tasks on homelab-observability were
  seated at desks 1 and 2 in separate worktrees within seconds; both finished,
  the queue board linked each task to its PR number, and the merge toast
  fired when Matt merged them on GitHub.
- **The global worker limit bit immediately.** `--max-workers 4`, with one
  finished worker still sitting at a desk on another floor and two queue
  workers done, the 3-seat meeting was refused. Finished workers hold a slot
  until sent home.
- **Worker names repeat across floors.** Pixel on pihole, Pixel on
  homelab-observability. Desk signs (L) are the fix.
- **The meeting room was the surprise.** A Debate (Proposer/Critic/Decider,
  3 rounds) on the trace backend produced a 2,000-word ADR with sources and
  found two things the spec got wrong: VictoriaMetrics doesn't store exemplars
  at all, and Jaeger 2.21 removed the REST endpoints Grafana's datasource uses.
  Cost: 2.7M tokens, about $7 at API rates. Meetings are for decisions.
- **No building-wide view.** PR boards, queue and command palette are per
  floor. Tracking across four repos means riding the elevator or using `gh`
  from a terminal. The /lite view helps a little.
- **Driving it from outside needs a client.** There's no CLI to hire or queue
  from another terminal; only workers get the MCP tools. I wrote a 60-line
  WebSocket client to run the pilot without clicking in 3D. (Dubious whether
  that's in the spirit of the game.)

📸 Shots to take now, before the real work starts: the meeting room with three
workers and the ADR on the back wall; the queue whiteboard with two done tasks
and their PR numbers; a worker jumping at "needs input".
