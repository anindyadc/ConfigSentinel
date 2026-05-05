# ConfigSentinel User Manual

Welcome to the comprehensive guide for **ConfigSentinel**, your enterprise-grade configuration versioning, backup, and observability platform.

---

## 📖 Table of Contents
1. [Introduction](#introduction)
2. [Core Concepts](#core-concepts)
3. [CLI Reference](#cli-reference)
4. [Dashboard Guide](#dashboard-guide)
5. [Multi-Server Setup](#multi-server-setup)
6. [Security & Encryption](#security--encryption)
7. [Observability Features](#observability-features)
8. [Troubleshooting](#troubleshooting)

---

## 1. Introduction
ConfigSentinel is a distributed configuration management tool that uses Git as its versioned backend. It allows you to monitor critical system files across multiple servers, track changes with a beautiful UI, and ensure consistency across your infrastructure.

---

## 2. Core Concepts
- **Servers**: Each server running the ConfigSentinel agent has a unique identity (usually its hostname).
- **Groups**: Configurations are categorized into `nginx`, `env`, `pm2`, `script`, `ssh`, and `other`.
- **Drift**: Discrepancies between the live file on the server's disk and the version stored in the Git repository.
- **Master Key**: A required secret for encrypting/decrypting sensitive data like SSH keys and .env files.

---

## 3. CLI Reference

### Initialization
```bash
config-sentinel init --server <name>
```
Initializes the data directory and sets the server identity.

### Monitoring Files
```bash
config-sentinel add <path> --group <name> [--encrypt]
```
Adds a file to be tracked. 
- Files in `ssh` and `env` groups are **automatically encrypted**.
- Use `-e` or `--encrypt` to force encryption for any other file.

### Management
- `config-sentinel list`: View all monitored files grouped by category.
- `config-sentinel update <path> -g <group> -e <true|false>`: Change a file's group or encryption status.
- `config-sentinel save`: Manually commit all current changes with a reason.
- `config-sentinel restore [--force] [--validate "command"]`: Revert files on disk to their repo versions.

### Observability & Networking
- `config-sentinel drift`: Manually check for unmanaged changes on the local disk.
- `config-sentinel dashboard-url <url>`: Set the API endpoint for health heartbeats.
- `config-sentinel remote <url>`: Connect the local data to a central private Git repository.

### Background Services
- `config-sentinel watch`: Starts the real-time file monitor. Detects changes and prompts for documentation.
- `config-sentinel dashboard [--port <number>]`: Starts the Dashboard API.

---

## 4. Dashboard Guide

### The Interface
The dashboard is split into three main areas:
1.  **Sidebar**: Select between different servers and browse their grouped configurations.
    - **Drift Indicators**: Files with unmanaged local changes are marked with a pulsing rose-colored icon.
    - **Add Button (+)**: (Local Server Only) Use the plus icon near "Configurations" to add new files and create custom groups directly from the UI.
2.  **Meta Area**: View server health status (online/offline) and toggle between **History** and **Compare** modes.
3.  **Content Area**: 
    - **Security Alerts**: High-visibility warnings appear at the top if potential secrets (API keys, JWTs) are detected in the active file.
    - **History/Compare**: View diffs, commit logs, or side-by-side server comparisons.

### Adding Configurations from UI
*Available for the Local Server only.*
1. Click the **+** button in the sidebar.
2. Provide the absolute path to the file on disk.
3. Select an existing group or **type a brand new group name** to create it dynamically.
4. Toggle encryption if needed (auto-enabled for `ssh` and `env`).
5. Submit to instantly back up the file to the Git repository.

### Stop Monitoring (Delete)
*Available for the Local Server only.*
1. Hover over a file in the sidebar.
2. Click the **Red Trash Icon**.
3. Confirm the prompt to stop tracking the file. 
   - **Note**: This removes the file from ConfigSentinel and the Git repo, but it **does not** delete the live file on the server.

### Server Compare
1. Select a file in the sidebar.
2. Switch the header toggle to **Compare**.
3. Select a **Target Server** from the dropdown.
4. View the live differences between the two servers side-by-side.

### One-Click Rollback
*Available for the Local Server only.*
1. In the **History** view, select an older commit.
2. Click the red **Rollback to this version** button.
3. Confirm the prompt to instantly revert the live file on disk.

---

## 5. Multi-Server Setup
To manage a cluster of servers:
1.  Install ConfigSentinel on all nodes.
2.  On each node, run `config-sentinel remote <url>` pointing to the **same** private Git repo.
3.  On each node, run `config-sentinel dashboard-url <your-central-dashboard-ip>:3001`.
4.  Start `config-sentinel watch` on all nodes.
5.  Access the dashboard on your central station. Use the **Violet Refresh Icon** to pull updates from all remote nodes.

---

## 6. Security & Encryption

### AES-256-GCM Encryption
ConfigSentinel uses industry-standard encryption. To use it, you must export the master key in your environment:
```bash
export SENTINEL_MASTER_KEY="your-secure-passphrase"
```
**Important**: If you lose this key, you will be unable to read or restore any encrypted files.

### Secret Scanning
Before every commit, ConfigSentinel scans for patterns resembling API keys (Google, Slack, SendGrid, etc.) and JWTs. If flagged, it will warn you in the CLI and log it in the dashboard.

---

## 7. Observability Features

### Health Heartbeats
The agent sends a ping every 60 seconds.
- **Green Dot**: Online (Heartbeat received within 2 mins).
- **Red Dot**: Offline (Check if the `watch` service is running).

### Startup Drift Check
When the `watch` service starts, it automatically compares every monitored file against the repo. If someone changed a file while the agent was down, ConfigSentinel will alert you immediately.

---

## 8. Troubleshooting
- **Git Errors**: Ensure your SSH keys are configured for the central Git repo so the agent can `push` and `pull` without prompts.
- **Decryption Failed**: Ensure the `SENTINEL_MASTER_KEY` on your dashboard machine matches the one used by the remote agent.
- **Rollback Disabled**: Rollback is only supported on the server where the dashboard API is running.
