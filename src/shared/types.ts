export type DownloadStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface DownloadTask {
  id: string;
  url: string;
  title?: string;
  optionsText: string;
  effectiveConfigText: string;
  downloadDir: string;
  status: DownloadStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  exitCode?: number | null;
  progress?: number | null;
  mediaExtension?: string;
  userMessage?: string | null;
  ytdlpUpdateRecommended?: boolean;
  log: string[];
}

export interface AddDownloadPayload {
  url: string;
  optionsText: string;
  downloadDir: string;
}

export interface AppSettings {
  ytdlpPath: string;
  ytdlpReleaseChannel: YtdlpReleaseChannel;
  downloadDir: string;
  maxConcurrentDownloads: number;
  inlineConfigText: string;
  customizedOptionKeys: string[];
  downloadDirectlyToSelectedFolder: boolean;
  extractAudio: boolean;
  audioFormat: string;
  writeThumbnail: boolean;
  writeSubtitles: boolean;
  embedMetadata: boolean;
  sponsorBlock: boolean;
  outputTemplate: string;
  pathsTemp: string;
  format: string;
  formatSort: string;
  mergeOutputFormat: string;
  remuxVideo: string;
  recodeVideo: string;
  audioQuality: string;
  subtitlesLangs: string;
  convertSubtitles: string;
  proxy: string;
  socketTimeout: string;
  retries: string;
  fragmentRetries: string;
  concurrentFragments: number;
  playlistStart: string;
  playlistEnd: string;
  maxDownloads: string;
  dateAfter: string;
  dateBefore: string;
  matchFilter: string;
  downloadArchive: string;
  cookiesFile: string;
  netrc: boolean;
  netrcLocation: string;
  username: string;
  extractorArgs: string;
  externalDownloader: string;
  externalDownloaderArgs: string;
  ffmpegLocation: string;
  postprocessorArgs: string;
  ignoreErrors: boolean;
  noWarnings: boolean;
  forceOverwrites: boolean;
  noOverwrites: boolean;
  continueDownload: boolean;
  noPart: boolean;
  restrictFilenames: boolean;
  windowsFilenames: boolean;
  writeDescription: boolean;
  writeInfoJson: boolean;
  writeComments: boolean;
  writeAutoSubtitles: boolean;
  embedSubtitles: boolean;
  embedThumbnail: boolean;
  splitChapters: boolean;
  removeChapters: string;
  sponsorBlockMark: string;
  rateLimit: string;
  cookiesFromBrowser: string;
  additionalOptions: string;
  agentApiEnabled: boolean;
  agentApiHeadless: boolean;
  agentMcpConfigs: AgentMcpConfigs;
}

export type AgentMcpTarget = 'claude' | 'codex' | 'gemini';

export interface AgentMcpTargetConfig {
  binaryPath: string;
  configPath: string;
}

export type AgentMcpConfigs = Record<AgentMcpTarget, AgentMcpTargetConfig>;

export interface InstallAgentMcpOptions {
  target: AgentMcpTarget;
  binaryPath?: string;
  configPath?: string;
}

export interface InstallAgentMcpResult {
  target: AgentMcpTarget;
  configPaths: string[];
}

export interface AgentApiStatus {
  enabled: boolean;
  running: boolean;
  port: number | null;
  baseUrl: string | null;
  mcpHttpUrl: string | null;
  mcpScriptPath: string;
  discoveryFilePath: string;
  token: string;
  errorMessage: string | null;
}

export interface YtdlpBinaryInfo {
  path: string | null;
  version: string | null;
}

export type YtdlpReleaseChannel = 'stable' | 'nightly';

export type YtdlpUpdateStage = 'idle' | 'updating' | 'done' | 'error';

export interface YtdlpUpdateProgress {
  stage: YtdlpUpdateStage;
  percent: number | null;
  message: string | null;
}

export interface YtdlpBinaryCandidate extends YtdlpBinaryInfo {
  source: 'app-managed' | 'system';
}

export interface DownloadUpdate {
  task: DownloadTask;
  queue: DownloadTask[];
}

/** Тип пункта списка изменений: Conventional Commits type или `other`. */
export interface ReleaseChange {
  type: string;
  text: string;
}

export type ApplicationUpdateStatus = 'idle' | 'available' | 'downloading' | 'downloaded' | 'error';

/** Состояние обновления Savvy, безопасное для передачи в renderer-процесс. */
export interface ApplicationUpdateState {
  status: ApplicationUpdateStatus;
  currentVersion: string;
  version: string | null;
  changes: ReleaseChange[];
  releaseUrl: string | null;
  downloadPercent: number | null;
  errorMessage: string | null;
  requiresManualDownload: boolean;
  activeDownloadCount: number;
  queuedDownloadCount: number;
}

export interface FolderEntry {
  name: string;
  path: string;
  displayPath: string;
}

export interface FolderListing {
  path: string;
  displayPath: string;
  parentPath: string | null;
  directories: FolderEntry[];
}

export interface YtdlpApi {
  addDownload(payload: AddDownloadPayload): Promise<DownloadTask>;
  retryDownload(taskId: string): Promise<DownloadTask>;
  cancelDownload(taskId: string): Promise<DownloadTask>;
  removeDownload(taskId: string): Promise<DownloadTask[]>;
  getQueue(): Promise<DownloadTask[]>;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;
  getYtdlpBinaryInfo(): Promise<YtdlpBinaryInfo>;
  updateYtdlpBinary(): Promise<YtdlpBinaryInfo>;
  findYtdlpBinaries(): Promise<YtdlpBinaryCandidate[]>;
  installYtdlpBinary(channel: YtdlpReleaseChannel): Promise<YtdlpBinaryInfo>;
  getYtdlpLatestRelease(channel: YtdlpReleaseChannel): Promise<string>;
  chooseYtdlpBinary(): Promise<string | null>;
  getEffectiveOptionsPreview(): Promise<string>;
  getEffectiveConfigText(): Promise<string>;
  listFolderDirectories(currentPath: string): Promise<FolderListing>;
  suggestFolderDirectories(inputPath: string): Promise<FolderEntry[]>;
  importConfigFile(): Promise<AppSettings | null>;
  importConfigFileByPath(filePath: string): Promise<AppSettings>;
  clearHistory(): Promise<DownloadTask[]>;
  openUrl(url: string): Promise<void>;
  openFolder(path: string): Promise<void>;
  getApplicationUpdate(): Promise<ApplicationUpdateState>;
  checkApplicationUpdate(): Promise<void>;
  downloadApplicationUpdate(): Promise<void>;
  installApplicationUpdate(
    confirmedActiveDownloadCount: number,
    confirmedQueuedDownloadCount: number
  ): Promise<void>;
  getAgentApiStatus(): Promise<AgentApiStatus>;
  regenerateAgentApiToken(): Promise<AgentApiStatus>;
  installAgentMcpConfig(options: InstallAgentMcpOptions): Promise<InstallAgentMcpResult>;
  enterHeadlessMode(): Promise<void>;
  onQueueUpdate(callback: (update: DownloadUpdate) => void): () => void;
  onApplicationUpdate(callback: (update: ApplicationUpdateState) => void): () => void;
  onYtdlpUpdateProgress(callback: (progress: YtdlpUpdateProgress) => void): () => void;
}
