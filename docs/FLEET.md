# Read-only Fleet mode over Tailscale

A viewer reads local sessions directly and asks each enrolled peer for its own summary. You can open two viewers at once. No machine relays somebody else's sessions. The browser contacts only its local Office Sim. Each source must run Office Sim under the account that owns the logs. Check whether Windows agents write native or WSL logs before choosing an environment. A collector can see only its own readable roots.

## Enroll two machines first

1. Use a build with `--fleet-config` on both machines. Check `tailscale status` for the correct addresses. Confirm MagicDNS and HTTPS are available. [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) disclose machine and tailnet DNS names in public certificate logs. Choose non-sensitive names before enabling HTTPS.
2. Allow only the viewing devices to reach TCP 8443 on the intended sources. Review effective [access grants](https://tailscale.com/docs/features/access-control/grants/grants-explained), including broader existing rules. Confirm access from a permitted viewer and denial from an unrelated device. Never use Funnel or expose the regular office on 4747.
3. Generate a different random 32-byte key for each direction using a password manager or `node -p "require('node:crypto').randomBytes(32).toString('hex')"` in a private terminal. Transfer keys privately. Keep secrets out of shell arguments, source control and logs.
4. Create an owner-only JSON file outside the repository on each device. On macOS or Linux, create it under `umask 077`, owned by the current user with mode 600. On Windows, restrict access with NTFS permissions before adding credentials. Use a regular file, without symlinks.

For example, a laptop viewing a desktop has this configuration. Replace all placeholders, addresses and DNS names. Each key must be exactly 64 lowercase hexadecimal characters.

```json
{
  "id": "laptop",
  "host": "laptop.example.ts.net",
  "readers": [],
  "peers": [
    {
      "id": "desktop",
      "host": "desktop.example.ts.net",
      "ip": "100.90.80.70",
      "key": "<desktop-to-laptop-key>"
    }
  ]
}
```

The desktop accepts this viewer's key. Each alias maps a local project basename to a label. Use null to replace a sensitive name with the generic label Project.

```json
{
  "id": "desktop",
  "host": "desktop.example.ts.net",
  "readers": ["<desktop-to-laptop-key>"],
  "peers": [],
  "aliases": { "internal-client": "Website", "confidential": null }
}
```

For viewing in both directions, add a different key to the laptop's readers and a matching peer entry to the desktop. Repeat for each source and viewer pair. Never list yourself as a peer. Use distinct lower-case machine IDs without spaces. Supply the actual Tailscale IPv4 and full DNS name in the same tailnet. The viewer pins the IP and verifies the TLS hostname. A machine with no readers starts no exporter.

## Start and verify

Stop any existing local-only instance before changing its options. Run this in each user's login session with the appropriate file path.

```sh
office-sim --fleet-config /path/to/fleet.json --no-open
```

For a checkout, substitute `node bin/office-sim.mjs` for `office-sim`. The local office keeps its usual port and protections. On a shared computer use `--auth` and open the printed URL before selecting Fleet. Local Claude HTTP hooks cannot authenticate with that cookie. Without local auth, other local users can also see the aggregate.

On each exporting machine inspect `tailscale serve status` for conflicts. After checking the names, policy and listener, forward only the dedicated exporter using [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve).

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:4748
```

Open the local office, choose **Fleet**, or bookmark `http://127.0.0.1:4747/#fleet`. An existing fleet-enabled default instance can be reopened with plain `office-sim`. Choose **Local** to return to the ordinary office. Filter by machine or agent. **Needs you** locates outstanding questions and approvals. Respond on the source machine.

- **Reporting** includes fresh empty sources. The denominator includes every configured source and this machine. Activity is inferred from an open tool or activity within 30 seconds. Waits take priority. An attached but quiet session is idle. The roster shows the last report age.
- **Retrying** keeps a previous report for up to ten seconds. **No recent report** removes its sessions from live totals. Check that the device is awake, Serve targets 4748 and the pinned address and certificate are current. A machine that has never reported shows no age.
- **Access denied** clears previous data. Check the source's readers and restart after key changes. **Invalid report** can indicate a version or identity mismatch. **Incomplete** indicates startup, a scan or attachment error, or too many sessions. Check local health and configured roots. Missing adapters are not evidence that there is no work on that machine.
- Input and output token figures estimate observed events for visible sessions, including events reconstructed on attachment. Ended sessions leave the total. A dash means a counter is unavailable. Fast tools can complete between polls. Only a safe tool category and counts remain.
- Review project names before sharing. Prompts, responses, full paths, tool arguments, command output, branch names and session titles stay local. Even ordinary basenames may reveal business context. Keep the private configuration outside agent roots.

## Revoke or remove

Remove the affected read key from the exporting machine and restart its Office Sim. Remove the corresponding viewer entry. To stop the dedicated mapping, first verify it still belongs to this exporter and run `tailscale serve --https=8443 off`. Remove only the associated grants. Restart without `--fleet-config` for local-only operation. Existing agent logs and hooks need no changes.
