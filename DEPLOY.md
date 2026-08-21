# CliniQ Deployment Workflow

## Standard flow

```
feature/* branch  →  PR  →  merge to main  →  ssh vps && bash deploy.sh
```

## First-time VPS setup

Only run this ONCE per server.

```bash
ssh root@77.37.44.205

# 1. Install prerequisites
apt update && apt install -y git python3 python3-venv nodejs npm nginx mongodb
npm install -g yarn

# 2. Clone repo
mkdir -p /opt && cd /opt
git clone https://github.com/<YOUR_USER>/<YOUR_REPO>.git cliniq
cd cliniq

# 3. Configure env files (NOT in git)
cp backend/.env.example backend/.env
nano backend/.env    # fill in MONGO_URL, EMERGENT_LLM_KEY, ADMIN_EMAILS, PORTAL_PUBLIC_URL
cp frontend/.env.example frontend/.env
nano frontend/.env   # set REACT_APP_BACKEND_URL=https://yourdomain.com

# 4. Systemd unit for backend
cat > /etc/systemd/system/cliniq-backend.service <<'EOF'
[Unit]
Description=CliniQ FastAPI backend
After=network.target mongodb.service

[Service]
Type=simple
WorkingDirectory=/opt/cliniq/backend
Environment="PATH=/opt/cliniq/backend/venv/bin"
EnvironmentFile=/opt/cliniq/backend/.env
ExecStart=/opt/cliniq/backend/venv/bin/uvicorn server:app --host 0.0.0.0 --port 8001
Restart=always

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable cliniq-backend

# 5. Nginx reverse proxy (route /api → :8001, everything else → build/)
cat > /etc/nginx/sites-available/cliniq <<'EOF'
server {
    listen 80;
    server_name yourdomain.com;

    root /opt/cliniq/frontend/build;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 300s;
    }

    location / {
        try_files $uri /index.html;
    }
}
EOF
ln -sf /etc/nginx/sites-available/cliniq /etc/nginx/sites-enabled/cliniq
nginx -t && systemctl reload nginx

# 6. First deploy
cd /opt/cliniq
bash deploy.sh main

# 7. HTTPS (required for MediaPipe liveness camera access)
apt install -y certbot python3-certbot-nginx
certbot --nginx -d yourdomain.com
```

## Recurring updates (after every merge to main)

```bash
ssh root@77.37.44.205
cd /opt/cliniq
bash deploy.sh
```

That's it — the script pulls latest, rebuilds, and restarts.

## Deploying a feature branch for staging

```bash
bash deploy.sh feature/abha-integration
```

## Rollback

```bash
cd /opt/cliniq
git log --oneline -10           # find the good commit
git reset --hard <commit-sha>
bash deploy.sh $(git rev-parse --abbrev-ref HEAD)
```

## Troubleshooting

| Symptom | Check |
|---|---|
| Backend 502 | `journalctl -u cliniq-backend -n 100 -f` |
| Frontend 404 | `ls /opt/cliniq/frontend/build` — did `yarn build` succeed? |
| Env var missing | `systemctl cat cliniq-backend` — is EnvironmentFile correct? |
| Camera blocked | HTTPS must be active (MediaPipe requires it) |
