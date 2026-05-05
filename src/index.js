#!/usr/bin/env node
import { Command } from 'commander';
import { simpleGit } from 'simple-git';
import path from 'path';
import os from 'os';
import fs from 'fs-extra';
import chalk from 'chalk';
import { createInterface } from 'readline';
import { startWatcher, checkDrift } from './watcher.js';
import { startApi } from './api.js';
import { scanForSecrets } from './security.js';
import { encrypt, decrypt } from './encryption.js';

const program = new Command();
const DEFAULT_DATA_DIR = process.env.SENTINEL_DATA_DIR || path.join(process.cwd(), 'data');
const MASTER_KEY = process.env.SENTINEL_MASTER_KEY;

const GROUPS = ['nginx', 'env', 'pm2', 'script', 'ssh', 'other'];

program
  .name('config-sentinel')
  .description('Configuration Versioning & Backup Tool')
  .version('1.0.0');

program
  .command('init')
  .description('Initialize the local Git repository for configuration tracking')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .option('-s, --server <name>', 'Server identifier', os.hostname())
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    try {
      await fs.ensureDir(dataDir);
      const git = simpleGit(dataDir);
      const isRepo = await git.checkIsRepo();
      if (!isRepo) {
        await git.init();
        console.log(chalk.green(`Initialized empty Git repository in ${dataDir}`));
      } else {
        console.log(chalk.yellow(`Git repository already exists in ${dataDir}`));
      }
      
      const serverDir = path.join(dataDir, options.server);
      await fs.ensureDir(serverDir);
      
      // Store local context pointer
      await fs.writeFile(path.join(dataDir, '.local-server'), options.server);
      
      const configPath = path.join(serverDir, '.sentinel-config.json');
      let config = { serverName: options.server, monitoredFiles: [] };
      if (await fs.pathExists(configPath)) {
        config = { ...await fs.readJson(configPath), ...config };
      }
      await fs.writeJson(configPath, config, { spaces: 2 });
      
      console.log(chalk.green(`Configuration initialized for server: ${options.server}`));
    } catch (err) {
      console.error(chalk.red(`Error during initialization: ${err.message}`));
    }
  });

program
  .command('add <filePath>')
  .description('Add a file to be monitored')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .option('-g, --group <name>', `Group category (${GROUPS.join(', ')})`, 'other')
  .option('-e, --encrypt', 'Encrypt the file content', false)
  .action(async (filePath, options) => {
    const dataDir = path.resolve(options.dir);
    const absoluteFilePath = path.resolve(filePath);
    
    if (!await fs.pathExists(absoluteFilePath)) {
      console.error(chalk.red(`File does not exist: ${absoluteFilePath}`));
      return;
    }

    let shouldEncrypt = options.encrypt;
    if (options.group === 'ssh' || options.group === 'env') {
      if (!shouldEncrypt) {
        console.log(chalk.yellow(`Note: Automatically enabling encryption for [${options.group}] group.`));
        shouldEncrypt = true;
      }
    }

    if (shouldEncrypt && !MASTER_KEY) {
      console.error(chalk.red('SENTINEL_MASTER_KEY environment variable is required for encryption.'));
      return;
    }

    try {
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = os.hostname();
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        console.error(chalk.red(`Server directory for ${serverName} not initialized. Run "init" first.`));
        return;
      }

      const config = await fs.readJson(configPath);
      
      // Migrate legacy monitoredFiles if necessary
      if (config.monitoredFiles.length > 0 && typeof config.monitoredFiles[0] === 'string') {
        config.monitoredFiles = config.monitoredFiles.map(path => ({ path, group: 'other', encrypted: false }));
      }

      if (config.monitoredFiles.find(f => f.path === absoluteFilePath)) {
        console.log(chalk.yellow(`File is already being monitored: ${absoluteFilePath}`));
        return;
      }

      const relativePath = absoluteFilePath.replace(/^(\w:)?[\/\\]/, '');
      const targetPath = path.join(serverDir, relativePath);

      // Security Scan
      const secrets = await scanForSecrets(absoluteFilePath);
      if (secrets.length > 0) {
        console.log(chalk.red('⚠ Potential secrets detected!'));
        secrets.forEach(s => console.log(chalk.red(`  - Line ${s.line}: Pattern ${s.pattern}`)));
        console.log(chalk.yellow('Please remove secrets or use .gitignore to exclude sensitive parts.'));
      }

      await fs.ensureDir(path.dirname(targetPath));
      
      if (shouldEncrypt) {
        const content = await fs.readFile(absoluteFilePath, 'utf8');
        const encryptedContent = encrypt(content, MASTER_KEY);
        await fs.writeFile(targetPath, encryptedContent);
        console.log(chalk.green(`File encrypted and stored.`));
      } else {
        await fs.copy(absoluteFilePath, targetPath);
      }
      
      config.monitoredFiles.push({
        path: absoluteFilePath,
        group: options.group,
        encrypted: shouldEncrypt || false
      });
      await fs.writeJson(configPath, config, { spaces: 2 });

      console.log(chalk.green(`Added ${absoluteFilePath} to [${options.group}] group for server ${serverName}.`));
      console.log(chalk.blue(`Copied to ${targetPath}`));
    } catch (err) {
      console.error(chalk.red(`Error adding file: ${err.message}`));
    }
  });

program
  .command('list')
  .description('List all monitored files grouped by category')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    try {
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = os.hostname();
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        console.log(chalk.yellow(`No configuration found for server: ${serverName}`));
        return;
      }

      const config = await fs.readJson(configPath);
      if (!config.monitoredFiles || config.monitoredFiles.length === 0) {
        console.log(chalk.yellow('No files are currently being monitored.'));
        return;
      }

      console.log(chalk.bold(`\nMonitored files for server: ${chalk.cyan(serverName)}`));
      
      const allGroups = [...new Set(config.monitoredFiles.map(f => f.group || 'other'))];
      const sortedGroups = allGroups.sort((a, b) => {
        if (a === 'other') return 1;
        if (b === 'other') return -1;
        return a.localeCompare(b);
      });

      const grouped = sortedGroups.reduce((acc, group) => {
        acc[group] = config.monitoredFiles.filter(f => (f.group || 'other') === group);
        return acc;
      }, {});

      sortedGroups.forEach(group => {
        if (grouped[group].length > 0) {
          console.log(`\n${chalk.magenta.bold(group.toUpperCase())}`);
          grouped[group].forEach(file => {
            const encryptionStatus = file.encrypted ? chalk.red(' (Encrypted)') : '';
            console.log(`  - ${file.path}${encryptionStatus}`);
          });
        }
      });
      console.log('');
    } catch (err) {
      console.error(chalk.red(`Error listing files: ${err.message}`));
    }
  });

program
  .command('update <filePath>')
  .description('Update the group or encryption status of a monitored file')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .option('-g, --group <name>', `New group category (${GROUPS.join(', ')})`)
  .option('-e, --encrypt <boolean>', 'Set encryption status (true/false)')
  .action(async (filePath, options) => {
    const dataDir = path.resolve(options.dir);
    const absoluteFilePath = path.resolve(filePath);
    
    try {
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = os.hostname();
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        console.error(chalk.red(`Server directory for ${serverName} not initialized.`));
        return;
      }

      const config = await fs.readJson(configPath);
      const fileIndex = config.monitoredFiles.findIndex(f => f.path === absoluteFilePath);

      if (fileIndex === -1) {
        console.error(chalk.red(`File is not currently being monitored: ${absoluteFilePath}`));
        return;
      }

      const fileObj = config.monitoredFiles[fileIndex];
      let changed = false;

      if (options.group && GROUPS.includes(options.group)) {
        fileObj.group = options.group;
        changed = true;
        console.log(chalk.green(`Updated group to [${options.group}]`));
      }

      if (options.encrypt !== undefined) {
        const shouldEncrypt = options.encrypt === 'true';
        if (fileObj.encrypted !== shouldEncrypt) {
          if (shouldEncrypt && !MASTER_KEY) {
            console.error(chalk.red('SENTINEL_MASTER_KEY environment variable is required for encryption.'));
            return;
          }
          fileObj.encrypted = shouldEncrypt;
          changed = true;
          
          // Re-sync to data dir with new encryption status
          const relativePath = absoluteFilePath.replace(/^(\w:)?[\/\\]/, '');
          const targetPath = path.join(serverDir, relativePath);
          
          if (shouldEncrypt) {
            const content = await fs.readFile(absoluteFilePath, 'utf8');
            const encryptedContent = encrypt(content, MASTER_KEY);
            await fs.writeFile(targetPath, encryptedContent);
            console.log(chalk.green(`File encrypted and stored.`));
          } else {
            await fs.copy(absoluteFilePath, targetPath);
            console.log(chalk.green(`File decrypted and stored.`));
          }
        }
      }

      if (changed) {
        await fs.writeJson(configPath, config, { spaces: 2 });
        console.log(chalk.green(`Configuration updated for ${absoluteFilePath}`));
      } else {
        console.log(chalk.yellow('No changes specified.'));
      }
    } catch (err) {
      console.error(chalk.red(`Error updating file: ${err.message}`));
    }
  });

program
  .command('dashboard-url <url>')
  .description('Set the dashboard API URL for heartbeats and health monitoring')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (url, options) => {
    const dataDir = path.resolve(options.dir);
    try {
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = os.hostname();
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        console.error(chalk.red(`Server directory for ${serverName} not initialized.`));
        return;
      }

      const config = await fs.readJson(configPath);
      config.dashboardUrl = url;
      await fs.writeJson(configPath, config, { spaces: 2 });
      console.log(chalk.green(`Dashboard URL set to: ${url}`));
    } catch (err) {
      console.error(chalk.red(`Error setting dashboard URL: ${err.message}`));
    }
  });

program
  .command('drift')
  .description('Check for configuration drift between live files and the repository')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    try {
      const drifted = await checkDrift(dataDir);
      if (drifted.length === 0) {
        console.log(chalk.green('No drift detected. All files match the repository.'));
      } else {
        console.log(chalk.red(`\nDrift detected in ${drifted.length} file(s):`));
        drifted.forEach(f => {
          console.log(chalk.yellow(`  - ${f}`));
        });
        console.log(chalk.blue('\nUse "save" to update the repository or "restore" to revert live files.'));
      }
    } catch (err) {
      console.error(chalk.red(`Error checking drift: ${err.message}`));
    }
  });

program
  .command('remote <url>')
  .description('Configure the remote Git repository')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (url, options) => {
    const dataDir = path.resolve(options.dir);
    const git = simpleGit(dataDir);
    try {
      const remotes = await git.getRemotes();
      if (remotes.some(r => r.name === 'origin')) {
        await git.remote(['set-url', 'origin', url]);
        console.log(chalk.green(`Remote "origin" updated to ${url}`));
      } else {
        await git.addRemote('origin', url);
        console.log(chalk.green(`Remote "origin" added: ${url}`));
      }
    } catch (err) {
      console.error(chalk.red(`Error configuring remote: ${err.message}`));
    }
  });

program
  .command('save')
  .description('Save changes and commit to Git')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    const git = simpleGit(dataDir);

    try {
      const configPath = path.join(dataDir, '.sentinel-config.json');
      if (!await fs.pathExists(configPath)) {
        console.error(chalk.red('Data directory not initialized. Run "init" first.'));
        return;
      }

      const config = await fs.readJson(configPath);
      // Migrate legacy monitoredFiles if necessary
      if (config.monitoredFiles.length > 0 && typeof config.monitoredFiles[0] === 'string') {
        config.monitoredFiles = config.monitoredFiles.map(path => ({ path, group: 'other', encrypted: false }));
        await fs.writeJson(configPath, config, { spaces: 2 });
      }

      const serverName = config.serverName || os.hostname();
      
      // Update files from their original locations
      for (const fileObj of config.monitoredFiles) {
        const file = fileObj.path;
        const relativePath = file.replace(/^(\w:)?[\/\\]/, '');
        const targetPath = path.join(dataDir, serverName, relativePath);
        if (await fs.pathExists(file)) {
          // Security Scan before copy
          const secrets = await scanForSecrets(file);
          if (secrets.length > 0) {
            console.log(chalk.red(`⚠ Potential secrets detected in ${file}!`));
          }
          
          if (fileObj.encrypted) {
            if (!MASTER_KEY) {
              console.error(chalk.red(`Cannot update encrypted file ${file} without SENTINEL_MASTER_KEY.`));
              continue;
            }
            const content = await fs.readFile(file, 'utf8');
            const encryptedContent = encrypt(content, MASTER_KEY);
            await fs.writeFile(targetPath, encryptedContent);
          } else {
            await fs.copy(file, targetPath);
          }
        }
      }

      const status = await git.status();
      if (status.isClean()) {
        console.log(chalk.yellow('No changes detected.'));
        return;
      }

      const rl = createInterface({
        input: process.stdin,
        output: process.stdout
      });

      rl.question(chalk.cyan('Reason for Change: '), async (reason) => {
        if (!reason) {
          console.log(chalk.red('Reason is required to save changes.'));
          rl.close();
          return;
        }

        try {
          await git.add('.');
          await git.commit(reason);
          console.log(chalk.green('Changes saved and committed.'));
          
          // Step 1.4: Pushes the commit to a configured remote private Git repository
          // For now, we'll just log that it would push if remote was configured
          const remotes = await git.getRemotes();
          if (remotes.length > 0) {
            await git.push();
            console.log(chalk.green('Changes pushed to remote.'));
          } else {
            console.log(chalk.blue('No remote configured. Skipping push.'));
          }
        } catch (err) {
          console.error(chalk.red(`Error during save: ${err.message}`));
        } finally {
          rl.close();
        }
      });
    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
    }
  });

program
  .command('watch')
  .description('Start the configuration monitoring service')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    await startWatcher(dataDir);
  });

program
  .command('dashboard')
  .description('Start the management dashboard API')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .option('-p, --port <number>', 'Port to run the API on', '3001')
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    startApi(dataDir, parseInt(options.port));
  });

program
  .command('restore')
  .description('Restore monitored files to their original locations')
  .option('-d, --dir <path>', 'Data directory path', DEFAULT_DATA_DIR)
  .option('--force', 'Overwrite existing files without asking', false)
  .option('--validate <command>', 'Validation command to run (e.g., "nginx -t")')
  .action(async (options) => {
    const dataDir = path.resolve(options.dir);
    try {
      const configPath = path.join(dataDir, '.sentinel-config.json');
      if (!await fs.pathExists(configPath)) {
        console.error(chalk.red('Data directory not initialized. Nothing to restore.'));
        return;
      }

      const config = await fs.readJson(configPath);
      // Migrate legacy monitoredFiles if necessary
      if (config.monitoredFiles.length > 0 && typeof config.monitoredFiles[0] === 'string') {
        config.monitoredFiles = config.monitoredFiles.map(path => ({ path, group: 'other', encrypted: false }));
        await fs.writeJson(configPath, config, { spaces: 2 });
      }

      const serverName = config.serverName || os.hostname();

      for (const fileObj of config.monitoredFiles) {
        const file = fileObj.path;
        const relativePath = file.replace(/^(\w:)?[\/\\]/, '');
        const sourcePath = path.join(dataDir, serverName, relativePath);
        
        if (!await fs.pathExists(sourcePath)) {
          console.log(chalk.yellow(`Source file not found in repository: ${sourcePath}`));
          continue;
        }

        if (await fs.pathExists(file) && !options.force) {
          console.log(chalk.yellow(`File already exists at ${file}. Use --force to overwrite.`));
          continue;
        }

        await fs.ensureDir(path.dirname(file));
        
        if (fileObj.encrypted) {
          if (!MASTER_KEY) {
            console.error(chalk.red(`Cannot restore encrypted file ${file} without SENTINEL_MASTER_KEY.`));
            continue;
          }
          const encryptedContent = await fs.readFile(sourcePath, 'utf8');
          const decryptedContent = decrypt(encryptedContent, MASTER_KEY);
          await fs.writeFile(file, decryptedContent);
        } else {
          await fs.copy(sourcePath, file);
        }
        console.log(chalk.green(`Restored ${file}`));
      }

      if (options.validate) {
        // Run validation command
        const { execSync } = await import('child_process');
        try {
          execSync(options.validate, { stdio: 'inherit' });
          console.log(chalk.green('Validation successful.'));
        } catch (err) {
          console.error(chalk.red(`Validation failed: ${err.message}`));
        }
      }
    } catch (err) {
      console.error(chalk.red(`Error during restore: ${err.message}`));
    }
  });

program.parse();
