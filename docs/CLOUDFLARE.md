# Put the app online at your own address

This connects your Homebridge machine to Cloudflare with a **tunnel**, an outgoing connection, so you don't open any ports on your router. Cloudflare **Access** then makes sure only you can reach the page.

```
iPhone ──https──▶ bridge.example.com ──▶ Cloudflare Access (email code)
                                            │
                                     Cloudflare Tunnel (outgoing from your home)
                                                   ▼
                      Homebridge machine: app server :8582 ──▶ Homebridge UI :8581
```

About 15 minutes. You need a domain that is managed in your own Cloudflare account, and SSH access to your Homebridge machine. This guide uses `bridge.example.com`; put your own address in its place everywhere.

## 1. Copy the project to your Homebridge machine

From wherever you have the project:

```bash
scp -r homebridge-pwa pi@<homebridge-ip>:~/
```

Or `git clone` it there, if it's in a repository. You can leave out `node_modules` and `dist`; the script builds them.

## 2. Run the setup script

```bash
ssh pi@<homebridge-ip>
cd ~/homebridge-pwa
./scripts/setup-cloudflare.sh bridge.example.com
```

The script:
1. builds the app and runs it as a background service, `homebridge-pwa`, reachable only from the machine itself;
2. installs `cloudflared` from Cloudflare's package repository;
3. asks you to sign in to Cloudflare. **Choose your domain** when asked;
4. creates a tunnel named `homebridge-bridge` and points `bridge.example.com` at it;
5. runs the tunnel as a background service, `cloudflared`, that starts on boot.

Your main site at `example.com` is not touched; only the `bridge` record is added.

If your Homebridge UI isn't on port 8581, run `HOMEBRIDGE_URL=http://localhost:<port> ./scripts/setup-cloudflare.sh bridge.example.com`.

If the app is already installed with `install.sh`, the script keeps it and only adds the tunnel.

### Without admin rights

The script needs `sudo`. If you don't have it (for example in the Homebridge UI's Terminal), `cloudflared` can run as your own user instead. Do step 3 first, then:

1. Download the `cloudflared` binary for your machine from [Cloudflare's releases](https://github.com/cloudflare/cloudflared/releases) into `~/.homebridge-tunnel`, check its checksum and make it executable.
2. In that folder, run `./cloudflared tunnel login`, then `./cloudflared tunnel create --credentials-file ~/.homebridge-tunnel/credentials.json homebridge-bridge`.
3. Write a `config.yml` there with the tunnel name, the full path of `credentials.json`, and an ingress rule from `bridge.example.com` to `http://127.0.0.1:8582`. If the app serves HTTPS, use `https://` and add `noTLSVerify: true` under `originRequest`. End the list with `- service: http_status:404`.
4. Start `./cloudflared tunnel --config config.yml run` from an `@reboot` line in your crontab.
5. Run `./cloudflared tunnel route dns homebridge-bridge bridge.example.com`.

There is no `cloudflared` service to check in this setup. Use `~/.homebridge-tunnel/cloudflared tunnel info homebridge-bridge` instead.

## 3. Lock it down with Cloudflare Access (don't skip this)

Without this, anyone on the internet can reach the page that opens your garage, and only your Homebridge password stops them.

In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Zero Trust**. The first time, it asks you to pick a team name and the **Free** plan. Then:

1. **Access → Applications → Add an application → Self-hosted.**
2. **Application name:** `Homebridge`. **Session duration:** `1 month`, so you aren't asked for a code every day.
3. **Application domain:** subdomain `bridge`, domain `example.com`.
4. Add a **policy**: name `Me`, action **Allow**, rule **Include → Emails →** your email address. Add anyone else who should be able to open the garage.
5. **Login methods:** leave **One-time PIN** on. Cloudflare emails you a code.
6. Save.

Cloudflare's dashboard wording changes now and then; if a label differs, look for the same idea nearby.

**Check it:** open `https://bridge.example.com` in a private browser window. You should see Cloudflare's "Get a login code" page first, not the app.

## 4. Install on your iPhone

1. Open **https://bridge.example.com** in **Safari**.
2. Enter your email and the code Cloudflare sends you.
3. Sign in with your Homebridge UI username and password.
4. Tap **Share → Add to Home Screen**.

It works at home and away. When your Cloudflare session runs out (monthly, with the setting above), the app takes you to the email-code page and then straight back, still signed in to Homebridge.

## Updating the app later

```bash
cd ~/homebridge-pwa
# copy in or git pull the new version, then:
npm install && npm run build && sudo systemctl restart homebridge-pwa
```

The installed app picks up the new version the next time it opens.

## Troubleshooting

| Problem | What to check |
|---|---|
| Page doesn't load, or shows a Cloudflare error 1033 | The tunnel isn't connected: `systemctl status cloudflared` and `journalctl -u cloudflared -n 50` |
| Cloudflare error 502 | The app server is down: `systemctl status homebridge-pwa` and `journalctl -u homebridge-pwa -n 50` |
| Signs in, but "Can't reach Homebridge" | The Homebridge UI isn't on the expected port. Set `HOMEBRIDGE_URL` and rerun the script |
| Accessories won't load | Turn on insecure mode in the Homebridge UI: Settings → Homebridge Settings → Insecure mode (-I) |
| You never see the email-code page | The Access application isn't covering `bridge.example.com`. Check step 3 |

## Turning it off

```bash
sudo systemctl disable --now cloudflared homebridge-pwa
cloudflared tunnel delete homebridge-bridge
```

Then delete the `bridge` DNS record and the Access application in the Cloudflare dashboard.
