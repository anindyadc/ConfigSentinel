# ConfigSentinel

**Configuration Versioning & Backup Tool**

ConfigSentinel monitors your server configuration files, tracks manual changes in a Git repository, and provides a beautiful dashboard to visualize change history and diffs.

## 🚀 Key Features
- **Multi-Server Support**: Namespace configurations by server within a single Git repository.
- **Background Monitoring**: Automatically detects changes and prompts for documentation.
- **Auto-Commit**: Automatically flags and commits undocumented changes after 5 minutes.
- **Security Scanning**: Detects potential secrets (API keys, tokens) before they are committed.
- **Dashboard**: Professional React-based UI for viewing commit history and file diffs. Supports browsing configurations and history for all servers in the repository.
- **Restoration**: Easily restore configs to their original paths with built-in validation checks.

## 🛠 Installation

```bash
git clone <this-repo>
npm install
npm link
```

## 📖 Usage

### Initialize / Switch Server
```bash
# Initialize or change current server identity
config-sentinel init --server web-prod-01
```

### Configuration Grouping & Management
ConfigSentinel organizes files into logical groups for better management and security:
- **Groups**: `nginx`, `env`, `pm2`, `script`, `ssh`, `other`.
- **Encryption**: Files in `ssh` and `env` groups are **automatically encrypted** to protect sensitive keys and secrets.
- **Drift Detection**: Detect discrepancies between live files and the repository.

```bash
# Add a file to a specific group
config-sentinel add /etc/nginx/nginx.conf -g nginx
config-sentinel add .env -g env # Auto-encrypted

# List all monitored files by group
config-sentinel list

# Check for manual drift (unmanaged changes)
config-sentinel drift

# Update a file's group or encryption status
config-sentinel update /path/to/file -g script -e true
```

### Remote Server Synchronization & Health
ConfigSentinel uses a "Local Agent, Central Repository" model. To sync data across multiple servers:

1. **Configure Remote**: On every server, point to a central private Git repository:
   ```bash
   config-sentinel remote <your-private-git-repo-url>
   ```

2. **Configure Health Monitoring**: Point the agent to your dashboard's API for real-time status:
   ```bash
   config-sentinel dashboard-url http://your-dashboard-ip:3001
   ```

3. **Pushing Data**: When you use `config-sentinel save` or the `watch` service, changes are committed and pushed to the remote repository.

4. **Fetching Data**: Use the dashboard's **Refresh Icon** (Top-Right) or the CLI `save` command to pull changes from other servers into your local view.

5. **Health Monitoring**: The dashboard will show a **Green Dot** (Online) next to servers sending heartbeats and a **Red Dot** (Offline) if the agent stops responding.

### Manual Actions & Restoration
```bash
# Manually save and document changes
config-sentinel save

# Restore files to original paths
config-sentinel restore --validate "nginx -t"
```

### Automation & UI
```bash
# Start the background watcher (Requires SENTINEL_MASTER_KEY if using encryption)
export SENTINEL_MASTER_KEY=your-secret-key
config-sentinel watch

# Start Dashboard (API + UI)
npm run dashboard:api
npm run dashboard:ui
```

## 📂 Project Structure
- `src/index.js`: Main CLI Entry point.
- `src/watcher.js`: Chokidar-based monitoring service.
- `src/api.js`: Express API for the dashboard.
- `src/security.js`: Secret scanning logic.
- `dashboard/`: React + Vite + Tailwind CSS frontend.

## 📄 Documentation
- [DEPLOYMENT.md](./DEPLOYMENT.md): Server switching and deployment guide.
- [GEMINI.md](./GEMINI.md): Technical architecture and development instructions.
