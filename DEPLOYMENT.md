# Deployment & Server Switching Guide

## Server Switching
ConfigSentinel uses a local configuration file `.sentinel-config.json` to identify the current server context.

### To Switch Server Identity:
Run the `init` command with a new `--server` flag. This will update the local identifier without destroying your existing Git history.

```bash
# Switch current context to "web-prod-02"
config-sentinel init --server web-prod-02
```

**Note**: Switching identity will cause subsequent `save` and `add` commands to store files under the new `data/web-prod-02/` directory.

## Deployment Instructions

### 1. Prerequisites
- Node.js (v18+)
- Git
- PM2 (Optional, for process management: `npm install -g pm2`)
- Access to a private remote Git repository (Gitea, GitHub, etc.)

### 2. Unified Dashboard Deployment
The dashboard is now served directly by the API. To deploy:

1. Build the frontend:
   ```bash
   npm run dashboard:build
   ```
2. Start the API/Dashboard:
   ```bash
   export SENTINEL_MASTER_KEY="your-passphrase"
   config-sentinel dashboard --port 3001
   ```
   Access the UI at `http://localhost:3001`.

### 3. PM2 Process Management
A pre-configured `ecosystem.config.cjs` is provided to run both the dashboard and the watcher as services.

```bash
# Set your master key
export SENTINEL_MASTER_KEY="your-passphrase"

# Deploy both services
npm run deploy:pm2

# Manage services
pm2 status
pm2 logs sentinel-dashboard
```

### 4. Service Account Setup (Recommended)
For security, do not run ConfigSentinel as root. Create a dedicated user:
```bash
sudo useradd -r -s /bin/false config-manager
```

### 5. Sudoers Configuration
Allow the `config-manager` to read and validate specific configurations.
Example for Nginx (`/etc/sudoers.d/config-sentinel`):
```text
config-manager ALL=(ALL) NOPASSWD: /usr/sbin/nginx -t
config-manager ALL=(ALL) NOPASSWD: /usr/bin/cp * /etc/nginx/
```

### 6. Automated Watcher (Systemd)
Alternatively, you can use systemd for the watcher:
```ini
[Unit]
Description=ConfigSentinel Watcher Service
After=network.target

[Service]
Type=simple
User=config-manager
WorkingDirectory=/opt/config-sentinel
Environment=SENTINEL_MASTER_KEY=your-passphrase
ExecStart=/usr/bin/node src/index.js watch
Restart=on-failure

[Install]
WantedBy=multi-user.target
```
