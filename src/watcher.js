import chokidar from 'chokidar';
import path from 'path';
import os from 'os';
import fs from 'fs-extra';
import { simpleGit } from 'simple-git';
import chalk from 'chalk';
import { createInterface } from 'readline';
import { encrypt, decrypt } from './encryption.js';

const MASTER_KEY = process.env.SENTINEL_MASTER_KEY;

export async function checkDrift(dataDir) {
  const localPtrPath = path.join(dataDir, '.local-server');
  let serverName = os.hostname();
  if (await fs.pathExists(localPtrPath)) {
    serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
  }

  const serverDir = path.join(dataDir, serverName);
  const configPath = path.join(serverDir, '.sentinel-config.json');
  
  if (!await fs.pathExists(configPath)) {
    throw new Error(`Server directory for ${serverName} not initialized.`);
  }

  const config = await fs.readJson(configPath);
  const drifted = [];

  for (const fileObj of config.monitoredFiles) {
    if (!await fs.pathExists(fileObj.path)) continue;

    const relativePath = fileObj.path.replace(/^(\w:)?[\/\\]/, '');
    const repoPath = path.join(serverDir, relativePath);

    if (!await fs.pathExists(repoPath)) {
      drifted.push(fileObj.path);
      continue;
    }

    const liveContent = await fs.readFile(fileObj.path, 'utf8');
    let repoContent;

    if (fileObj.encrypted) {
      if (!MASTER_KEY) {
        console.warn(chalk.yellow(`Skipping drift check for encrypted file ${fileObj.path} (MASTER_KEY missing)`));
        continue;
      }
      const encryptedRepo = await fs.readFile(repoPath, 'utf8');
      repoContent = decrypt(encryptedRepo, MASTER_KEY);
    } else {
      repoContent = await fs.readFile(repoPath, 'utf8');
    }

    if (liveContent !== repoContent) {
      const normalizedPath = '/' + fileObj.path.replace(/^(\w:)?[\/\\]/, '').replace(/\\/g, '/');
      drifted.push(normalizedPath);
    }
  }

  return drifted;
}

export async function startWatcher(dataDir) {
  const configPath = path.join(dataDir, '.sentinel-config.json');
  if (!await fs.pathExists(configPath)) {
    console.error(chalk.red('Data directory not initialized.'));
    return;
  }

  const git = simpleGit(dataDir);

  const loadConfig = async () => {
    return await fs.readJson(configPath);
  };

  let config = await loadConfig();
  // Handle legacy monitoredFiles
  if (config.monitoredFiles.length > 0 && typeof config.monitoredFiles[0] === 'string') {
    config.monitoredFiles = config.monitoredFiles.map(path => ({ path, group: 'other', encrypted: false }));
  }

  let monitoredFiles = config.monitoredFiles.map(f => f.path);
  const serverName = config.serverName || os.hostname();

  // Heartbeat Logic
  if (config.dashboardUrl) {
    console.log(chalk.blue(`Sending heartbeats to ${config.dashboardUrl}...`));
    const sendHeartbeat = async () => {
      try {
        const drifted = await checkDrift(dataDir);
        await fetch(`${config.dashboardUrl}/api/heartbeat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serverName, drifted })
        });
      } catch (err) {
        // Silently fail heartbeats to not spam logs if dashboard is down
      }
    };
    sendHeartbeat();
    setInterval(sendHeartbeat, 60000); // Every minute
  }

  // Startup Drift Check
  const drifted = await checkDrift(dataDir);
  if (drifted.length > 0) {
    console.log(chalk.red(`⚠ Warning: ${drifted.length} file(s) have drifted from the repository.`));
    drifted.forEach(f => console.log(chalk.yellow(`  - ${f}`)));
  }

  if (monitoredFiles.length === 0) {
    console.log(chalk.yellow('No files to monitor. Add files using "add" command.'));
  }

  console.log(chalk.blue(`Watching ${monitoredFiles.length} files...`));

  const watcher = chokidar.watch(monitoredFiles, {
    persistent: true,
    ignoreInitial: true,
  });

  let timeoutId = null;
  const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
  let isPrompting = false;

  const handlePendingChanges = async (filePath) => {
    if (isPrompting) return;
    isPrompting = true;

    const rl = createInterface({
      input: process.stdin,
      output: process.stdout
    });

    console.log(chalk.cyan(`\nChange detected in ${filePath}`));
    console.log(chalk.cyan(`You have 5 minutes to document this change.`));

    const autoCommit = async () => {
      const status = await git.status();
      if (!status.isClean()) {
        const timestamp = new Date().toLocaleString();
        await git.add('.');
        await git.commit(`Unscheduled change detected at [${timestamp}]`);
        console.log(chalk.red('\nTimeout reached. Auto-committed unscheduled change.'));
      }
      isPrompting = false;
      rl.close();
    };

    timeoutId = setTimeout(autoCommit, TIMEOUT_MS);

    rl.question(chalk.green('Reason for Change (or wait for auto-commit): '), async (reason) => {
      if (reason) {
        if (timeoutId) clearTimeout(timeoutId);
        await git.add('.');
        await git.commit(`[${path.basename(filePath)}]: ${reason}`);
        console.log(chalk.green('Change documented and committed.'));
        isPrompting = false;
        rl.close();
      }
    });
  };

  watcher.on('change', async (filePath) => {
    console.log(chalk.yellow(`\nChange detected in ${filePath}`));
    
    // Sync to data dir
    const relativePath = filePath.replace(/^(\w:)?[\/\\]/, '');
    const targetPath = path.join(dataDir, serverName, relativePath);
    
    const fileObj = config.monitoredFiles.find(f => f.path === filePath);
    if (fileObj && fileObj.encrypted) {
      if (!MASTER_KEY) {
        console.error(chalk.red(`Cannot sync encrypted file ${filePath} without SENTINEL_MASTER_KEY.`));
        return;
      }
      const content = await fs.readFile(filePath, 'utf8');
      const encryptedContent = encrypt(content, MASTER_KEY);
      await fs.writeFile(targetPath, encryptedContent);
    } else {
      await fs.copy(filePath, targetPath);
    }

    await handlePendingChanges(filePath);
  });

  // Watch for config changes to update monitored files list
  const configWatcher = chokidar.watch(configPath);
  configWatcher.on('change', async () => {
    const newConfig = await loadConfig();
    // Handle legacy monitoredFiles in newConfig
    if (newConfig.monitoredFiles.length > 0 && typeof newConfig.monitoredFiles[0] === 'string') {
      newConfig.monitoredFiles = newConfig.monitoredFiles.map(path => ({ path, group: 'other', encrypted: false }));
    }
    
    const newFiles = newConfig.monitoredFiles.map(f => f.path);
    const added = newFiles.filter(f => !monitoredFiles.includes(f));
    const removed = monitoredFiles.filter(f => !newFiles.includes(f));
    
    if (added.length > 0) {
      watcher.add(added);
      console.log(chalk.blue(`Added ${added.length} files to watcher.`));
    }
    if (removed.length > 0) {
      watcher.unwatch(removed);
      console.log(chalk.blue(`Removed ${removed.length} files from watcher.`));
    }
    monitoredFiles = newFiles;
    config = newConfig;
  });
}

