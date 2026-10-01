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
