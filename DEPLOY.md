# Deploying the ExamPrep Portal to a server

This deploys the full stack (PostgreSQL, Mailpit, API, web front end) via
Docker Compose on a Linux server, fronted by nginx on one
`*.sslip.io` subdomain — no real domain needed yet. If the server already
hosts other sites, this sits alongside them without touching them.

Unlike a setup with separate admin/API domains, this app only needs **one**
public hostname: the `web` container serves the React app *and* proxies
`/api/` to the API container internally (see `apps/web/nginx.conf`), so
nginx only ever has to point at `web`.

Run everything below **on the server** (`ssh` in first), not locally.

## 0. Prerequisites

```bash
docker --version && docker compose version   # Docker Engine + the compose plugin
nginx -v
certbot --version
```

If any are missing:

```bash
# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out/in once for this to take effect

# nginx + certbot
sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx
```

## 1. Get the code onto the server

This repo isn't pushed to a git remote yet. Pick one:

**Option A — push to a git remote first (GitHub, GitLab, etc.), then clone:**

```bash
sudo mkdir -p /var/www/exam-analysis
sudo chown $USER:$USER /var/www/exam-analysis
git clone <your-repo-url> /var/www/exam-analysis
cd /var/www/exam-analysis
```

**Option B — copy the working tree directly over SSH (no remote needed):**

```bash
# from your local machine
rsync -az --exclude node_modules --exclude dist --exclude '.env' \
  /var/www/html/gaurav/exam-analysis/ <user>@<server>:/var/www/exam-analysis/
```

Either way, end up with the project at `/var/www/exam-analysis` on the
server.

## 2. Configure production environment

`docker-compose.prod.yml` reads its secrets from a `.env` file sitting
next to it. Create one:

```bash
cd /var/www/exam-analysis
cat > .env <<'EOF'
PUBLIC_URL=https://examprep.YOUR_SERVER_IP.sslip.io
POSTGRES_PASSWORD=CHANGE_ME
PAYMENT_WEBHOOK_SECRET=CHANGE_ME
COOKIE_SECURE=true
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_FROM=ExamPrep Portal <no-reply@examprep.local>
EOF
```

Generate real secrets and drop them in place of `CHANGE_ME`:

```bash
# Run each of these and paste the output into the matching line in .env
openssl rand -hex 24   # -> POSTGRES_PASSWORD
openssl rand -hex 32   # -> PAYMENT_WEBHOOK_SECRET
```

Replace `YOUR_SERVER_IP` in `PUBLIC_URL` with the server's real public IP
(find it with `curl -4 ifconfig.me`). This URL is only used in links the
app emails out (password setup, results, receipts) — it doesn't need to
match anything else in the compose file.

`COOKIE_SECURE=true` matters: once this is served over HTTPS (step 5),
the API sets its session cookie with `Secure`, so login won't persist
without it.

## 3. Build and start the stack

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps   # wait for all 4 services to show "healthy"/"running"
```

The API container runs `prisma migrate deploy` automatically on startup —
no separate migration step needed.

Sanity-check locally on the server before touching nginx:

```bash
curl -s http://127.0.0.1:8080/healthz             # ok
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/api/health   # 200
```

## 4. Install the nginx site (HTTP first, HTTPS comes from certbot in step 5)

```bash
sudo tee /etc/nginx/sites-available/exam-analysis > /dev/null <<'EOF'
server {
    listen 80;
    server_name examprep.YOUR_SERVER_IP.sslip.io;

    client_max_body_size 60m;   # CSV imports and media uploads

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
EOF

# replace the placeholder with the real IP (same one used in .env above)
sudo sed -i 's/YOUR_SERVER_IP/<actual-ip>/' /etc/nginx/sites-available/exam-analysis

sudo ln -s /etc/nginx/sites-available/exam-analysis /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

Check it responds over plain HTTP before adding TLS:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://examprep.<actual-ip>.sslip.io/
```

## 5. Add HTTPS

```bash
sudo certbot --nginx -d examprep.<actual-ip>.sslip.io
```

This rewrites `/etc/nginx/sites-available/exam-analysis` to add the
`:443` block and a `:80 → :443` redirect, and reloads nginx for you.

**This step matters, not just for the padlock**: with `COOKIE_SECURE=true`
set in step 2, the session cookie is sent only over HTTPS, so login
silently breaks over plain HTTP. Don't skip it.

## 6. Verify

- App: `https://examprep.<actual-ip>.sslip.io`
- Log in as the seeded Super Admin — `admin@examprep.local` /
  `Admin@12345` — then **change that password immediately** via Profile
  settings (it's the same seed value used in local dev, documented in
  `README.md`).

Click through the two golden paths by hand the same way they were
verified locally: register → set password via email → log in → take an
exam → see the result; then log in as admin and walk through a couple of
admin modules.

To check outgoing emails (registration links, results, receipts) — they
go to Mailpit, not a real inbox, until you wire up real SMTP (see below):

```bash
ssh -L 8026:127.0.0.1:8026 <your-server-ssh-alias>
# then open http://localhost:8026 in your own browser
```

## Redeploying after code changes

```bash
cd /var/www/exam-analysis
git pull   # or re-run the rsync from step 1
docker compose -f docker-compose.prod.yml up -d --build
```

Database migrations run automatically on API container startup, so
nothing extra is needed when the Prisma schema changes.

## Before real candidates use this

This setup is intentionally demo/staging-grade in two ways:

1. **Email is fake.** Mailpit catches everything instead of sending it.
   Replace `SMTP_HOST`/`SMTP_PORT` (and add `SMTP_USER`/`SMTP_PASS`) in
   `.env` with a real provider (SES, Postmark, etc.), then
   `docker compose -f docker-compose.prod.yml up -d api`.
2. **Payments are mock-gateway-only**, by design at this stage — see the
   commerce section of `README.md`/`docs/PRD-SRS.md` when you're ready to
   wire up a real payment provider.

Also:

- Rotate `POSTGRES_PASSWORD` and `PAYMENT_WEBHOOK_SECRET` to values only
  this deployment knows.
- The seed data (demo exams, the Super Admin and the `student1…student8`
  candidate accounts) all use well-known passwords — either skip the seed
  for a real launch, or delete/disable those accounts and change the
  Super Admin password before anyone else can reach the site.
