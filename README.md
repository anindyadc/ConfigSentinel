# ConfigSentinel

**Enterprise Configuration Versioning, Backup & Observability Platform**

ConfigSentinel monitors your server configuration files, tracks manual changes in a Git repository, and provides a professional dashboard to visualize history, detect drift, and compare environments.

## 🚀 Key Features
- **Multi-Server Orchestration**: Namespace configurations by server within a shared Git repository.
- **Intelligent Grouping**: Categorize configs into `nginx`, `env`, `pm2`, `scripts`, and `ssh`.
- **Automatic Encryption**: Secure your `.env` files and SSH keys with AES-256-GCM.
- **Drift Detection**: Instantly detect unmanaged changes between your disk and the repository.
- **Live Health Monitoring**: Real-time heartbeat tracking for all connected server agents.
- **Side-by-Side Comparison**: Compare configuration states between different servers in your cluster.
- **One-Click Rollback**: Instantly revert local files to any previous Git version.
- **Security Scanning**: Automated detection of API keys and secrets before they are committed.

## 🛠 Quick Start

### Installation
```bash
git clone <this-repo>
npm install
npm link
```

### Initialize and Monitor
```bash
# Set server identity
config-sentinel init --server web-prod-01

# Add an encrypted environment file
config-sentinel add /var/www/app/.env -g env

# Add a script
config-sentinel add /usr/local/bin/deploy.sh -g script
```

### Automation
```bash
# Start real-time monitoring (Requires SENTINEL_MASTER_KEY for encryption)
export SENTINEL_MASTER_KEY="your-passphrase"
config-sentinel watch
```

## 📖 Detailed Documentation
For detailed guides on setup, multi-server synchronization, and dashboard usage, please refer to the:
👉 **[ConfigSentinel User Manual (DOCS.md)](./DOCS.md)**

## 📂 Project Structure
- `src/index.js`: Main CLI Entry point.
- `src/watcher.js`: Agent monitoring & drift detection service.
- `src/api.js`: Dashboard backend & rollback engine.
- `src/encryption.js`: AES-256-GCM logic.
- `dashboard/`: React + Vite + Tailwind CSS v4 frontend.
