#!/usr/bin/env bash
# Run ON THE PROXMOX HOST (ssh ser8). Creates LXC 120 "telemetry": Debian 12,
# 2 vCPU, 4 GB, 40 GB, nesting + keyctl, static IP 192.168.1.60, Docker installed.
# Gateway, bridge, and storage copied from the homeroom LXC (110): `pct config 110`.
set -euo pipefail
VMID=120; IP=192.168.1.60/24; GW=192.168.1.254; BRIDGE=vmbr0; STORAGE=local-lvm
TEMPLATE=$(pveam list local | awk '/debian-12-standard/ {print $1}' | tail -1)
[ -n "$TEMPLATE" ] || { pveam update && pveam download local "$(pveam available --section system | awk '/debian-12-standard/ {print $2}' | tail -1)"; TEMPLATE=$(pveam list local | awk '/debian-12-standard/ {print $1}' | tail -1); }

pct create "$VMID" "$TEMPLATE" \
  --hostname telemetry --cores 2 --memory 4096 --swap 512 \
  --rootfs "$STORAGE:40" --net0 "name=eth0,bridge=$BRIDGE,ip=$IP,gw=$GW" \
  --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1 --start 1
sleep 8
pct exec "$VMID" -- bash -c 'apt-get update -qq && apt-get install -y -qq ca-certificates curl openssh-server rsync >/dev/null && \
  install -m 0755 -d /etc/apt/keyrings && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && \
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" > /etc/apt/sources.list.d/docker.list && \
  apt-get update -qq && apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null && \
  systemctl enable --now docker && mkdir -p /opt/observability/deploy /root/.ssh && echo "docker $(docker --version)"'
# Authorize the same key the homeroom LXC trusts, so `ssh ser8-telemetry` works.
pct exec 110 -- cat /root/.ssh/authorized_keys | pct exec "$VMID" -- tee /root/.ssh/authorized_keys >/dev/null
pct exec "$VMID" -- chmod 600 /root/.ssh/authorized_keys
echo "LXC $VMID ready at ${IP%/*}. Add to ~/.ssh/config on your machine:"
printf 'Host ser8-telemetry\n  HostName %s\n  User root\n  IdentityFile ~/.ssh/ser8-desktop\n  ProxyJump ser8\n' "${IP%/*}"
