# ConfigSentinel: Project Instructions

## Architecture Overview
ConfigSentinel is a Node.js-based configuration management tool that uses Git as a versioned storage backend. It supports multi-server environments by namespacing configurations under server-specific directories.

## Core Workflows
1. **Multi-Server Management**: 
   - Always use the `serverName` from `.sentinel-config.json` to namespace files in the Git repository.
   - The repository structure should be: `data/<serverName>/<original_path>`.
2. **Configuration Grouping & Security**:
   - Use groups to categorize files: `nginx`, `env`, `pm2`, `script`, `ssh`, `other`, or **Dynamic Custom Groups**.
   - **Auto-Encryption**: Files in `ssh` and `env` groups are automatically encrypted using AES-256-GCM before being stored in the data directory.
   - **Drift Detection**: The dashboard and CLI monitor for discrepancies between live files and the repository. In the UI, drifted files are marked with a pulsing indicator.
   - Use `config-sentinel list` to view monitored files; the CLI dynamically detects and sorts all custom groups.
3. **Dashboard Orchestration**:
   - **UI-Driven Add**: Users can add files to the local server directly via the dashboard.
   - **Stop Monitoring**: Users can remove files from tracking via the UI (trash icon). This removes the backup but preserves the live file.
   - **Security Observability**: The dashboard runs automated secret scans and displays alerts for sensitive data.
   - **Remote Synchronization**: Agents send heartbeats (including drift status) to the dashboard API.
4. **Security**: 
   - Before any `git commit`, run the `scanForSecrets` utility.
   - Flag potential secrets in the CLI and logs.
5. **Automation**: 
   - The `watch` command uses `chokidar` for real-time monitoring.
   - Implement a 5-minute documentation timeout before auto-committing unscheduled changes.

## Development Standards
- **Backend**: ESM (ES Modules), Commander for CLI, Express for API.
- **Observability**: Heartbeat-based health monitoring (agent -> dashboard).
- **Encryption**: AES-256-GCM with PBKDF2 key derivation. Requires `SENTINEL_MASTER_KEY`.
- **Frontend**: React (TS), Tailwind CSS v4, Lucide icons.
- **File System**: Use `fs-extra` for all file operations to ensure recursive directory handling.
- **Git**: Use `simple-git` for all repository interactions.

## Deployment Guidelines
- ConfigSentinel should ideally run as a service account (e.g., `config-manager`).
- Use `sudoers` to grant specific read/write access to sensitive system configuration files.
