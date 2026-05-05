import express from 'express';
import cors from 'cors';
import { simpleGit } from 'simple-git';
import path from 'path';
import fs from 'fs-extra';
import os from 'os';
import { decrypt } from './encryption.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function startApi(dataDir, port = 3001) {
  const app = express();
  const git = simpleGit(dataDir);
  const serverHealth = new Map();

  app.use(cors());
  app.use(express.json());

  app.post('/api/heartbeat', (req, res) => {
    const { serverName, drifted } = req.body;
    if (serverName) {
      serverHealth.set(serverName, { 
        lastSeen: Date.now(), 
        drifted: drifted || [] 
      });
      res.json({ status: 'ok' });
    } else {
      res.status(400).json({ error: 'serverName is required' });
    }
  });

  app.get('/api/health', (req, res) => {
    const health = {};
    const now = Date.now();
    const OFFLINE_THRESHOLD = 2 * 60 * 1000; // 2 minutes

    serverHealth.forEach((data, name) => {
      health[name] = {
        online: (now - data.lastSeen) < OFFLINE_THRESHOLD,
        lastSeen: data.lastSeen,
        drifted: data.drifted || []
      };
    });
    res.json(health);
  });

  app.get('/api/security', async (req, res) => {
    try {
      const { server, file } = req.query;
      if (!server || !file) {
        return res.status(400).json({ error: 'server and file are required' });
      }

      const relPath = file.startsWith('/') ? file.substring(1) : file;
      const filePath = path.join(dataDir, server, relPath);

      if (!await fs.pathExists(filePath)) {
        return res.status(404).json({ error: 'File not found' });
      }

      // 1. Get Decrypted Content
      const serverConfigPath = path.join(dataDir, server, '.sentinel-config.json');
      let isEncrypted = false;
      if (await fs.pathExists(serverConfigPath)) {
        const serverConfig = await fs.readJson(serverConfigPath);
        const fileMetadata = serverConfig.monitoredFiles.find(m => {
          const mRel = (typeof m === 'string' ? m : m.path).replace(/^(\w:)?[\/\\]/, '').replace(/\\/g, '/');
          const requestRel = relPath.replace(/\\/g, '/');
          return requestRel === mRel;
        });
        isEncrypted = fileMetadata?.encrypted || false;
      }

      let content = await fs.readFile(filePath, 'utf8');
      if (isEncrypted) {
        const masterKey = process.env.SENTINEL_MASTER_KEY;
        if (masterKey) {
          try {
            content = decrypt(content, masterKey);
          } catch (err) {}
        }
      }

      // 2. Scan content for secrets (temporary file approach since scanForSecrets takes path)
      const tempPath = path.join(os.tmpdir(), `sentinel-scan-${Date.now()}.tmp`);
      await fs.writeFile(tempPath, content);
      const { scanForSecrets } = await import('./security.js');
      const secrets = await scanForSecrets(tempPath);
      await fs.remove(tempPath);

      res.json({ secrets });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/content', async (req, res) => {
    try {
      const { server, file } = req.query;
      if (!server || !file) {
        return res.status(400).json({ error: 'server and file are required' });
      }

      const relPath = file.startsWith('/') ? file.substring(1) : file;
      const filePath = path.join(dataDir, server, relPath);

      if (!await fs.pathExists(filePath)) {
        return res.status(404).json({ error: 'File not found' });
      }

      // Check encryption status from server config
      const serverConfigPath = path.join(dataDir, server, '.sentinel-config.json');
      let isEncrypted = false;
      if (await fs.pathExists(serverConfigPath)) {
        const serverConfig = await fs.readJson(serverConfigPath);
        const fileMetadata = serverConfig.monitoredFiles.find(m => {
          const mRel = (typeof m === 'string' ? m : m.path).replace(/^(\w:)?[\/\\]/, '').replace(/\\/g, '/');
          const requestRel = relPath.replace(/\\/g, '/');
          return requestRel === mRel;
        });
        isEncrypted = fileMetadata?.encrypted || false;
      }

      let content = await fs.readFile(filePath, 'utf8');

      if (isEncrypted) {
        const masterKey = process.env.SENTINEL_MASTER_KEY;
        if (!masterKey) {
          return res.status(400).json({ error: 'SENTINEL_MASTER_KEY missing' });
        }
        try {
          content = decrypt(content, masterKey);
        } catch (err) {
          return res.status(500).json({ error: 'Decryption failed' });
        }
      }

      res.json({ content });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/rollback', async (req, res) => {
    try {
      const { server, file, commitHash } = req.body;
      if (!server || !file || !commitHash) {
        return res.status(400).json({ error: 'server, file, and commitHash are required' });
      }

      // 1. Verify it's the local server
      const localServer = os.hostname();
      const localPtrPath = path.join(dataDir, '.local-server');
      let confirmedLocal = localServer;
      if (await fs.pathExists(localPtrPath)) {
        confirmedLocal = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }
      
      if (server !== confirmedLocal) {
        return res.status(400).json({ error: 'Rollback only supported for the local dashboard server.' });
      }

      // 2. Identify the file path in repo
      const relPath = file.startsWith('/') ? file.substring(1) : file;
      const repoPath = `${server}/${relPath.replace(/\\/g, '/')}`;

      // 3. Fetch content at commit
      let content;
      try {
        content = await git.show([`${commitHash}:${repoPath}`]);
      } catch (err) {
        return res.status(404).json({ error: 'Commit or file version not found' });
      }

      // 4. Check encryption status
      const serverConfigPath = path.join(dataDir, server, '.sentinel-config.json');
      let liveFilePath = null; 

      if (await fs.pathExists(serverConfigPath)) {
        const serverConfig = await fs.readJson(serverConfigPath);
        const fileMetadata = serverConfig.monitoredFiles.find(m => {
          const mRel = (typeof m === 'string' ? m : m.path).replace(/^(\w:)?[\/\\]/, '').replace(/\\/g, '/');
          const requestRel = relPath.replace(/\\/g, '/');
          return requestRel === mRel;
        });
        
        if (fileMetadata?.encrypted) {
          const masterKey = process.env.SENTINEL_MASTER_KEY;
          if (!masterKey) return res.status(400).json({ error: 'SENTINEL_MASTER_KEY missing' });
          try {
            content = decrypt(content, masterKey);
          } catch (err) {
            return res.status(500).json({ error: 'Decryption failed' });
          }
        }
        
        if (fileMetadata?.path) {
          liveFilePath = fileMetadata.path;
        }
      }

      if (!liveFilePath) {
        return res.status(400).json({ error: 'Could not resolve live file path' });
      }

      // 5. Write back to live file
      await fs.ensureDir(path.dirname(liveFilePath));
      await fs.writeFile(liveFilePath, content);

      // 6. Record the rollback in history
      const timestamp = new Date().toLocaleString();
      await git.add('.');
      await git.commit(`ROLLBACK [${path.basename(file)}] to version ${commitHash.substring(0, 7)} at ${timestamp}`);

      res.json({ message: `Successfully rolled back ${file} to version ${commitHash.substring(0, 7)}` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
    });

    app.get('/api/drift', async (req, res) => {
    try {
      const { server } = req.query;
      // We can only check drift if we are on the server that has the live files
      // But for simplicity in this distributed model, we'll try to check drift 
      // if the data exists locally.
      const { checkDrift } = await import('./watcher.js');
      const drifted = await checkDrift(dataDir);
      res.json(drifted);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
    });

    app.get('/api/history', async (req, res) => {    try {
      const { server, file } = req.query;
      let options = [];
      if (server) {
        let filterPath = `${server}/`;
        if (file) {
          const relativeFile = file.startsWith('/') ? file.substring(1) : file;
          filterPath = `${server}/${relativeFile}`;
        }
        options = [ '--', filterPath ];
      }
      
      const log = await git.log(options);
      console.log(`History fetch for server: ${server}, file: ${file} -> Found ${log.all.length} commits`);
      res.json(log.all);
    } catch (err) {
      if (err.message.includes('does not have any commits yet') || err.message.includes('fatal: your current branch')) {
        res.json([]);
      } else {
        res.status(500).json({ error: err.message });
      }
    }
  });

  app.get('/api/diff/:commitHash', async (req, res) => {
    try {
      const { commitHash } = req.params;
      const diff = await git.show([commitHash]);
      res.json({ diff });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/servers', async (req, res) => {
    try {
      if (!await fs.pathExists(dataDir)) {
        return res.json([]);
      }
      const entries = await fs.readdir(dataDir, { withFileTypes: true });
      const servers = entries
        .filter(e => e.isDirectory() && !e.name.startsWith('.'))
        .map(e => e.name);
      res.json(servers);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/files', async (req, res) => {
    try {
      const { server } = req.query;
      if (server) {
        const serverPath = path.join(dataDir, server);
        if (!await fs.pathExists(serverPath)) {
          return res.json([]);
        }
        
        // Check if we have a config for this server to get metadata
        const serverConfigPath = path.join(serverPath, '.sentinel-config.json');
        let serverConfig = { monitoredFiles: [] };
        if (await fs.pathExists(serverConfigPath)) {
          serverConfig = await fs.readJson(serverConfigPath);
        } else {
          // Fallback to root config if server-specific doesn't exist yet
          const rootConfigPath = path.join(dataDir, '.sentinel-config.json');
          if (await fs.pathExists(rootConfigPath)) {
            const rootConfig = await fs.readJson(rootConfigPath);
            if (rootConfig.serverName === server) {
              serverConfig = rootConfig;
            }
          }
        }

        const getFiles = async (dir) => {
          const subdirs = await fs.readdir(dir, { withFileTypes: true });
          const files = await Promise.all(subdirs.map((subdir) => {
            const res = path.resolve(dir, subdir.name);
            return subdir.isDirectory() ? getFiles(res) : res;
          }));
          return files.flat();
        };

        const allFiles = await getFiles(serverPath);
        const results = allFiles
          .filter(f => !f.endsWith('.sentinel-config.json'))
          .map(f => {
            const rel = path.relative(serverPath, f);
            const displayPath = '/' + rel.replace(/\\/g, '/');
            const metadata = serverConfig.monitoredFiles.find(m => {
              const mRel = (typeof m === 'string' ? m : m.path).replace(/^(\w:)?[\/\\]/, '').replace(/\\/g, '/');
              return rel.replace(/\\/g, '/') === mRel;
            });

            return {
              path: displayPath,
              group: metadata?.group || 'other',
              encrypted: metadata?.encrypted || false
            };
          });
        res.json(results);
      } else {
        res.json([]);
      }
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/config/add', async (req, res) => {
    try {
      const { filePath, group, encrypt: forceEncrypt } = req.body;
      if (!filePath || !group) {
        return res.status(400).json({ error: 'filePath and group are required' });
      }

      // 1. Verify Local Server
      const localServer = os.hostname();
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = localServer;
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        return res.status(400).json({ error: `Server directory for ${serverName} not initialized.` });
      }

      const absoluteFilePath = path.resolve(filePath);
      if (!await fs.pathExists(absoluteFilePath)) {
        return res.status(404).json({ error: `File not found: ${absoluteFilePath}` });
      }

      const config = await fs.readJson(configPath);
      if (config.monitoredFiles.find(f => f.path === absoluteFilePath)) {
        return res.status(400).json({ error: 'File is already being monitored.' });
      }

      // 2. Encryption logic
      let shouldEncrypt = forceEncrypt === true;
      if (group === 'ssh' || group === 'env') shouldEncrypt = true;

      const masterKey = process.env.SENTINEL_MASTER_KEY;
      if (shouldEncrypt && !masterKey) {
        return res.status(400).json({ error: 'SENTINEL_MASTER_KEY is required for encryption.' });
      }

      // 3. Security Scan
      const { scanForSecrets } = await import('./security.js');
      const secrets = await scanForSecrets(absoluteFilePath);

      // 4. Sync to data dir
      const relativePath = absoluteFilePath.replace(/^(\w:)?[\/\\]/, '');
      const targetPath = path.join(serverDir, relativePath);
      await fs.ensureDir(path.dirname(targetPath));

      if (shouldEncrypt) {
        const { encrypt } = await import('./encryption.js');
        const content = await fs.readFile(absoluteFilePath, 'utf8');
        const encryptedContent = encrypt(content, masterKey);
        await fs.writeFile(targetPath, encryptedContent);
      } else {
        await fs.copy(absoluteFilePath, targetPath);
      }

      // 5. Update config
      config.monitoredFiles.push({
        path: absoluteFilePath,
        group: group,
        encrypted: shouldEncrypt
      });
      await fs.writeJson(configPath, config, { spaces: 2 });

      // 6. Commit changes
      await git.add('.');
      await git.commit(`Add [${path.basename(absoluteFilePath)}] via UI to group [${group}]`);

      res.json({ 
        message: `Successfully added ${absoluteFilePath}`,
        secrets: secrets.length > 0 ? secrets : null
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/config/remove', async (req, res) => {
    try {
      const { filePath } = req.body;
      if (!filePath) {
        return res.status(400).json({ error: 'filePath is required' });
      }

      // 1. Verify Local Server
      const localServer = os.hostname();
      const localPtrPath = path.join(dataDir, '.local-server');
      let serverName = localServer;
      if (await fs.pathExists(localPtrPath)) {
        serverName = (await fs.readFile(localPtrPath, 'utf8')).trim();
      }

      const serverDir = path.join(dataDir, serverName);
      const configPath = path.join(serverDir, '.sentinel-config.json');
      
      if (!await fs.pathExists(configPath)) {
        return res.status(400).json({ error: `Server directory for ${serverName} not initialized.` });
      }

      const config = await fs.readJson(configPath);
      const absoluteFilePath = path.resolve(filePath);
      const fileIndex = config.monitoredFiles.findIndex(f => f.path === absoluteFilePath);

      if (fileIndex === -1) {
        return res.status(404).json({ error: 'File is not currently being monitored.' });
      }

      const removedFile = config.monitoredFiles[fileIndex];

      // 2. Remove from config
      config.monitoredFiles.splice(fileIndex, 1);
      await fs.writeJson(configPath, config, { spaces: 2 });

      // 3. Remove from repository backup (data directory)
      const relativePath = absoluteFilePath.replace(/^(\w:)?[\/\\]/, '');
      const repoPath = path.join(serverDir, relativePath);
      if (await fs.pathExists(repoPath)) {
        await fs.remove(repoPath);
      }

      // 4. Commit changes to Git
      await git.add('.');
      await git.commit(`Stop monitoring [${path.basename(absoluteFilePath)}] via UI`);

      res.json({ message: `Successfully stopped monitoring ${absoluteFilePath}. The live file on disk was NOT deleted.` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/config', async (req, res) => {
    try {
      const configPath = path.join(dataDir, '.sentinel-config.json');
      if (await fs.pathExists(configPath)) {
        const config = await fs.readJson(configPath);
        res.json(config);
      } else {
        res.json({});
      }
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/refresh', async (req, res) => {
    try {
      const remotes = await git.getRemotes();
      if (remotes.length > 0) {
        await git.pull();
        res.json({ message: 'Pulled latest changes from remote.' });
      } else {
        res.json({ message: 'No remote configured. Local data refreshed.' });
      }
    } catch (err) {
      // If pull fails (e.g. no upstream branch), we still want the UI to refresh local data
      res.status(200).json({ warning: `Git pull failed: ${err.message}. Showing local data.` });
    }
  });

  // Serve static frontend files from dashboard/dist
  const distPath = path.resolve(__dirname, '../dashboard/dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    
    // Catch-all middleware for client-side routing (Express 5 compatible)
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
    
    console.log(`Serving Dashboard from: ${distPath}`);
  } else {
    console.warn(`Dashboard build not found at ${distPath}. Run "npm run dashboard:build" first.`);
  }

  app.listen(port, () => {
    console.log(`API Service running at http://localhost:${port}`);
  });
}
