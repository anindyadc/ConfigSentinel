import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import ReactDiffViewer from 'react-diff-viewer-continued';
import { Clock, FileText, ChevronRight, Activity, Server, Shield, Sun, Moon, Lock, Settings, Code, Terminal, Key, Package, RotateCw, Folder, FolderPlus, X, Plus, Trash2 } from 'lucide-react';

interface Commit {
  hash: string;
  date: string;
  message: string;
  author_name: string;
}

interface ConfigFile {
  path: string;
  group: string;
  encrypted: boolean;
}

interface ServerHealth {
  online: boolean;
  lastSeen: number;
  drifted: string[];
}

interface Secret {
  pattern: string;
  line: number;
  snippet: string;
}

const API_BASE = import.meta.env.DEV 
  ? 'http://localhost:3001/api' 
  : '/api';

const GROUP_CONFIG: Record<string, { icon: any, label: string, color: string }> = {
  nginx: { icon: Settings, label: 'Nginx Configs', color: 'text-emerald-500' },
  env: { icon: Lock, label: 'Environment Files', color: 'text-amber-500' },
  pm2: { icon: Package, label: 'PM2 Ecosystem', color: 'text-blue-500' },
  script: { icon: Terminal, label: 'Custom Scripts', color: 'text-purple-500' },
  ssh: { icon: Key, label: 'SSH Keys', color: 'text-rose-500' },
  other: { icon: FileText, label: 'Other Files', color: 'text-slate-500' }
};

const EmptyState = ({ message }: { message: string }) => (
  <div className="h-full flex flex-col items-center justify-center text-slate-300 dark:text-slate-500">
    <ChevronRight size={48} className="mb-4 text-slate-200 dark:text-slate-800" />
    <p>{message}</p>
  </div>
);

const diffStyles = () => ({
  variables: {
    dark: {
      diffViewerBackground: '#020617',
      diffViewerColor: '#cbd5e1',
      addedBackground: '#064e3b',
      addedColor: '#6ee7b7',
      removedBackground: '#7f1d1d',
      removedColor: '#fca5a5',
      wordAddedBackground: '#065f46',
      wordRemovedBackground: '#991b1b',
      addedGutterBackground: '#064e3b',
      removedGutterBackground: '#7f1d1d',
      gutterColor: '#475569',
      codeFoldGutterBackground: '#1e293b',
      codeFoldBackground: '#0f172a',
      emptyLineBackground: '#020617',
      lineNumberColor: '#475569',
      diffViewerTitleBackground: '#0f172a',
      diffViewerTitleColor: '#94a3b8',
    },
    light: {
      diffViewerBackground: '#ffffff',
      diffViewerColor: '#334155',
      addedBackground: '#ecfdf5',
      addedColor: '#047857',
      removedBackground: '#fef2f2',
      removedColor: '#b91c1c',
      wordAddedBackground: '#d1fae5',
      wordRemovedBackground: '#fee2e2',
      addedGutterBackground: '#ecfdf5',
      removedGutterBackground: '#fef2f2',
      gutterColor: '#94a3b8',
      codeFoldGutterBackground: '#f1f5f9',
      codeFoldBackground: '#f8fafc',
      emptyLineBackground: '#ffffff',
      lineNumberColor: '#64748b',
      diffViewerTitleBackground: '#f8fafc',
      diffViewerTitleColor: '#475569',
    }
  }
});

function App() {
  const [history, setHistory] = useState<Commit[]>([]);
  const [files, setFiles] = useState<ConfigFile[]>([]);
  const [servers, setServers] = useState<string[]>([]);
  const [serverHealth, setServerHealth] = useState<Record<string, ServerHealth>>({});
  const [selectedServer, setSelectedServer] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [currentHost, setCurrentHost] = useState<string>('');
  const [selectedCommit, setSelectedCommit] = useState<string | null>(null);
  const [diff, setDiff] = useState<string>('');
  const [viewMode, setViewMode] = useState<'history' | 'compare'>('history');
  const [compareTargetServer, setCompareTargetServer] = useState<string>('');
  const [sourceContent, setSourceContent] = useState<string>('');
  const [targetContent, setTargetContent] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [securityReport, setSecurityReport] = useState<Secret[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [newEncrypt, setNewEncrypt] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('sentinel-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    localStorage.setItem('sentinel-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    initialLoad();
    fetchHealth();
    const interval = setInterval(fetchHealth, 30000); // Poll health every 30s
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (selectedServer) {
      fetchServerData(selectedServer);
    }
  }, [selectedServer]);

  useEffect(() => {
    if (selectedServer) {
      fetchHistory(selectedServer, selectedFile);
      if (viewMode === 'compare' && selectedFile) {
        fetchCompareData();
      }
    }
  }, [selectedFile, viewMode]);

  useEffect(() => {
    if (viewMode === 'compare' && compareTargetServer && selectedFile) {
      fetchCompareData();
    }
  }, [compareTargetServer]);

  const initialLoad = async () => {
    try {
      const [configRes, serversRes] = await Promise.all([
        axios.get(`${API_BASE}/config`),
        axios.get(`${API_BASE}/servers`)
      ]);
      const host = configRes.data.serverName || 'Unknown Server';
      setCurrentHost(host);
      
      const serverList = serversRes.data;
      if (!serverList.includes(host)) {
        serverList.push(host);
      }
      setServers(serverList);
      setSelectedServer(host);
      setLoading(false);
    } catch (err) {
      console.error('Error in initial load:', err);
      setLoading(false);
    }
  };

  const fetchCompareData = async () => {
    if (!selectedServer || !selectedFile) return;
    try {
      const sourceRes = await axios.get(`${API_BASE}/content?server=${selectedServer}&file=${encodeURIComponent(selectedFile)}`);
      setSourceContent(sourceRes.data.content);

      if (compareTargetServer) {
        try {
          const targetRes = await axios.get(`${API_BASE}/content?server=${compareTargetServer}&file=${encodeURIComponent(selectedFile)}`);
          setTargetContent(targetRes.data.content);
        } catch (err) {
          setTargetContent('// File not found on target server');
        }
      } else {
        setTargetContent('');
      }
    } catch (err) {
      console.error('Error fetching compare data:', err);
    }
  };

  const fetchHealth = async () => {
    try {
      const res = await axios.get(`${API_BASE}/health`);
      setServerHealth(res.data);
    } catch (err) {
      console.error('Error fetching health:', err);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await axios.post(`${API_BASE}/refresh`);
      const serversRes = await axios.get(`${API_BASE}/servers`);
      setServers(serversRes.data);
      await fetchServerData(selectedServer);
    } catch (err) {
      console.error('Refresh failed:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const fetchServerData = async (server: string) => {
    try {
      const filesRes = await axios.get(`${API_BASE}/files?server=${server}`);
      setFiles(filesRes.data);
      setSelectedFile(null);
      await fetchHistory(server, null);
    } catch (err) {
      console.error('Error fetching server data:', err);
    }
  };

  const fetchHistory = async (server: string, file: string | null) => {
    try {
      const url = file 
        ? `${API_BASE}/history?server=${server}&file=${encodeURIComponent(file)}`
        : `${API_BASE}/history?server=${server}`;
      const res = await axios.get(url);
      setHistory(res.data);
      setSelectedCommit(null);
      setDiff('');

      // Fetch security report if a file is selected
      if (file) {
        try {
          const secRes = await axios.get(`${API_BASE}/security?server=${server}&file=${encodeURIComponent(file)}`);
          setSecurityReport(secRes.data.secrets || []);
        } catch (err) {
          setSecurityReport([]);
        }
      } else {
        setSecurityReport([]);
      }
    } catch (err) {
      console.error('Error fetching history:', err);
    }
  };

  const viewDiff = async (hash: string) => {
    try {
      const res = await axios.get(`${API_BASE}/diff/${hash}`);
      setDiff(res.data.diff);
      setSelectedCommit(hash);
    } catch (err) {
      console.error('Error fetching diff:', err);
    }
  };

  const handleRollback = async () => {
    if (!selectedCommit || !selectedServer || !selectedFile) return;
    
    if (!window.confirm(`Are you sure you want to rollback ${selectedFile} on ${selectedServer} to version ${selectedCommit.substring(0, 7)}?`)) {
      return;
    }

    try {
      const res = await axios.post(`${API_BASE}/rollback`, {
        server: selectedServer,
        file: selectedFile,
        commitHash: selectedCommit
      });
      alert(res.data.message);
      handleRefresh();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Rollback failed');
    }
  };

  const handleAddFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilePath || !newGroup) return;
    
    setIsSubmitting(true);
    try {
      const res = await axios.post(`${API_BASE}/config/add`, {
        filePath: newFilePath,
        group: newGroup.toLowerCase(),
        encrypt: newEncrypt
      });
      alert(res.data.message);
      if (res.data.secrets) {
        alert('Warning: Potential secrets detected in the added file. Check the security report.');
      }
      setShowAddModal(false);
      setNewFilePath('');
      setNewGroup('');
      setNewEncrypt(false);
      handleRefresh();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to add configuration');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveFile = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    if (!window.confirm(`Stop monitoring ${filePath}? This will remove it from the repository backup but will NOT delete the live file on disk.`)) {
      return;
    }

    try {
      const res = await axios.post(`${API_BASE}/config/remove`, { filePath });
      alert(res.data.message);
      if (selectedFile === filePath) setSelectedFile(null);
      handleRefresh();
    } catch (err: any) {
      alert(err.response?.data?.error || 'Failed to remove configuration');
    }
  };

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  const toggleFileFilter = (file: string) => {
    setSelectedFile(prev => prev === file ? null : file);
  };

  const groupedFiles = useMemo(() => {
    const groups: Record<string, ConfigFile[]> = {};
    files.forEach(file => {
      const g = file.group || 'other';
      if (!groups[g]) groups[g] = [];
      groups[g].push(file);
    });
    return groups;
  }, [files]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-white transition-colors duration-200">
        <Activity className="animate-spin mr-2" />
        Loading ConfigSentinel...
      </div>
    );
  }

  return (
    <div className={`flex h-screen font-sans transition-colors duration-200 ${theme === 'dark' ? 'bg-slate-950 text-slate-200' : 'bg-slate-50 text-slate-800'}`}>
      {/* Sidebar */}
      <div className="w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col transition-colors duration-200">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="text-purple-600 dark:text-purple-500" />
              <h1 className="font-bold text-lg tracking-tight dark:text-white">ConfigSentinel</h1>
            </div>
            <button 
              onClick={toggleTheme}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              {theme === 'dark' ? <Sun size={14} className="text-yellow-500" /> : <Moon size={14} className="text-slate-600" />}
            </button>
          </div>
          <div className="flex items-center gap-1.5 px-2 py-1 bg-slate-50 dark:bg-slate-800/50 rounded border border-slate-200 dark:border-slate-700/50 mt-2 overflow-hidden transition-colors duration-200">
            <Activity size={10} className="text-green-600 dark:text-green-500 shrink-0" />
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest truncate">Local: {currentHost}</span>
          </div>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-6">
          <section>
            <h2 className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-2">
              <Server size={14} /> Browse Servers
            </h2>
            <select 
              value={selectedServer}
              onChange={(e) => {
                setSelectedServer(e.target.value);
                setSelectedFile(null);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm rounded p-2 focus:outline-none focus:ring-1 focus:ring-purple-500 transition-colors duration-200 dark:text-slate-200"
            >
              {servers.map(s => (
                <option key={s} value={s}>{s === currentHost ? `${s} (Local)` : s}</option>
              ))}
            </select>
          </section>

          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <Code size={14} /> Configurations
              </h2>
              <div className="flex items-center gap-2">
                {selectedServer === currentHost && (
                  <button 
                    onClick={() => setShowAddModal(true)}
                    title="Add New Configuration"
                    className="p-1 rounded bg-purple-600 dark:bg-purple-500 text-white hover:bg-purple-700 transition-colors shadow-sm"
                  >
                    <Plus size={12} />
                  </button>
                )}
                {selectedFile && (
                  <button 
                    onClick={() => setSelectedFile(null)}
                    className="text-[10px] text-purple-600 dark:text-purple-400 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            
            <div className="space-y-6">
              {Object.entries(groupedFiles).map(([group, groupFiles]) => {
                const config = GROUP_CONFIG[group] || { 
                  icon: Folder, 
                  label: group.charAt(0).toUpperCase() + group.slice(1), 
                  color: 'text-slate-400' 
                };
                const Icon = config.icon;
                return (
                  <div key={group} className="space-y-2">
                    <h3 className={`text-[10px] font-bold uppercase tracking-tight flex items-center gap-1.5 px-1 ${config.color} opacity-80`}>
                      <Icon size={12} /> {config.label}
                    </h3>
                    <ul className="space-y-1">
                      {groupFiles.map((file) => {
                        const isDrifted = serverHealth[selectedServer]?.drifted?.includes(file.path);
                        return (
                          <li 
                            key={file.path} 
                            onClick={() => toggleFileFilter(file.path)}
                            className={`group text-xs py-1.5 px-2 rounded border cursor-pointer flex items-center gap-2 overflow-hidden transition-colors duration-200 ${
                              selectedFile === file.path 
                                ? 'bg-purple-100 dark:bg-purple-900/30 border-purple-300 dark:border-purple-700/50 text-purple-700 dark:text-purple-300' 
                                : 'bg-slate-100 dark:bg-slate-800/30 border-slate-200 dark:border-slate-700/30 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                            title={file.path}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {file.encrypted ? <Lock size={10} className="text-amber-500 shrink-0" /> : <FileText size={10} className="opacity-40 shrink-0" />}
                              <span className="truncate">{file.path.split('/').pop()}</span>
                            </div>
                            <div className="flex items-center gap-1">
                              {isDrifted && (
                                <div className="flex items-center" title="File has drifted from repository">
                                  <Activity size={10} className="text-rose-500 animate-pulse" />
                                </div>
                              )}
                              {selectedServer === currentHost && (
                                <button 
                                  onClick={(e) => handleRemoveFile(e, file.path)}
                                  title="Stop Monitoring"
                                  className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900/30 text-rose-500 opacity-0 group-hover:opacity-100 transition-all"
                                >
                                  <Trash2 size={10} />
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
              {files.length === 0 && <p className="text-xs text-slate-400 dark:text-slate-600 italic px-3">No configurations found</p>}
            </div>
          </section>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 flex items-center px-6 justify-between transition-colors duration-200">
          <div className="flex items-center gap-4">
            <span className="text-sm text-slate-500 dark:text-slate-400 font-medium flex items-center gap-2">
              Viewing: 
              <span className="flex items-center gap-1.5">
                <span className="text-purple-600 dark:text-purple-400 font-mono">{selectedServer}</span>
                {serverHealth[selectedServer] && (
                  <span 
                    className={`w-2 h-2 rounded-full ${serverHealth[selectedServer].online ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]'}`}
                    title={serverHealth[selectedServer].online ? 'Online' : `Offline (Last seen: ${new Date(serverHealth[selectedServer].lastSeen).toLocaleString()})`}
                  />
                )}
              </span>
              {selectedFile && (
                <>
                  <ChevronRight size={14} className="inline mx-2 opacity-50" />
                  <span className="text-slate-600 dark:text-slate-300 font-mono">{selectedFile.split('/').pop()}</span>
                </>
              )}
            </span>
          </div>

          {selectedFile && (
            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <button 
                onClick={() => setViewMode('history')}
                className={`px-3 py-1 text-xs rounded-md transition-all ${viewMode === 'history' ? 'bg-white dark:bg-slate-700 shadow-sm text-purple-600 dark:text-purple-400 font-bold' : 'text-slate-500'}`}
              >History</button>
              <button 
                onClick={() => setViewMode('compare')}
                className={`px-3 py-1 text-xs rounded-md transition-all ${viewMode === 'compare' ? 'bg-white dark:bg-slate-700 shadow-sm text-purple-600 dark:text-purple-400 font-bold' : 'text-slate-500'}`}
              >Compare</button>
            </div>
          )}

          <button 
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh Data"
            className={`p-2 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-900/20 border border-slate-200 dark:border-slate-700 text-purple-600 dark:text-purple-400 transition-all duration-200 flex items-center justify-center ${refreshing ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <RotateCw size={18} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </header>

        <main className="flex-1 overflow-hidden flex">
          {viewMode === 'history' ? (
            /* Commit List */
            <div className="w-1/3 border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 bg-white/50 dark:bg-slate-900/20 transition-colors duration-200">
              <h2 className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Clock size={14} /> Change History
              </h2>
              <div className="space-y-3">
                {history.map((commit) => (
                  <div 
                    key={commit.hash}
                    onClick={() => viewDiff(commit.hash)}
                    className={`p-3 rounded border cursor-pointer transition-all duration-200 ${
                      selectedCommit === commit.hash 
                        ? 'bg-purple-50 dark:bg-purple-900/20 border-purple-500/50 shadow-[0_0_15px_-5px_rgba(168,85,247,0.2)] dark:shadow-[0_0_15px_-5px_rgba(168,85,247,0.4)]' 
                        : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1 gap-2">
                      <span className="text-xs font-mono text-slate-500 shrink-0">{commit.hash.substring(0, 7)}</span>
                      <span className="text-[10px] text-slate-500 whitespace-nowrap">{new Date(commit.date).toLocaleString()}</span>
                    </div>
                    <p className={`text-sm font-medium line-clamp-2 ${selectedCommit === commit.hash ? 'text-purple-700 dark:text-slate-200' : 'text-slate-700 dark:text-slate-200'}`}>{commit.message}</p>
                  </div>
                ))}
                {history.length === 0 && (
                  <div className="text-center py-10 text-slate-400 dark:text-slate-600">
                    <Clock size={32} className="mx-auto mb-2 opacity-20" />
                    <p className="text-sm">No history for this server</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Compare Sidebar */
            <div className="w-1/3 border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 bg-white/50 dark:bg-slate-900/20 transition-colors duration-200">
              <h2 className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-4 flex items-center gap-2">
                <RotateCw size={14} /> Compare Servers
              </h2>
              <div className="space-y-4">
                <section>
                  <label className="text-[10px] font-bold text-slate-400 uppercase mb-2 block tracking-widest">Source Server</label>
                  <div className="p-3 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/50 rounded text-sm font-mono flex items-center gap-2 transition-colors">
                    <Server size={14} className="text-purple-500" /> {selectedServer}
                  </div>
                </section>
                <section>
                  <label className="text-[10px] font-bold text-slate-400 uppercase mb-2 block tracking-widest">Compare With</label>
                  <select 
                    value={compareTargetServer}
                    onChange={(e) => setCompareTargetServer(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm rounded p-3 focus:outline-none focus:ring-1 focus:ring-purple-500 transition-all duration-200 dark:text-slate-200"
                  >
                    <option value="">Select Target Server</option>
                    {servers.filter(s => s !== selectedServer).map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </section>
                <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30">
                  <p className="text-[10px] text-blue-600 dark:text-blue-400 leading-relaxed uppercase font-bold tracking-wider mb-1">Comparison Insight</p>
                  <p className="text-xs text-blue-700/70 dark:text-blue-300/60 leading-relaxed">
                    This view compares the <span className="font-bold">live state</span> of the file between two servers. Use it to ensure consistency across your cluster.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Diff View Area */}
          <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 transition-colors duration-200">
            {selectedFile && securityReport.length > 0 && (
              <div className="mb-6 p-4 rounded-lg bg-rose-50 dark:bg-rose-900/10 border border-rose-200 dark:border-rose-900/30 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <Shield size={16} className="text-rose-600 dark:text-rose-500" />
                  <h3 className="text-sm font-bold text-rose-700 dark:text-rose-400">Security Alert: Potential Secrets Detected</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {securityReport.map((sec, i) => (
                    <div key={i} className="text-xs p-2 bg-white dark:bg-rose-950/30 rounded border border-rose-100 dark:border-rose-900/50 flex flex-col gap-1">
                      <div className="flex justify-between items-center">
                        <span className="font-mono text-[10px] bg-rose-100 dark:bg-rose-900/50 px-1.5 py-0.5 rounded text-rose-700 dark:text-rose-300">Line {sec.line}</span>
                        <span className="text-rose-500/70 dark:text-rose-400/50 font-mono text-[9px] uppercase tracking-tighter">Pattern Match</span>
                      </div>
                      <p className="font-mono text-slate-600 dark:text-slate-300 break-all">{sec.snippet}***</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {viewMode === 'history' ? (
              selectedCommit ? (
                <div className="space-y-4">
                  <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800 shadow-sm">
                    <div className="flex items-center gap-3">
                      <Clock size={16} className="text-slate-400" />
                      <div>
                        <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Version Selection</p>
                        <p className="text-sm font-mono text-purple-600 dark:text-purple-400">{selectedCommit.substring(0, 7)}</p>
                      </div>
                    </div>
                    <button 
                      onClick={handleRollback}
                      disabled={selectedServer !== currentHost}
                      className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                        selectedServer === currentHost 
                        ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-lg shadow-rose-500/20' 
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                      }`}
                      title={selectedServer !== currentHost ? 'Rollback only supported for the local dashboard server' : 'Revert live file to this version'}
                    >
                      <RotateCw size={14} /> Rollback to this version
                    </button>
                  </div>
                  <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 shadow-lg">
                    <ReactDiffViewer
                      oldValue=""
                      newValue={diff}
                      splitView={false}
                      useDarkTheme={theme === 'dark'}
                      styles={diffStyles()}
                    />
                  </div>
                </div>
              ) : (
                <EmptyState message="Select a commit to view the diff" />
              )
            ) : (
              compareTargetServer ? (
                <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 shadow-lg">
                  <ReactDiffViewer
                    oldValue={targetContent}
                    newValue={sourceContent}
                    splitView={true}
                    leftTitle={`${compareTargetServer} (Target)`}
                    rightTitle={`${selectedServer} (Source)`}
                    useDarkTheme={theme === 'dark'}
                    styles={diffStyles()}
                  />
                </div>
              ) : (
                <EmptyState message="Select a server to compare with" />
              )
            )}
          </div>
        </main>
      </div>
      {/* Add Configuration Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg text-purple-600 dark:text-purple-400">
                  <FolderPlus size={20} />
                </div>
                <h3 className="font-bold dark:text-white">Add Configuration</h3>
              </div>
              <button 
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-slate-500"
              >
                <X size={18} />
              </button>
            </div>
            
            <form onSubmit={handleAddFile} className="p-6 space-y-5">
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                  <FileText size={12} /> Absolute File Path
                </label>
                <input 
                  type="text" 
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder="/etc/nginx/nginx.conf"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all dark:text-slate-200"
                />
                <p className="text-[9px] text-slate-400 dark:text-slate-500 italic px-1">Tip: File must be accessible by the ConfigSentinel process.</p>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                  <Plus size={12} /> Group Category
                </label>
                <div className="relative">
                  <input 
                    type="text" 
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value)}
                    placeholder="nginx, env, or create new..."
                    required
                    list="existing-groups"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all dark:text-slate-200"
                  />
                  <datalist id="existing-groups">
                    {Object.keys(GROUP_CONFIG).map(g => <option key={g} value={g} />)}
                  </datalist>
                </div>
              </div>

              <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-700/50">
                <div className="flex items-center h-5">
                  <input
                    id="encrypt-checkbox"
                    type="checkbox"
                    checked={newEncrypt}
                    onChange={(e) => setNewEncrypt(e.target.checked)}
                    className="w-4 h-4 text-purple-600 bg-white border-slate-300 rounded focus:ring-purple-500 dark:focus:ring-purple-600 dark:ring-offset-slate-800 focus:ring-2 dark:bg-slate-700 dark:border-slate-600"
                  />
                </div>
                <div className="text-sm">
                  <label htmlFor="encrypt-checkbox" className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Lock size={12} className="text-amber-500" /> Encrypt content
                  </label>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500">Automatically enabled for 'env' and 'ssh' groups.</p>
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button 
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-slate-600 dark:text-slate-400"
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 px-4 py-2.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-sm font-bold shadow-lg shadow-purple-600/20 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Activity size={16} className="animate-spin" /> : <FolderPlus size={16} />}
                  Add Configuration
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
