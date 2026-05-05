# ConfigSentinel Documentation

## Security & Permissions

### Service Account Setup
To handle configuration files that require root access (like `/etc/nginx/nginx.conf`), it is recommended to create a dedicated service account.

1. Create a service account:
   ```bash
   sudo useradd -r -s /bin/false config-manager
   ```

2. Add `sudoers` permissions for specific commands:
   Edit `/etc/sudoers` or add a file in `/etc/sudoers.d/config-sentinel`:
   ```bash
   config-manager ALL=(ALL) NOPASSWD: /usr/bin/nginx -t
   config-manager ALL=(ALL) NOPASSWD: /bin/cp * /etc/nginx/
   ```

### Sensitive Data
ConfigSentinel includes a basic secret scanner. If it flags a file, please ensure you are not committing API keys or passwords. 
Use a `.gitignore` file in your data directory to exclude specific files if needed.

## Dashboard
To run the dashboard:
1. Start the API: `npm run dashboard:api`
2. Start the UI: `npm run dashboard:ui`

Access the UI at `http://localhost:5173`.
