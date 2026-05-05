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
- Access to a private remote Git repository (Gitea, GitHub, etc.)

### 2. Service Account Setup
For security, do not run ConfigSentinel as root. Create a dedicated user:
```bash
sudo useradd -r -s /bin/false config-manager
```

### 3. Sudoers Configuration
Allow the `config-manager` to read and validate specific configurations.
Example for Nginx (`/etc/sudoers.d/config-sentinel`):
```text
config-manager ALL=(ALL) NOPASSWD: /usr/sbin/nginx -t
config-manager ALL=(ALL) NOPASSWD: /usr/bin/cp * /etc/nginx/
```

### 4. Running the Dashboard
The dashboard requires both the API and the UI to be running.
```bash
# Start API (Port 3001 by default)
npm run dashboard:api

# Start UI (Port 5173 by default)
npm run dashboard:ui
```

### 5. Automated Watcher (Systemd)
To run the watcher as a background service, create `/etc/systemd/system/config-sentinel.service`:
```ini
[Unit]
Description=ConfigSentinel Watcher Service
After=network.target

[Service]
Type=simple
User=config-manager
WorkingDirectory=/opt/config-sentinel
ExecStart=/usr/bin/node src/index.js watch
Restart=on-failure

[Install]
WantedBy=multi-user.target
```
