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

Choose **Tune** for cast, camera, sound and recording controls on narrow screens. **Clip** records the canvas. Shift-click saves a PNG. Check the visible labels before streaming your screen. Click a roster row or **Needs you** to inspect and follow an agent. A separate button reveals waits outside the current filters and restores those filters on a second click.

Select a floor or use the project menu to narrow the roster. **All projects** restores the full list for the current machine and agent filters. **Escape** returns from inspection to the selected row.

**Activity Log** tracks changes across reporting machines, up to 80 entries in memory for current sessions. Clear the machine and agent filters to see hidden entries. Times indicate when the viewer noticed a change. A cleared wait says nothing about the decision. **M** previews a copyable summary. **B** shows the floor and directs you to the source for checklist details. Terminal focus, native alerts and review actions stay local.

## Wait notifications

Both options start off and cover all reporting machines, agents and projects regardless of filters. Initial snapshots, restarts and reconnects are silent. After a healthy report, even an empty one, a new session already waiting triggers an alert. Use **Needs you** for outstanding requests.

- **Fleet desktop alerts** on macOS or Windows run on the viewer computer. Click the button to switch them on or off for this server. One watcher checks every two seconds and groups new waits from the same check into one generic notification. It continues after tabs close and resumes after a restart. The viewer saves the language or `off` in a private `.desktop-alerts` file beside the Fleet configuration. The directory must be writable. Local native `ask` alerts continue to cover this computer when already enabled. The new option leaves Local settings unchanged. If a native command fails, the viewer shows a warning and tries again at the next new wait.
- **Tab alerts** (**N**) use browser permission and work in a hidden tab. Clicking a browser alert reveals the request. The setting resets on reload. Tab alerts pause while Fleet desktop alerts are active and healthy. A browser may report delivery even when macOS has banners disabled for that browser.

Only the local viewer accepts `POST /api/fleet/alerts` with a boolean `enabled` and optional `lang` (`en` or `ko`). The local `GET /api/fleet/v1` response includes `desktopAlerts` on supported systems. The read-only peer endpoint never exposes these controls or settings.

## Machine status

- **Reporting** includes fresh empty sources. The denominator includes every configured source and this machine. Activity is inferred from an open tool or activity within 30 seconds. Waits take priority. An attached but quiet session is idle. The roster shows the last report age.
- **Retrying** keeps a previous report for up to ten seconds. **No recent report** removes its sessions from live totals. Check that the device is awake, Serve targets 4748 and the pinned address and certificate are current. A machine that has never reported shows no age.
- **Access denied** clears previous data. Check the source's readers and restart after key changes. **Invalid report** can indicate a version or identity mismatch. **Incomplete** indicates startup, a scan or attachment error, or too many sessions. Check local health and configured roots. Missing adapters are not evidence that there is no work on that machine.
- Input and output token figures estimate observed events for visible sessions, including events reconstructed on attachment. Ended sessions leave the total. A dash means a counter is unavailable. Fast tools can complete between polls. Only a safe tool category and counts remain.
- Review project names before sharing. Prompts, responses, full paths, tool arguments, command output, branch names and session titles stay local. Even ordinary basenames may reveal business context. Keep the private configuration outside agent roots.

## Revoke or remove

Remove the affected read key from the exporting machine and restart its Office Sim. Remove the corresponding viewer entry. To stop the dedicated mapping, first verify it still belongs to this exporter and run `tailscale serve --https=8443 off`. Remove only the associated grants. Restart without `--fleet-config` for local-only operation. Existing agent logs and hooks need no changes.

## Share a project floor and identify machines

Fleet labels each character with a short machine badge alongside its provider. Select a character or a waiting session to see the full machine name. A floor lists the badges of the machines currently represented there. Filters and stale reports remove only the affected characters.

By default, identical folder names on different hosts stay separate. To combine a project, generate one random ID with `node -p "require('node:crypto').randomBytes(12).toString('hex')"`. Copy the same ID into the private config on each participating host and viewer. Add the following optional fields to the existing JSON object. Replace the example ID and machine names.

```json
{
  "sharedProjects": [
    {
      "id": "5a4961bd489f5acf094a2d52",
      "label": "Atlas",
      "paths": ["/Users/dev/code/atlas"]
    }
  ],
  "badges": {
    "laptop": { "text": "M16", "color": "blue" },
    "mini": { "text": "MINI", "color": "purple" },
    "travel": { "text": "M14", "color": "teal" },
    "desktop": { "text": "PC", "color": "amber" }
  }
}
```

- On each source, list only its own exact absolute project roots, matching the local project floor key including capitalization and separators. For Windows use a JSON string such as `"C:\\work\\atlas"`. List additional roots under the same ID if needed. A viewer without a local checkout uses `"paths": []`. Each ID and each local path may occur once.
- The shared ID replaces the source's temporary project hash for matching sessions. All authorized readers can correlate that ID across machines and restarts. Use a fresh 24-character lowercase hex value per project. Keep the local floor label short and safe. The shared label, path map and badge settings stay on the viewer. Source basenames and aliases still follow the usual export rules. A null alias opts that root out of sharing.
- For consistent badges copy the same badge map to each viewer. Use unique codes of one to five uppercase letters or digits and the four color names above. Omitted machines get automatic abbreviations. Dense scenes use compact tags. The full roster remains available in the Fleet panel.
- Restart after configuration changes. Verify that the shared floor shows the expected badges and the overall count stays the same. Remove the mapping on all participants to restore separate floors. An older viewer continues to show separate floors.
