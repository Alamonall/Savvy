import type {
  AgentApiStatus,
  ApplicationUpdateState,
  AppSettings,
  DownloadUpdate,
  DownloadTask,
  FolderEntry,
  FolderListing,
  ReleaseChange,
  YtdlpBinaryCandidate,
  YtdlpBinaryInfo,
  YtdlpReleaseChannel,
  YtdlpUpdateProgress
} from '../../shared/types';
import {
  COOKIES_BROWSERS,
  formatBrowserCookies,
  parseBrowserCookies,
  type BrowserCookiesSpec
} from '../../shared/browser-cookies';
import { filterVisibleTasks } from '../../shared/task-activity';
import { filterTasksBySearch, normalizeSearchQuery } from '../../shared/task-search';
import { getYoutubeOembedUrl, parseOembedTitle } from '../../shared/task-title';
import { isYtdlpUpdateAvailable } from '../../shared/ytdlp-version';
import './styles.css';
import './workspace.css';
import { taskPresentation } from '../../shared/task-media';
import { pastedUrl } from './presentation';
import { icon, renderAction } from './icons';
const COLLAPSED_SETTINGS_SECTIONS_KEY = 'ytdlp-collapsed-settings-sections';
const collapsedSettingsSections = readCollapsedSettingsSections();
const settingsNavigation = [
  { label: 'Главное', icon: 'sliders' },
  { label: 'Видео и плейлисты', icon: 'film' },
  { label: 'Сеть и повторы', icon: 'net' },
  { label: 'Файлы', icon: 'folder' },
  { label: 'Обработка медиа', icon: 'sound' },
  { label: 'Субтитры и теги', icon: 'cc' },
  { label: 'Главы и реклама', icon: 'cut' },
  { label: 'Авторизация', icon: 'key' },
  { label: 'Диагностика', icon: 'code' },
  { label: 'Движок yt-dlp', icon: 'down', key: 'binary' },
  { label: 'Приложение', icon: 'retry', key: 'application' },
  { label: 'API и MCP', icon: 'link', key: 'agent' }
];
const binaryCategory = settingsNavigation.findIndex((section) => section.key === 'binary');
const applicationCategory = settingsNavigation.findIndex(
  (section) => section.key === 'application'
);
const agentCategory = settingsNavigation.findIndex((section) => section.key === 'agent');
let layout = localStorage.getItem('savvy-layout') === 'list' ? 'list' : 'grid';
let filter = 'all',
  mapOpen = false,
  category = 0,
  showCmd = false,
  menuTask: string | null = null;
function filterByStatus(items: DownloadTask[]) {
  return items.filter(
    (x) =>
      filter === 'all' ||
      (filter === 'active' ? ['running', 'queued'].includes(x.status) : x.status === filter)
  );
}
function renderFilters() {
  return Object.entries({ all: 'Все', active: 'Активные', done: 'Готовые', failed: 'Ошибки' })
    .map(
      ([k, v]) =>
        `<button type="button" data-filter="${k}" aria-pressed="${filter === k}">${v}</button>`
    )
    .join('');
}
function renderSteps() {
  return (
    '<div class="steps" role="group" aria-labelledby="parallel-label">' +
    Array.from(
      { length: 8 },
      (_, i) =>
        `<button type="button" data-step="${i + 1}" aria-pressed="${settings.maxConcurrentDownloads === i + 1}">${i + 1}</button>`
    ).join('') +
    '</div>'
  );
}
function handleWorkspaceClick(event: MouseEvent) {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (menuTask && !button?.hasAttribute('data-more')) {
    menuTask = null;
    document.querySelector('.commands')?.remove();
    document
      .querySelector('[data-more][aria-expanded=true]')
      ?.setAttribute('aria-expanded', 'false');
  }
  if (!button) return;
  const data = button.dataset;
  if (data.layout) {
    layout = data.layout;
    localStorage.setItem('savvy-layout', layout);
    render();
    return;
  }
  if (data.filter) {
    filter = data.filter;
    if (filter !== 'active') {
      hideInactive = false;
      localStorage.setItem('ytdlp-hide-inactive', 'false');
    }
    render();
    return;
  }
  if (data.map !== undefined) {
    mapOpen = !mapOpen;
    render();
    return;
  }
  if (data.more) {
    menuTask = menuTask === data.more ? null : data.more;
    refreshQueueView();
    return;
  }
  if (data.pref) {
    category = 0;
    collapsedSettingsSections.delete(0);
    saveCollapsedSettingsSections();
    settingsMode = 'ui';
    currentTab = 'settings';
    settingsSearchQuery = '';
    render();
    const el = document.querySelector<HTMLElement>(
      data.pref === 'maxConcurrentDownloads' ? '.steps [aria-pressed=true]' : '#setting-downloadDir'
    );
    el?.focus();
    return;
  }
  if (data.cat) {
    category = Number(data.cat);
    collapsedSettingsSections.delete(category);
    saveCollapsedSettingsSections();
    settingsSearchQuery = '';
    render();
    return;
  }
  if (data.step) {
    const input = document.querySelector<HTMLInputElement>('#setting-maxConcurrentDownloads');
    if (!input) return;
    input.value = data.step;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    document
      .querySelectorAll('[data-step]')
      .forEach((x) => x.setAttribute('aria-pressed', String(x === button)));
    return;
  }
  if (button.matches('.cmd')) {
    showCmd = !showCmd;
    render();
    return;
  }
  if (data.import !== undefined) {
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.conf,.config,.txt,text/plain';
    file.onchange = () => {
      const selected = file.files?.[0];
      if (!selected) return;
      if (selected.size > 1024 * 1024) {
        settingsMessage = 'Файл конфигурации больше 1 МБ';
        render();
        return;
      }
      void selected
        .text()
        .then((text) => {
          settingsMessage = null;
          draftBase = effectiveConfigText;
          textConfigDraft = text;
          render();
        })
        .catch(() => {
          settingsMessage = 'Не удалось прочитать файл';
          render();
        });
    };
    file.click();
  }
}
document.addEventListener('click', handleWorkspaceClick);
function handleUrlPaste(event: ClipboardEvent) {
  const target =
    event.target instanceof Element
      ? event.target
      : event.target instanceof Node
        ? event.target.parentElement
        : null;
  const field = document.querySelector<HTMLInputElement>('#url-input');
  if (
    !field ||
    event.defaultPrevented ||
    field.disabled ||
    field.readOnly ||
    (target instanceof HTMLElement && target.isContentEditable) ||
    target?.closest(
      'input,textarea,select,[role="textbox"],[role="dialog"],dialog,[contenteditable=true]'
    ) ||
    document.querySelector('.modal-backdrop')
  )
    return;
  const url = pastedUrl(event.clipboardData?.getData('text/plain'));
  if (!url) return;
  event.preventDefault();
  field.focus();
  field.value = url;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
document.addEventListener('paste', handleUrlPaste);
document.addEventListener(
  'error',
  (event) => {
    if (event.target instanceof HTMLImageElement && event.target.closest('.art'))
      event.target.hidden = true;
  },
  true
);

type Tab = 'queue' | 'settings';
type SettingsMode = 'ui' | 'text';
type SettingsOption =
  | {
      key: keyof AppSettings;
      kind: 'checkbox';
      label: string;
      description: string;
      original: string;
    }
  | {
      key: keyof AppSettings;
      kind: 'text' | 'number' | 'path';
      label: string;
      description: string;
      original: string;
      placeholder?: string;
      min?: number;
      max?: number;
    }
  | {
      key: keyof AppSettings;
      kind: 'select';
      label: string;
      description: string;
      original: string;
      options: Array<{ label: string; value: string }>;
    }
  | {
      key: keyof AppSettings;
      kind: 'browser-cookies';
      label: string;
      description: string;
      original: string;
    }
  | {
      id: string;
      kind: 'exclusive';
      label: string;
      description: string;
      original: string;
      choices: Array<{
        label: string;
        value: string;
        patch: Partial<AppSettings>;
        isActive: (settings: AppSettings) => boolean;
      }>;
    };
type SettingsOptionGroup = {
  title: string;
  options: SettingsOption[];
};
type ConfigVersion = {
  id: string;
  createdAt: number;
  text: string;
};
type FolderPickerState = {
  targetKey: keyof AppSettings;
  listing: FolderListing | null;
  error: string | null;
  selectedIndex: number;
  suggestions: FolderEntry[];
  pathDraft: string;
  suggestionRequestId: number;
};
type TaskLogScrollState = {
  taskId: string;
  scrollTop: number;
  followsUpdates: boolean;
};

const COLLAPSED_DAYS_KEY = 'ytdlp-collapsed-days';

const EXPANDED_URL_GROUPS_KEY = 'ytdlp-expanded-url-groups';
const CONFIG_VERSIONS_KEY = 'ytdlp-config-versions';
const COOKIES_SOURCE_KEY = 'ytdlp-cookies-source';
const THEME_KEY = 'ytdlp-theme';

type Theme = 'light' | 'dark';
type CookiesSource = 'none' | 'browser' | 'file';

let currentTab: Tab = 'queue';
let settingsMode: SettingsMode = 'ui';
let queue: DownloadTask[] = [];
let selectedTaskId: string | null = null;
let startupError: string | null = null;
let runtimeNotice: string | null = null;
let isConfigModalOpen = false;
let isInstallUpdateModalOpen = false;
let pendingQueue: DownloadTask[] | null = null;
let pendingSelectedTaskId: string | null = null;
let urlDraft = '';
let addMessage: string | null = null;
let settingsMessage: string | null = null;
let ytdlpBinaryInfo: YtdlpBinaryInfo = { path: null, version: null };
let ytdlpCandidates: YtdlpBinaryCandidate[] = [];
let isYtdlpUpdateInProgress = false;
let isYtdlpLatestReleaseCheckInProgress = false;
let ytdlpLatestReleaseVersion: string | null = null;
let ytdlpUpdateProgress: YtdlpUpdateProgress = {
  stage: 'idle',
  percent: null,
  message: null
};
let effectiveOptionsPreview = '';
let effectiveConfigText = '';
let pendingSettingsUpdates = 0;
let draftBase: string | null = null;
let textConfigDraft: string | null = null;
let hideInactive = localStorage.getItem('ytdlp-hide-inactive') === 'true';
let collapsedDays = readCollapsedDays();

let expandedUrlGroups = readExpandedUrlGroups();
let folderPicker: FolderPickerState | null = null;
let theme: Theme = readTheme();
let cookiesSource: CookiesSource = readCookiesSource();
let queueSearchQuery = '';
let settingsSearchQuery = '';
let applicationUpdate: ApplicationUpdateState | null = null;
let isApplicationUpdateCheckInProgress = false;
let applicationUpdateCheckError: string | null = null;
let isApplicationUpdateUpToDate = false;
let isApplicationUpdateChangesOpen = false;
let agentApiStatus: AgentApiStatus | null = null;
let settings: AppSettings = {
  ytdlpPath: '',
  ytdlpReleaseChannel: 'stable',
  downloadDir: '',
  maxConcurrentDownloads: 1,
  inlineConfigText: '',
  customizedOptionKeys: [],
  downloadDirectlyToSelectedFolder: false,
  extractAudio: false,
  audioFormat: 'mp3',
  writeThumbnail: false,
  writeSubtitles: false,
  embedMetadata: true,
  sponsorBlock: false,
  outputTemplate: '%(title)s.%(ext)s',
  pathsTemp: '',
  format: '',
  formatSort: '',
  mergeOutputFormat: '',
  remuxVideo: '',
  recodeVideo: '',
  audioQuality: '',
  subtitlesLangs: '',
  convertSubtitles: '',
  proxy: '',
  socketTimeout: '',
  retries: '',
  fragmentRetries: '',
  concurrentFragments: 1,
  playlistStart: '',
  playlistEnd: '',
  maxDownloads: '',
  dateAfter: '',
  dateBefore: '',
  matchFilter: '',
  downloadArchive: '',
  cookiesFile: '',
  netrc: false,
  netrcLocation: '',
  username: '',
  extractorArgs: '',
  externalDownloader: '',
  externalDownloaderArgs: '',
  ffmpegLocation: '',
  postprocessorArgs: '',
  ignoreErrors: false,
  noWarnings: false,
  forceOverwrites: false,
  noOverwrites: false,
  continueDownload: true,
  noPart: false,
  restrictFilenames: false,
  windowsFilenames: false,
  writeDescription: false,
  writeInfoJson: false,
  writeComments: false,
  writeAutoSubtitles: false,
  embedSubtitles: false,
  embedThumbnail: false,
  splitChapters: false,
  removeChapters: '',
  sponsorBlockMark: '',
  rateLimit: '',
  cookiesFromBrowser: '',
  additionalOptions: '',
  agentApiEnabled: true,
  agentApiHeadless: false,
  agentMcpConfigs: {
    claude: { binaryPath: '', configPath: '' },
    codex: { binaryPath: '', configPath: '' },
    gemini: { binaryPath: '', configPath: '' }
  }
};

const SETTINGS_OPTION_GROUPS: SettingsOptionGroup[] = [
  {
    title: 'Главное',
    options: [
      {
        key: 'maxConcurrentDownloads',
        kind: 'number',
        label: 'Одновременные скачивания',
        description: 'Сколько задач приложение запускает параллельно.',
        original: 'Application queue concurrency',
        min: 1,
        max: 8
      },
      {
        key: 'downloadDir',
        kind: 'path',
        label: 'Папка скачивания',
        description: 'Куда сохранять файлы.',
        original: '-P, --paths [TYPES:]PATH',
        placeholder: '/Users/.../Downloads'
      },
      {
        key: 'outputTemplate',
        kind: 'text',
        label: 'Шаблон имени файла',
        description: 'Правило имени выходного файла.',
        original: '-o, --output [TYPES:]TEMPLATE',
        placeholder: '%(title)s.%(ext)s'
      },
      {
        key: 'pathsTemp',
        kind: 'path',
        label: 'Временная папка',
        description: 'Отдельная папка для временных файлов.',
        original: '-P temp:PATH',
        placeholder: '/tmp/yt-dlp'
      },
      {
        key: 'downloadDirectlyToSelectedFolder',
        kind: 'checkbox',
        label: 'Скачивать прямо в выбранную папку',
        description: 'Не создавать дополнительные folder/single подпапки.',
        original: '--paths home:. --paths temp:.'
      }
    ]
  },
  {
    title: 'Выбор видео и плейлисты',
    options: [
      {
        key: 'format',
        kind: 'select',
        label: 'Формат',
        description: 'Фильтр выбора качества и формата.',
        original: '-f, --format FORMAT',
        options: [
          { label: 'По умолчанию yt-dlp', value: '' },
          { label: 'Лучшее качество', value: 'best' },
          { label: 'Лучшее видео + аудио', value: 'bestvideo+bestaudio/best' },
          { label: 'Современный bestvideo/bestaudio', value: 'bv*+ba/b' },
          { label: 'Только аудио', value: 'bestaudio/best' },
          { label: 'Минимальный размер/качество', value: 'worst' }
        ]
      },
      {
        key: 'formatSort',
        kind: 'select',
        label: 'Сортировка форматов',
        description: 'Приоритеты выбора формата.',
        original: '-S, --format-sort SORTORDER',
        options: [
          { label: 'По умолчанию yt-dlp', value: '' },
          { label: 'Разрешение, затем размер', value: 'res,filesize' },
          { label: 'AV1 в приоритете', value: 'res,codec:av1' },
          { label: 'H.264/совместимость', value: 'res,vcodec:h264' },
          { label: 'Минимальный размер', value: 'filesize,res' }
        ]
      },
      {
        key: 'playlistStart',
        kind: 'text',
        label: 'Начать плейлист с',
        description: 'Номер первого элемента плейлиста.',
        original: '--playlist-start NUMBER',
        placeholder: '1'
      },
      {
        key: 'playlistEnd',
        kind: 'text',
        label: 'Закончить плейлист на',
        description: 'Номер последнего элемента плейлиста.',
        original: '--playlist-end NUMBER',
        placeholder: '10'
      },
      {
        key: 'maxDownloads',
        kind: 'text',
        label: 'Максимум загрузок',
        description: 'Остановиться после указанного количества файлов.',
        original: '--max-downloads NUMBER',
        placeholder: '50'
      },
      {
        key: 'matchFilter',
        kind: 'text',
        label: 'Фильтр совпадений',
        description: 'Условие, по которому yt-dlp решает скачивать или пропустить элемент.',
        original: '--match-filters FILTER',
        placeholder: '!is_live & duration < 3600'
      },
      {
        key: 'dateAfter',
        kind: 'text',
        label: 'После даты',
        description: 'Скачивать только видео после даты.',
        original: '--dateafter DATE',
        placeholder: '20240101'
      },
      {
        key: 'dateBefore',
        kind: 'text',
        label: 'До даты',
        description: 'Скачивать только видео до даты.',
        original: '--datebefore DATE',
        placeholder: '20241231'
      },
      {
        key: 'downloadArchive',
        kind: 'path',
        label: 'Архив скачанного',
        description: 'Файл со списком уже скачанных видео.',
        original: '--download-archive FILE',
        placeholder: '/Users/.../archive.txt'
      }
    ]
  },
  {
    title: 'Сеть и повторы',
    options: [
      {
        key: 'proxy',
        kind: 'text',
        label: 'Proxy',
        description: 'Прокси-сервер для запросов.',
        original: '--proxy URL',
        placeholder: 'socks5://127.0.0.1:1080'
      },
      {
        key: 'socketTimeout',
        kind: 'text',
        label: 'Таймаут сокета',
        description: 'Сколько секунд ждать сетевой ответ.',
        original: '--socket-timeout SECONDS',
        placeholder: '20'
      },
      {
        key: 'rateLimit',
        kind: 'text',
        label: 'Лимит скорости',
        description: 'Ограничение скорости загрузки.',
        original: '-r, --limit-rate RATE',
        placeholder: '2M'
      },
      {
        key: 'retries',
        kind: 'text',
        label: 'Повторы',
        description: 'Сколько раз повторять неудачную загрузку.',
        original: '-R, --retries RETRIES',
        placeholder: '10'
      },
      {
        key: 'fragmentRetries',
        kind: 'text',
        label: 'Повторы фрагментов',
        description: 'Сколько раз повторять загрузку отдельного фрагмента.',
        original: '--fragment-retries RETRIES',
        placeholder: '10'
      },
      {
        key: 'concurrentFragments',
        kind: 'number',
        label: 'Параллельные фрагменты',
        description: 'Сколько фрагментов одного видео качать одновременно.',
        original: '-N, --concurrent-fragments N',
        min: 1,
        max: 16
      }
    ]
  },
  {
    title: 'Файлы',
    options: [
      {
        id: 'overwrite-mode',
        kind: 'exclusive',
        label: 'Поведение при существующих файлах',
        description:
          'Эти режимы взаимоисключающие: нельзя одновременно перезаписывать и запрещать перезапись.',
        original: '--force-overwrites / --no-overwrites',
        choices: [
          {
            label: 'По умолчанию yt-dlp',
            value: 'default',
            patch: { forceOverwrites: false, noOverwrites: false },
            isActive: (appSettings) => !appSettings.forceOverwrites && !appSettings.noOverwrites
          },
          {
            label: 'Перезаписывать файлы',
            value: 'force',
            patch: { forceOverwrites: true, noOverwrites: false },
            isActive: (appSettings) => appSettings.forceOverwrites
          },
          {
            label: 'Не перезаписывать файлы',
            value: 'no-overwrite',
            patch: { forceOverwrites: false, noOverwrites: true },
            isActive: (appSettings) => appSettings.noOverwrites
          }
        ]
      },
      {
        key: 'continueDownload',
        kind: 'checkbox',
        label: 'Продолжать недокачанное',
        description: 'Продолжать частично скачанные файлы.',
        original: '-c, --continue'
      },
      {
        key: 'noPart',
        kind: 'checkbox',
        label: 'Не использовать .part',
        description: 'Писать сразу в конечный файл.',
        original: '--no-part'
      },
      {
        key: 'restrictFilenames',
        kind: 'checkbox',
        label: 'Ограниченные имена файлов',
        description: 'Использовать только безопасные символы в именах.',
        original: '--restrict-filenames'
      },
      {
        key: 'windowsFilenames',
        kind: 'checkbox',
        label: 'Windows-совместимые имена',
        description: 'Избегать символов, запрещенных в Windows.',
        original: '--windows-filenames'
      }
    ]
  },
  {
    title: 'Медиа и постобработка',
    options: [
      {
        key: 'extractAudio',
        kind: 'checkbox',
        label: 'Извлекать аудио',
        description: 'Конвертировать загруженный файл в аудио.',
        original: '-x, --extract-audio'
      },
      {
        key: 'audioFormat',
        kind: 'select',
        label: 'Формат аудио',
        description: 'Формат для извлеченного аудио.',
        original: '--audio-format FORMAT',
        options: [
          { label: 'best', value: 'best' },
          { label: 'mp3', value: 'mp3' },
          { label: 'm4a', value: 'm4a' },
          { label: 'opus', value: 'opus' },
          { label: 'vorbis', value: 'vorbis' },
          { label: 'wav', value: 'wav' },
          { label: 'flac', value: 'flac' },
          { label: 'alac', value: 'alac' }
        ]
      },
      {
        key: 'audioQuality',
        kind: 'text',
        label: 'Качество аудио',
        description: 'Качество кодирования аудио.',
        original: '--audio-quality QUALITY',
        placeholder: '0'
      },
      {
        key: 'mergeOutputFormat',
        kind: 'select',
        label: 'Формат объединения',
        description: 'Контейнер для объединенного видео.',
        original: '--merge-output-format FORMAT',
        options: [
          { label: 'Не указывать', value: '' },
          { label: 'mp4', value: 'mp4' },
          { label: 'mkv', value: 'mkv' },
          { label: 'webm', value: 'webm' },
          { label: 'flv', value: 'flv' },
          { label: 'avi', value: 'avi' },
          { label: 'mov', value: 'mov' }
        ]
      },
      {
        id: 'video-conversion-mode',
        kind: 'exclusive',
        label: 'Перепаковка/перекодирование видео',
        description:
          'Remux и recode взаимоисключающие: remux меняет контейнер без перекодирования, recode перекодирует.',
        original: '--remux-video / --recode-video',
        choices: [
          {
            label: 'Не использовать',
            value: 'none',
            patch: { remuxVideo: '', recodeVideo: '' },
            isActive: (appSettings) => !appSettings.remuxVideo && !appSettings.recodeVideo
          },
          {
            label: 'Remux в mp4',
            value: 'remux-mp4',
            patch: { remuxVideo: 'mp4', recodeVideo: '' },
            isActive: (appSettings) => appSettings.remuxVideo === 'mp4'
          },
          {
            label: 'Remux в mkv',
            value: 'remux-mkv',
            patch: { remuxVideo: 'mkv', recodeVideo: '' },
            isActive: (appSettings) => appSettings.remuxVideo === 'mkv'
          },
          {
            label: 'Remux в webm',
            value: 'remux-webm',
            patch: { remuxVideo: 'webm', recodeVideo: '' },
            isActive: (appSettings) => appSettings.remuxVideo === 'webm'
          },
          {
            label: 'Recode в mp4',
            value: 'recode-mp4',
            patch: { remuxVideo: '', recodeVideo: 'mp4' },
            isActive: (appSettings) => appSettings.recodeVideo === 'mp4'
          },
          {
            label: 'Recode в mkv',
            value: 'recode-mkv',
            patch: { remuxVideo: '', recodeVideo: 'mkv' },
            isActive: (appSettings) => appSettings.recodeVideo === 'mkv'
          },
          {
            label: 'Recode в webm',
            value: 'recode-webm',
            patch: { remuxVideo: '', recodeVideo: 'webm' },
            isActive: (appSettings) => appSettings.recodeVideo === 'webm'
          }
        ]
      },
      {
        key: 'ffmpegLocation',
        kind: 'path',
        label: 'Путь к ffmpeg',
        description: 'Папка или бинарник ffmpeg.',
        original: '--ffmpeg-location PATH',
        placeholder: '/opt/homebrew/bin'
      },
      {
        key: 'postprocessorArgs',
        kind: 'text',
        label: 'Аргументы постпроцессора',
        description: 'Дополнительные аргументы для ffmpeg/постпроцессоров.',
        original: '--postprocessor-args NAME:ARGS',
        placeholder: 'ffmpeg:-threads 4'
      }
    ]
  },
  {
    title: 'Субтитры и метаданные',
    options: [
      {
        key: 'writeThumbnail',
        kind: 'checkbox',
        label: 'Скачивать обложку',
        description: 'Сохранить thumbnail рядом с файлом.',
        original: '--write-thumbnail'
      },
      {
        key: 'embedThumbnail',
        kind: 'checkbox',
        label: 'Встраивать обложку',
        description: 'Встроить thumbnail в медиафайл.',
        original: '--embed-thumbnail'
      },
      {
        key: 'writeSubtitles',
        kind: 'checkbox',
        label: 'Скачивать субтитры',
        description: 'Сохранить обычные субтитры.',
        original: '--write-subs'
      },
      {
        key: 'writeAutoSubtitles',
        kind: 'checkbox',
        label: 'Автосубтитры',
        description: 'Скачать автоматически созданные субтитры.',
        original: '--write-auto-subs'
      },
      {
        key: 'subtitlesLangs',
        kind: 'text',
        label: 'Языки субтитров',
        description: 'Список языков субтитров.',
        original: '--sub-langs LANGS',
        placeholder: 'ru,en.*'
      },
      {
        key: 'convertSubtitles',
        kind: 'select',
        label: 'Конвертировать субтитры',
        description: 'Формат, в который перевести субтитры.',
        original: '--convert-subs FORMAT',
        options: [
          { label: 'Не конвертировать', value: '' },
          { label: 'srt', value: 'srt' },
          { label: 'vtt', value: 'vtt' },
          { label: 'ass', value: 'ass' },
          { label: 'lrc', value: 'lrc' }
        ]
      },
      {
        key: 'embedSubtitles',
        kind: 'checkbox',
        label: 'Встраивать субтитры',
        description: 'Встроить субтитры в видео.',
        original: '--embed-subs'
      },
      {
        key: 'embedMetadata',
        kind: 'checkbox',
        label: 'Встраивать метаданные',
        description: 'Добавить метаданные в итоговый файл.',
        original: '--embed-metadata'
      },
      {
        key: 'writeDescription',
        kind: 'checkbox',
        label: 'Сохранять описание',
        description: 'Записать описание видео в отдельный файл.',
        original: '--write-description'
      },
      {
        key: 'writeInfoJson',
        kind: 'checkbox',
        label: 'Сохранять info.json',
        description: 'Сохранить метаданные yt-dlp в JSON.',
        original: '--write-info-json'
      },
      {
        key: 'writeComments',
        kind: 'checkbox',
        label: 'Сохранять комментарии',
        description: 'Включить комментарии в info.json, если extractor поддерживает.',
        original: '--write-comments'
      }
    ]
  },
  {
    title: 'SponsorBlock и главы',
    options: [
      {
        key: 'sponsorBlock',
        kind: 'checkbox',
        label: 'Удалять SponsorBlock-сегменты',
        description: 'Удалить sponsor/selfpromo/interaction сегменты.',
        original: '--sponsorblock-remove CATS'
      },
      {
        key: 'sponsorBlockMark',
        kind: 'select',
        label: 'Помечать SponsorBlock',
        description: 'Добавить главы для указанных категорий.',
        original: '--sponsorblock-mark CATS',
        options: [
          { label: 'Не помечать', value: '' },
          { label: 'Все категории', value: 'all' },
          { label: 'Спонсор', value: 'sponsor' },
          { label: 'Самореклама', value: 'selfpromo' },
          { label: 'Взаимодействие', value: 'interaction' },
          { label: 'Интро', value: 'intro' },
          { label: 'Аутро', value: 'outro' },
          { label: 'Музыкальный оффтоп', value: 'music_offtopic' }
        ]
      },
      {
        key: 'splitChapters',
        kind: 'checkbox',
        label: 'Разделять главы',
        description: 'Разделить видео по главам.',
        original: '--split-chapters'
      },
      {
        key: 'removeChapters',
        kind: 'text',
        label: 'Удалить главы по regexp',
        description: 'Удалить фрагменты, чьи главы совпадают с регулярным выражением.',
        original: '--remove-chapters REGEX',
        placeholder: '"Sponsor|Intro"'
      }
    ]
  },
  {
    title: 'Аутентификация и extractors',
    options: [
      {
        id: 'cookies-source',
        kind: 'exclusive',
        label: 'Источник cookies',
        description: 'Выберите один способ передачи cookies.',
        original: '--cookies-from-browser / --cookies',
        choices: [
          {
            label: 'Не использовать cookies',
            value: 'none',
            patch: { cookiesFromBrowser: '', cookiesFile: '' },
            isActive: (appSettings) => !appSettings.cookiesFromBrowser && !appSettings.cookiesFile
          },
          {
            label: 'Из браузера',
            value: 'browser',
            patch: { cookiesFile: '' },
            isActive: (appSettings) => Boolean(appSettings.cookiesFromBrowser)
          },
          {
            label: 'Из файла',
            value: 'file',
            patch: { cookiesFromBrowser: '' },
            isActive: (appSettings) => Boolean(appSettings.cookiesFile)
          }
        ]
      },
      {
        key: 'cookiesFromBrowser',
        kind: 'browser-cookies',
        label: 'Cookies из браузера',
        description:
          'Для Chromium-based браузеров выберите браузер и укажите имя профиля (например, Default или Profile 1). Для Firefox-based браузеров (Firefox, LibreWolf, Zen, Waterfox, Floorp) выберите firefox и укажите путь к папке профиля.',
        original: '--cookies-from-browser BROWSER[+KEYRING][:PROFILE][::CONTAINER]'
      },
      {
        key: 'cookiesFile',
        kind: 'path',
        label: 'Cookies-файл',
        description: 'Файл cookies в Netscape-формате.',
        original: '--cookies FILE',
        placeholder: '/Users/.../cookies.txt'
      },
      {
        key: 'netrc',
        kind: 'checkbox',
        label: 'Использовать .netrc',
        description: 'Брать логин/пароль из netrc.',
        original: '--netrc'
      },
      {
        key: 'netrcLocation',
        kind: 'path',
        label: 'Путь к netrc',
        description: 'Где лежит netrc-файл.',
        original: '--netrc-location PATH',
        placeholder: '/Users/.../.netrc'
      },
      {
        key: 'username',
        kind: 'text',
        label: 'Имя пользователя',
        description: 'Логин для сайта. Пароль лучше передавать вручную, не сохранять в настройках.',
        original: '-u, --username USERNAME'
      },
      {
        key: 'extractorArgs',
        kind: 'text',
        label: 'Аргументы extractor',
        description: 'Специальные параметры extractor.',
        original: '--extractor-args IE_KEY:ARGS',
        placeholder: 'youtube:player_client=web'
      }
    ]
  },
  {
    title: 'Внешние загрузчики и диагностика',
    options: [
      {
        key: 'externalDownloader',
        kind: 'select',
        label: 'Внешний загрузчик',
        description: 'Использовать aria2c, curl, wget или другой загрузчик.',
        original: '--downloader NAME',
        options: [
          { label: 'Встроенный загрузчик yt-dlp', value: '' },
          { label: 'aria2c', value: 'aria2c' },
          { label: 'curl', value: 'curl' },
          { label: 'wget', value: 'wget' },
          { label: 'httpie', value: 'httpie' },
          { label: 'ffmpeg', value: 'ffmpeg' }
        ]
      },
      {
        key: 'externalDownloaderArgs',
        kind: 'text',
        label: 'Аргументы загрузчика',
        description: 'Дополнительные аргументы для внешнего загрузчика.',
        original: '--downloader-args NAME:ARGS',
        placeholder: 'aria2c:-x 8 -s 8'
      },
      {
        key: 'ignoreErrors',
        kind: 'checkbox',
        label: 'Игнорировать ошибки',
        description: 'Продолжать плейлист после ошибки.',
        original: '-i, --ignore-errors'
      },
      {
        key: 'noWarnings',
        kind: 'checkbox',
        label: 'Не показывать предупреждения',
        description: 'Скрыть предупреждения yt-dlp.',
        original: '--no-warnings'
      },
      {
        key: 'additionalOptions',
        kind: 'text',
        label: 'Дополнительные аргументы',
        description: 'Для редких или новых опций yt-dlp, которых еще нет в UI.',
        original: 'Any yt-dlp option',
        placeholder: '--compat-options no-youtube-unavailable-videos'
      }
    ]
  }
];

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App root is missing.');
}

const appRoot = app;

function buildEffectiveOptionsPreview(nextSettings: AppSettings): string {
  const options = [
    nextSettings.extractAudio ? '--extract-audio' : '',
    nextSettings.extractAudio && nextSettings.audioFormat
      ? `--audio-format ${nextSettings.audioFormat}`
      : '',
    nextSettings.writeThumbnail ? '--write-thumbnail' : '',
    nextSettings.writeSubtitles ? '--write-subs' : '',
    nextSettings.embedMetadata ? '--embed-metadata' : '',
    nextSettings.sponsorBlock ? '--sponsorblock-remove all' : '',
    nextSettings.outputTemplate ? `--output "${nextSettings.outputTemplate}"` : '',
    nextSettings.rateLimit ? `--limit-rate ${nextSettings.rateLimit}` : '',
    nextSettings.cookiesFromBrowser
      ? `--cookies-from-browser ${nextSettings.cookiesFromBrowser}`
      : '',
    nextSettings.inlineConfigText.trim(),
    nextSettings.additionalOptions.trim()
  ].filter(Boolean);

  return options.join('\n');
}

function installBrowserPreviewApi(): void {
  let previewSettings = { ...settings };
  let previewQueue: DownloadTask[] = [];
  let taskCounter = 0;
  const listeners = new Set<(update: { task: DownloadTask; queue: DownloadTask[] }) => void>();
  const applicationUpdateListeners = new Set<(update: ApplicationUpdateState) => void>();

  const emitQueueUpdate = (task: DownloadTask): void => {
    const queueSnapshot = previewQueue.map((item) => ({ ...item, log: [...item.log] }));
    listeners.forEach((listener) => listener({ task, queue: queueSnapshot }));
  };

  const finishPreviewTask = (taskId: string): void => {
    const task = previewQueue.find((item) => item.id === taskId);

    if (!task || task.status !== 'running') {
      return;
    }

    task.status = 'done';
    task.progress = 100;
    task.finishedAt = Date.now();
    task.log = [
      ...task.log,
      'Browser preview: задача завершена без запуска yt-dlp.',
      'Для реального скачивания используй окно Electron.'
    ];
    emitQueueUpdate(task);
  };

  const resolvePreviewTaskTitle = async (taskId: string, url: string): Promise<void> => {
    const oembedUrl = getYoutubeOembedUrl(url);
    if (!oembedUrl) {
      return;
    }

    try {
      const response = await fetch(oembedUrl);
      if (!response.ok) {
        return;
      }

      const title = parseOembedTitle(await response.json());
      const task = previewQueue.find((item) => item.id === taskId);
      if (task && title && task.title === task.url) {
        task.title = title;
        emitQueueUpdate(task);
      }
    } catch {
      return;
    }
  };

  window.ytdlp = {
    async addDownload(payload) {
      const now = Date.now();
      const task: DownloadTask = {
        id: `preview-${now}-${taskCounter++}`,
        url: payload.url,
        title: payload.url,
        optionsText: payload.optionsText,
        effectiveConfigText: 'Browser preview: конфигурация доступна только в Electron.',
        downloadDir: payload.downloadDir.trim() || previewSettings.downloadDir || 'Browser preview',
        status: 'running',
        createdAt: now,
        startedAt: now,
        progress: 15,
        userMessage: 'Preview-режим: yt-dlp не запускается в боковой панели.',
        log: [
          'Browser preview mode.',
          'Electron preload API недоступен в T3 Code browser preview.',
          `Ссылка добавлена в демонстрационную очередь: ${payload.url}`
        ]
      };

      previewQueue = [task, ...previewQueue];
      emitQueueUpdate(task);
      void resolvePreviewTaskTitle(task.id, payload.url);
      window.setTimeout(() => finishPreviewTask(task.id), 900);

      return task;
    },
    async retryDownload(taskId) {
      const task = previewQueue.find((item) => item.id === taskId);

      if (!task) {
        throw new Error('Задача не найдена.');
      }

      task.status = 'running';
      task.progress = 15;
      task.startedAt = Date.now();
      task.finishedAt = undefined;
      task.log = [...task.log, 'Повторный запуск preview-задачи.'];
      emitQueueUpdate(task);
      window.setTimeout(() => finishPreviewTask(task.id), 900);

      return task;
    },
    async cancelDownload(taskId) {
      const task = previewQueue.find((item) => item.id === taskId);

      if (!task || (task.status !== 'queued' && task.status !== 'running')) {
        throw new Error('Можно отменить только ожидающую или активную задачу.');
      }

      task.status = 'cancelled';
      task.finishedAt = Date.now();
      task.log = [...task.log, 'Preview-задача отменена.'];
      emitQueueUpdate(task);

      return task;
    },
    async removeDownload(taskId) {
      previewQueue = previewQueue.filter((task) => task.id !== taskId);
      return previewQueue;
    },
    async getQueue() {
      return previewQueue;
    },
    async getSettings() {
      return previewSettings;
    },
    async updateSettings(nextSettings) {
      previewSettings = { ...nextSettings };
      return previewSettings;
    },
    async getYtdlpBinaryInfo() {
      return {
        path: previewSettings.ytdlpPath || 'Browser preview',
        version: 'preview'
      };
    },
    async updateYtdlpBinary() {
      return {
        path: previewSettings.ytdlpPath || 'Browser preview',
        version: 'preview'
      };
    },
    async findYtdlpBinaries() {
      return [
        {
          path: previewSettings.ytdlpPath || 'Browser preview',
          version: 'preview',
          source: 'system' as const
        }
      ];
    },
    async installYtdlpBinary() {
      return {
        path: 'Browser preview',
        version: 'preview'
      };
    },
    async getYtdlpLatestRelease() {
      return 'preview-latest';
    },
    async chooseYtdlpBinary() {
      throw new Error('Выбор бинарника доступен только в Electron.');
    },
    async getEffectiveOptionsPreview() {
      return buildEffectiveOptionsPreview(previewSettings);
    },
    async getEffectiveConfigText() {
      return buildEffectiveOptionsPreview(previewSettings);
    },
    async listFolderDirectories(currentPath) {
      const path = currentPath || previewSettings.downloadDir || 'Browser preview';
      return {
        path,
        displayPath: path,
        parentPath: null,
        directories: []
      };
    },
    async suggestFolderDirectories() {
      return [];
    },
    async importConfigFile() {
      throw new Error('Импорт через диалог доступен только в Electron.');
    },
    async importConfigFileByPath(filePath) {
      previewSettings = {
        ...previewSettings,
        inlineConfigText: filePath
          ? `# Preview import from ${filePath}`
          : previewSettings.inlineConfigText
      };
      return previewSettings;
    },
    async clearHistory() {
      previewQueue = [];
      return previewQueue;
    },
    async openUrl(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    async openFolder() {
      return undefined;
    },
    async getApplicationUpdate() {
      return {
        status: 'idle' as const,
        currentVersion: 'preview',
        version: null,
        changes: [],
        releaseUrl: null,
        downloadPercent: null,
        errorMessage: null,
        requiresManualDownload: false,
        activeDownloadCount: 0,
        queuedDownloadCount: 0
      };
    },
    async checkApplicationUpdate() {
      throw new Error('Проверка обновлений доступна только в Electron.');
    },
    async downloadApplicationUpdate() {
      throw new Error('Обновление приложения доступно только в Electron.');
    },
    async installApplicationUpdate() {
      throw new Error('Обновление приложения доступно только в Electron.');
    },
    async getAgentApiStatus() {
      return {
        enabled: true,
        running: false,
        port: null,
        baseUrl: null,
        mcpHttpUrl: null,
        mcpScriptPath: 'resources/mcp/savvy-mcp.mjs',
        discoveryFilePath: 'agent-api.json',
        token: 'preview-token',
        errorMessage: null
      };
    },
    async regenerateAgentApiToken() {
      throw new Error('Управление токеном доступно только в Electron.');
    },
    async installAgentMcpConfig() {
      throw new Error('Добавление MCP в конфиги доступно только в Electron.');
    },
    async enterHeadlessMode() {
      throw new Error('Фоновый режим доступен только в Electron.');
    },
    onQueueUpdate(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    onApplicationUpdate(callback) {
      applicationUpdateListeners.add(callback);
      return () => {
        applicationUpdateListeners.delete(callback);
      };
    },
    onYtdlpUpdateProgress() {
      return () => {};
    }
  };
}

if (!window.ytdlp) {
  installBrowserPreviewApi();
  runtimeNotice =
    'Открыт browser preview без Electron preload API. Интерфейс работает в preview-режиме; реальные скачивания доступны в окне Electron.';
}

const requiredApiMethods: Array<keyof typeof window.ytdlp> = [
  'getSettings',
  'updateSettings',
  'importConfigFile',
  'importConfigFileByPath'
];

if (!window.ytdlp) {
  appRoot.innerHTML = `
    <main class="shell">
      <section class="panel startup-error">
        <h1>Savvy</h1>
        <p>Не удалось загрузить Electron preload API. Перезапустите приложение и проверьте консоль запуска.</p>
      </section>
    </main>
  `;
  throw new Error('Electron preload API is unavailable.');
}

if (requiredApiMethods.some((methodName) => typeof window.ytdlp[methodName] !== 'function')) {
  appRoot.innerHTML = `
    <main class="shell">
      <section class="panel startup-error">
        <h1>Savvy</h1>
        <p>Electron preload устарел. Полностью перезапустите приложение, чтобы загрузить новые настройки.</p>
      </section>
    </main>
  `;
  throw new Error('Electron preload API is outdated.');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatStatus(status: DownloadTask['status']): string {
  const labels: Record<DownloadTask['status'], string> = {
    queued: 'В очереди',
    running: 'Скачивается',
    done: 'Готово',
    failed: 'Ошибка',
    cancelled: 'Отменено'
  };

  return labels[status];
}

function formatProgress(task: DownloadTask): string {
  return typeof task.progress === 'number' ? `${task.progress.toFixed(1)}%` : '—';
}

function renderTaskHint(task: DownloadTask): string {
  return task.userMessage ? `<span class="task-hint">${escapeHtml(task.userMessage)}</span>` : '';
}

function renderTaskLog(task: DownloadTask): string {
  const logText = task.log.length ? task.log.slice(-120).join('\n') : 'Лог пока пуст.';

  return `
    <div class="task-log-wrap">
      <pre class="task-log" data-task-log="${task.id}" aria-label="Лог задачи">${escapeHtml(
        [
          `Ссылка: ${task.url}`,
          `Название: ${task.title || task.url}`,
          `Папка: ${task.downloadDir}`,
          `Аргументы запуска: ${task.optionsText || 'без дополнительных аргументов'}`,
          `Конфиг yt-dlp:\n${task.effectiveConfigText || 'не сохранён для старой задачи'}`,
          ...(task.userMessage ? ['', `Причина: ${task.userMessage}`] : []),
          '',
          logText
        ].join('\n')
      )}</pre>
      <button class="task-action task-log-jump" data-scroll-task-log="${task.id}" type="button" hidden>К последним строкам</button>
    </div>
    ${renderYtdlpUpdateRecommendation(task)}
    ${renderHttp403Recommendations(task)}
  `;
}

/** Общий каркас панели рекомендаций в деталях задачи. */
function renderRecommendationPanel(
  ariaLabel: string,
  title: string,
  description: string,
  actionsMarkup: string
): string {
  return `
    <section class="http-403-recommendations" aria-label="${escapeHtml(ariaLabel)}">
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(description)}</p>
      <div class="task-actions">
        ${actionsMarkup}
      </div>
    </section>
  `;
}

/** Показывает предупреждение об обновлении yt-dlp после автообхода ошибки YouTube n-challenge. */
function renderYtdlpUpdateRecommendation(task: DownloadTask): string {
  if (!task.ytdlpUpdateRecommended) {
    return '';
  }

  return renderRecommendationPanel(
    'Предупреждение об обновлении yt-dlp',
    'Стоит обновить yt-dlp',
    'Обнаружена ошибка YouTube n-challenge при работе с cookies — для задачи запущен автоматический обход без cookies. Обнови yt-dlp до версии 2026.11.23 или новее, чтобы скачивание с cookies снова работало.',
    '<button class="task-action" data-recommend-403-update type="button">Перейти к обновлению yt-dlp в настройках</button>'
  );
}

/** Показывает безопасные следующие шаги только для задачи, завершившейся отказом HTTP 403. */
function renderHttp403Recommendations(task: DownloadTask): string {
  if (!/HTTP Error 403:\s*Forbidden/i.test(task.log.join('\n'))) {
    return '';
  }

  return renderRecommendationPanel(
    'Рекомендации по HTTP 403',
    'Как исправить HTTP 403',
    'Попробуй один шаг, затем повтори задачу: так будет понятно, какая настройка помогла.',
    `
        <button class="task-action" data-recommend-403-cookies="${task.id}" type="button">Настроить cookies</button>
        <button class="task-action" data-recommend-403-throttle="${task.id}" type="button">Снизить частоту и повторить</button>
        <button class="task-action" data-recommend-403-network type="button">Проверить сеть или proxy</button>
        <button class="task-action" data-recommend-403-update type="button">Обновить yt-dlp</button>
      `
  );
}

/** Определяет, должен ли открытый журнал следовать за новыми строками. */
function isTaskLogAtBottom(taskLog: HTMLPreElement): boolean {
  const bottomThreshold = 24;
  return taskLog.scrollHeight - taskLog.clientHeight - taskLog.scrollTop <= bottomThreshold;
}

/** Запоминает позицию журнала до перерисовки очереди. */
function captureTaskLogScrollState(taskList: HTMLElement): TaskLogScrollState | null {
  const taskLog = taskList.querySelector<HTMLPreElement>('[data-task-log]');
  const taskId = taskLog?.dataset.taskLog;

  if (!taskLog || !taskId) {
    return null;
  }

  return {
    taskId,
    scrollTop: taskLog.scrollTop,
    followsUpdates: isTaskLogAtBottom(taskLog)
  };
}

/** Показывает кнопку возврата, только когда пользователь отключил live-прокрутку. */
function updateTaskLogJumpButton(taskLog: HTMLPreElement): void {
  const jumpButton =
    taskLog.parentElement?.querySelector<HTMLButtonElement>('[data-scroll-task-log]');
  if (jumpButton) {
    jumpButton.hidden = isTaskLogAtBottom(taskLog);
  }
}

/** Прокручивает журнал к последней строке и снова включает live-прокрутку. */
function scrollTaskLogToEnd(taskLog: HTMLPreElement): void {
  taskLog.scrollTop = taskLog.scrollHeight;
  updateTaskLogJumpButton(taskLog);
}

/** Восстанавливает ручную позицию или продолжает live-прокрутку после обновления очереди. */
function restoreTaskLogScrollState(
  taskList: HTMLElement,
  previousState: TaskLogScrollState | null
): void {
  const taskLog = taskList.querySelector<HTMLPreElement>('[data-task-log]');
  if (!taskLog) {
    return;
  }

  if (
    !previousState ||
    previousState.taskId !== taskLog.dataset.taskLog ||
    previousState.followsUpdates
  ) {
    scrollTaskLogToEnd(taskLog);
    return;
  }

  taskLog.scrollTop = Math.min(
    previousState.scrollTop,
    Math.max(0, taskLog.scrollHeight - taskLog.clientHeight)
  );
  updateTaskLogJumpButton(taskLog);
}

function isUrlInputActive(): boolean {
  return currentTab === 'queue' && document.activeElement?.id === 'url-input';
}

function applyPendingQueue(): void {
  if (!pendingQueue || isUrlInputActive()) {
    return;
  }

  queue = pendingQueue;
  pendingQueue = null;

  if (pendingSelectedTaskId) {
    selectedTaskId = pendingSelectedTaskId;
    pendingSelectedTaskId = null;
  }

  render();
}

function getVisibleQueue(): DownloadTask[] {
  return filterTasksBySearch(
    filterByStatus(filterVisibleTasks(queue, hideInactive)),
    queueSearchQuery,
    formatStatus
  );
}

function formatQueueCount(tasks: DownloadTask[]): string {
  return String(tasks.length);
}

function readExpandedUrlGroups(): Record<string, boolean> {
  const rawValue = localStorage.getItem(EXPANDED_URL_GROUPS_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    return JSON.parse(rawValue) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveExpandedUrlGroups(): void {
  localStorage.setItem(EXPANDED_URL_GROUPS_KEY, JSON.stringify(expandedUrlGroups));
}

function readCollapsedDays(): Record<string, boolean> {
  const rawValue = localStorage.getItem(COLLAPSED_DAYS_KEY);
  if (!rawValue) {
    return {};
  }

  try {
    return JSON.parse(rawValue) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveCollapsedDays(): void {
  localStorage.setItem(COLLAPSED_DAYS_KEY, JSON.stringify(collapsedDays));
}

function readCollapsedSettingsSections(): Set<number> {
  const rawValue = localStorage.getItem(COLLAPSED_SETTINGS_SECTIONS_KEY);
  if (!rawValue) {
    return new Set();
  }

  try {
    const sectionIndexes = JSON.parse(rawValue) as unknown;
    return new Set(
      Array.isArray(sectionIndexes)
        ? sectionIndexes.filter(
            (sectionIndex): sectionIndex is number =>
              typeof sectionIndex === 'number' && Number.isInteger(sectionIndex)
          )
        : []
    );
  } catch {
    return new Set();
  }
}

function saveCollapsedSettingsSections(): void {
  localStorage.setItem(
    COLLAPSED_SETTINGS_SECTIONS_KEY,
    JSON.stringify([...collapsedSettingsSections])
  );
}

function readConfigVersions(): ConfigVersion[] {
  const rawValue = localStorage.getItem(CONFIG_VERSIONS_KEY);
  if (!rawValue) {
    return [];
  }

  try {
    const versions = JSON.parse(rawValue) as ConfigVersion[];
    return Array.isArray(versions) ? versions : [];
  } catch {
    return [];
  }
}

function saveConfigVersion(text: string): ConfigVersion[] {
  const versions = readConfigVersions();
  const nextVersions = [
    {
      id: `${Date.now()}`,
      createdAt: Date.now(),
      text
    },
    ...versions
  ].slice(0, 20);

  localStorage.setItem(CONFIG_VERSIONS_KEY, JSON.stringify(nextVersions));
  return nextVersions;
}

function getCurrentConfigText(): string {
  return (textConfigDraft ?? effectiveConfigText).trim();
}

function getSavedConfigText(): string {
  return effectiveConfigText.trim();
}

function buildConfigDiff(previousText: string, nextText: string): string {
  const previousLines = previousText ? previousText.split(/\r?\n/) : [];
  const nextLines = nextText ? nextText.split(/\r?\n/) : [];
  const previousSet = new Set(previousLines);
  const nextSet = new Set(nextLines);
  const removed = previousLines.filter((line) => !nextSet.has(line)).map((line) => `- ${line}`);
  const added = nextLines.filter((line) => !previousSet.has(line)).map((line) => `+ ${line}`);

  if (!removed.length && !added.length) {
    return 'Изменений нет.';
  }

  return [...removed, ...added].join('\n');
}

function getConfigVersionsMarkup(): string {
  const versions = readConfigVersions();
  if (!versions.length) {
    return '<p class="hint">Версий пока нет. Первая версия появится после сохранения текста.</p>';
  }

  return `
    <ol class="config-versions">
      ${versions
        .map(
          (version) => `
            <li>
              <button class="text-link" data-load-config-version="${version.id}" type="button">
                ${escapeHtml(new Date(version.createdAt).toLocaleString('ru-RU'))}
              </button>
              <span>${version.text.split(/\r?\n/).filter(Boolean).length} строк</span>
            </li>
          `
        )
        .join('')}
    </ol>
  `;
}

function renderSettingsModeTabs(): string {
  return `
    <div class="settings-mode-tabs" aria-label="Формат настроек">
      <button class="settings-mode-tab ${settingsMode === 'ui' ? 'active' : ''}" data-settings-mode="ui" type="button">Параметры</button>
      <button class="settings-mode-tab ${settingsMode === 'text' ? 'active' : ''}" data-settings-mode="text" type="button">Конфиг</button>
    </div>
  `;
}

function formatSettingValue(value: unknown): string {
  if (value === '' || value === null || value === undefined) {
    return 'режим по умолчанию yt-dlp';
  }

  return String(value);
}

function renderSettingVariants(option: SettingsOption): string {
  if (option.kind === 'select') {
    return option.options
      .map(
        (item) =>
          `<div><strong>${escapeHtml(item.label)}</strong>: ${escapeHtml(item.value || 'режим по умолчанию yt-dlp')}</div>`
      )
      .join('');
  }

  if (option.kind === 'exclusive') {
    return option.choices
      .map(
        (choice) =>
          `<div><strong>${escapeHtml(choice.label)}</strong>: этот режим будет применён</div>`
      )
      .join('');
  }

  return '';
}

function renderSettingHelp(option: SettingsOption): string {
  const currentValue =
    option.kind === 'exclusive' ? getExclusiveChoiceValue(option) : settings[option.key];
  const currentText =
    option.kind === 'checkbox'
      ? currentValue
        ? 'включено'
        : 'выключено'
      : formatSettingValue(currentValue);
  const variants = renderSettingVariants(option);

  return `<span class="settings-help">
    <button class="settings-help-button" type="button" aria-label="Пояснение настройки">?</button>
    <span class="settings-help-tooltip" role="tooltip">
      <strong>Что делает:</strong> ${escapeHtml(option.description)}<br />
      <strong>Сейчас:</strong> ${escapeHtml(currentText)}<br />
      <strong>Пример:</strong> <code>${escapeHtml(option.original)}</code>
      ${variants ? `<br /><strong>Варианты:</strong>${variants}` : ''}
    </span>
  </span>`;
}

function renderOriginalTextButton(option: SettingsOption): string {
  return `<button class="eng-help" type="button" title="${escapeHtml(option.original)}" aria-label="Показать оригинальный текст опции" data-original-text="${escapeHtml(option.original)}" aria-expanded="false">&lt;/&gt;</button><span class="eng-help-text" hidden></span>${renderSettingHelp(option)}`;
}

function renderRawOptionLabel(option: SettingsOption): string {
  const optionKey = option.kind === 'exclusive' ? option.id : String(option.key);
  return settings.customizedOptionKeys.includes(optionKey)
    ? ''
    : '<span class="settings-option-raw">raw</span>';
}

function getExclusiveChoiceValue(option: Extract<SettingsOption, { kind: 'exclusive' }>): string {
  if (option.id === 'cookies-source') {
    return cookiesSource;
  }

  return (
    option.choices.find((choice) => choice.isActive(settings))?.value ?? option.choices[0].value
  );
}

function isSettingsOptionVisible(option: SettingsOption): boolean {
  if (option.kind === 'exclusive') {
    return true;
  }

  if (option.key === 'cookiesFromBrowser') {
    return cookiesSource === 'browser';
  }

  if (option.key === 'cookiesFile') {
    return cookiesSource === 'file';
  }

  return true;
}

function isSettingsOptionMatching(option: SettingsOption, query: string): boolean {
  if (!query) {
    return true;
  }

  const searchableText = [
    option.label,
    option.description,
    option.original,
    ...(option.kind === 'select'
      ? option.options.map((item) => `${item.label} ${item.value}`)
      : []),
    ...(option.kind === 'exclusive'
      ? option.choices.map((item) => `${item.label} ${item.value}`)
      : []),
    ...(option.kind === 'browser-cookies'
      ? COOKIES_BROWSERS.map((item) => `${item.label} ${item.value}`)
      : [])
  ]
    .join(' ')
    .toLocaleLowerCase();

  return searchableText.includes(query);
}

/** Раскрывает категорию настройки и прокручивает к ней после смены вкладки. */
function revealSettingsSection(optionId: string): void {
  const sectionIndex = SETTINGS_OPTION_GROUPS.findIndex((group) =>
    group.options.some(
      (option) => (option.kind === 'exclusive' ? option.id : option.key) === optionId
    )
  );
  if (sectionIndex < 0) {
    return;
  }

  category = sectionIndex;
  collapsedSettingsSections.delete(category);
  saveCollapsedSettingsSections();
  render();
  const section = document.querySelector<HTMLElement>(`[data-settings-section="${sectionIndex}"]`);
  section?.scrollIntoView({ block: 'start' });
}

function renderSettingsSearch(): string {
  return `
<div class="find">${icon('search')}<input id="settings-search" type="search" value="${escapeHtml(settingsSearchQuery)}" aria-label="Поиск настроек" placeholder="Поиск настроек" autocomplete="off"/>    </div>
  `;
}

function renderSelectOptions(
  options: Array<{ label: string; value: string }>,
  currentValue: string
): string {
  return options
    .map(
      (item) =>
        `<option value="${escapeHtml(item.value)}" ${item.value === currentValue ? 'selected' : ''}>${escapeHtml(item.label)}</option>`
    )
    .join('');
}

function renderCookiesSourceWarning(
  option: Extract<SettingsOption, { kind: 'exclusive' }>
): string {
  if (option.id !== 'cookies-source') {
    return '';
  }

  if (cookiesSource === 'browser' && !settings.cookiesFromBrowser.trim()) {
    return '<p class="settings-warning">Опция не будет применена, пока не выбран браузер.</p>';
  }

  if (cookiesSource === 'file' && !settings.cookiesFile.trim()) {
    return '<p class="settings-warning">Опция не будет применена, пока не выбран файл.</p>';
  }

  return '';
}

function renderBrowserCookiesOption(
  option: Extract<SettingsOption, { kind: 'browser-cookies' }>
): string {
  const spec = parseBrowserCookies(settings.cookiesFromBrowser);
  const isKnownBrowser = COOKIES_BROWSERS.some((browser) => browser.value === spec.browser);
  const browserOptions = [
    { label: 'Не выбрано', value: '' },
    ...COOKIES_BROWSERS,
    ...(spec.browser && !isKnownBrowser ? [{ label: spec.browser, value: spec.browser }] : [])
  ];

  return `
    <div class="settings-option">
      <div class="settings-option-copy">
        <label class="settings-option-title" for="setting-${String(option.key)}">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</label>
        <span class="settings-option-description">${escapeHtml(option.description)}</span>
        ${renderRawOptionLabel(option)}
      </div>
      <div class="settings-browser-cookies">
        <select id="setting-${String(option.key)}" data-cookies-browser-part="browser">
          ${renderSelectOptions(browserOptions, spec.browser)}
        </select>
        ${
          spec.browser
            ? `<div class="settings-path-row">
                <input data-cookies-browser-part="profile" type="text" value="${escapeHtml(spec.profile)}" placeholder="Профиль по умолчанию или путь к папке профиля" />
                <button class="ghost bordered" data-choose-setting-path="${String(option.key)}" type="button">Выбрать</button>
              </div>`
            : ''
        }
        ${
          spec.browser === 'firefox'
            ? `<input data-cookies-browser-part="container" type="text" value="${escapeHtml(spec.container)}" placeholder="Контейнер Firefox (none — без контейнера)" />`
            : ''
        }
        <span class="settings-option-hint">Закройте браузер перед импортом.${
          spec.browser === 'firefox'
            ? ' Папка профиля должна содержать <code>cookies.sqlite</code>; если база не найдена, выбран не тот профиль.'
            : ''
        }</span>
      </div>
    </div>
  `;
}

function renderSettingsOption(option: SettingsOption): string {
  if (option.kind === 'browser-cookies') {
    return renderBrowserCookiesOption(option);
  }

  if (option.kind === 'exclusive') {
    return `
      <div class="settings-option">
        <div class="settings-option-copy">
          <label class="settings-option-title" for="setting-exclusive-${option.id}">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</label>
          <span class="settings-option-description">${escapeHtml(option.description)}</span>
          ${renderRawOptionLabel(option)}
        </div>
        <select id="setting-exclusive-${option.id}" data-setting-exclusive="${option.id}">
          ${renderSelectOptions(option.choices, getExclusiveChoiceValue(option))}
        </select>
        ${renderCookiesSourceWarning(option)}
      </div>
    `;
  }

  const value = settings[option.key];

  if (option.kind === 'checkbox') {
    return `
      <label class="settings-option">
        <input data-setting-checkbox="${String(option.key)}" type="checkbox" ${value ? 'checked' : ''} />
        <span class="settings-option-copy">
          <span class="settings-option-title">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</span>
          <span class="settings-option-description">${escapeHtml(option.description)}</span>
          ${renderRawOptionLabel(option)}
        </span>
      </label>
    `;
  }

  if (option.kind === 'select') {
    return `
      <div class="settings-option">
        <div class="settings-option-copy">
          <label class="settings-option-title" for="setting-${String(option.key)}">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</label>
          <span class="settings-option-description">${escapeHtml(option.description)}</span>
          ${renderRawOptionLabel(option)}
        </div>
        <select id="setting-${String(option.key)}" data-setting-input="${String(option.key)}">
          ${renderSelectOptions(option.options, String(value ?? ''))}
        </select>
      </div>
    `;
  }

  const inputType = option.kind === 'number' ? 'number' : 'text';
  const min = option.kind === 'number' && option.min !== undefined ? ` min="${option.min}"` : '';
  const max = option.kind === 'number' && option.max !== undefined ? ` max="${option.max}"` : '';
  const pathDatalist = option.kind === 'path' ? ` list="path-suggestions"` : '';

  return `
    <div class="settings-option">
      <div class="settings-option-copy">
        ${option.key === 'maxConcurrentDownloads' ? `<span class="settings-option-title" id="parallel-label">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</span>` : `<label class="settings-option-title" for="setting-${String(option.key)}">${escapeHtml(option.label)} ${renderOriginalTextButton(option)}</label>`}
        <span class="settings-option-description">${escapeHtml(option.description)}</span>
        ${renderRawOptionLabel(option)}
      </div>
      <div class="${option.kind === 'path' ? 'settings-path-row' : ''}">
        ${option.key === 'maxConcurrentDownloads' ? renderSteps() : ''}<input ${option.key === 'maxConcurrentDownloads' ? 'hidden' : ''} id="setting-${String(option.key)}" data-setting-input="${String(option.key)}" type="${inputType}" value="${escapeHtml(String(value ?? ''))}" placeholder="${escapeHtml(option.placeholder ?? '')}"${min}${max}${pathDatalist} />
        ${
          option.kind === 'path'
            ? `<button class="ghost bordered" data-choose-setting-path="${String(option.key)}" type="button">Выбрать</button>`
            : ''
        }
      </div>
    </div>
  `;
}

function isSettingsUtilitySectionMatching(query: string, keywords: string[]): boolean {
  if (!query) {
    return true;
  }

  return keywords.join(' ').toLocaleLowerCase().includes(query);
}

function renderSettingsUiPanel(): string {
  const query = settingsSearchQuery.trim().toLocaleLowerCase();
  const renderedGroups = SETTINGS_OPTION_GROUPS.map((group, index) => {
    if (!query && index !== category) return '';
    const visibleOptions = group.options.filter(
      (option) => isSettingsOptionVisible(option) && isSettingsOptionMatching(option, query)
    );

    if (!visibleOptions.length) {
      return '';
    }

    return `
      <details class="panel settings-panel settings-list-panel settings-group" data-settings-section="${index}" ${query || !collapsedSettingsSections.has(index) ? 'open' : ''}>
        <summary class="section-head">
          <h2>${escapeHtml(group.title)}</h2>
          <span>${query ? `${visibleOptions.length} из ` : ''}${group.options.length} опций</span>
        </summary>
        <div class="settings-options">
          ${visibleOptions.map((option) => renderSettingsOption(option)).join('')}
        </div>
      </details>
    `;
  }).join('');

  const showYtdlpBinarySection =
    (query.length > 0 || category === binaryCategory) &&
    isSettingsUtilitySectionMatching(query, [
      'Бинарник yt-dlp',
      'поиск и установка',
      'найти yt-dlp',
      'проверить последнюю версию',
      'выбрать файл yt-dlp',
      'обновить выбранный yt-dlp',
      'установить stable',
      'установить nightly',
      settings.ytdlpPath,
      ytdlpBinaryInfo.path || ''
    ]);
  const showApplicationUpdateSection =
    (query.length > 0 || category === applicationCategory) &&
    isSettingsUtilitySectionMatching(query, [
      'Обновление приложения',
      'версия приложения',
      'новая версия',
      'проверить сейчас',
      'список изменений',
      'github',
      'скачать',
      'установить и перезапустить'
    ]);
  const showClearHistoryButton =
    (query.length > 0 || category === applicationCategory) &&
    isSettingsUtilitySectionMatching(query, ['Очистить историю', 'история']);
  const showAgentApiSection =
    (query.length > 0 || category === agentCategory) &&
    isSettingsUtilitySectionMatching(query, [
      'API для ИИ-агентов',
      'mcp',
      'claude',
      'codex',
      'gemini',
      'http',
      'токен',
      'ии-агенты'
    ]);

  const ytdlpBinarySectionMarkup = showYtdlpBinarySection
    ? `
      <section class="panel settings-panel settings-list-panel" id="settings-ytdlp-binary">
        <div class="section-head">
          <h2>Бинарник yt-dlp</h2>
          <span>поиск и установка</span>
        </div>
        <div class="inherited-box">
          ${
            settings.ytdlpPath
              ? `
                <p>Выбранный файл: ${escapeHtml(settings.ytdlpPath)}</p>
                <p>Версия yt-dlp: ${escapeHtml(ytdlpBinaryInfo.version || 'не определена')}</p>
              `
              : `
                <p>Файл для обновления не выбран.</p>
                <p>Для скачивания используется найденный в системе yt-dlp: ${escapeHtml(ytdlpBinaryInfo.path || 'не найден')}.</p>
              `
          }
          <p>Последняя версия ${escapeHtml(settings.ytdlpReleaseChannel)}: ${escapeHtml(ytdlpLatestReleaseVersion || 'не проверена')}.</p>
        </div>
        <div class="modal-actions">
          <button class="ghost bordered" id="find-ytdlp-binaries" type="button" ${isYtdlpUpdateInProgress ? 'disabled' : ''}>Найти yt-dlp</button>
          <button class="ghost bordered" id="check-ytdlp-latest-release" type="button" ${isYtdlpLatestReleaseCheckInProgress ? 'disabled' : ''}>${isYtdlpLatestReleaseCheckInProgress ? 'Проверка…' : 'Проверить последнюю версию'}</button>
          <button class="ghost bordered" id="choose-ytdlp-binary" type="button" ${isYtdlpUpdateInProgress ? 'disabled' : ''}>Выбрать файл yt-dlp</button>
          <button class="ghost bordered" id="reset-ytdlp-binary" type="button" ${settings.ytdlpPath ? '' : 'hidden'}>Сбросить выбор</button>
          <button class="primary" id="update-ytdlp-binary" type="button" ${isYtdlpUpdateInProgress || !settings.ytdlpPath ? 'disabled' : ''}>${isYtdlpUpdateInProgress ? 'Обновление…' : 'Обновить выбранный yt-dlp'}</button>
        </div>
        <div class="modal-actions">
          <button class="ghost bordered" data-install-ytdlp-channel="stable" type="button" ${isYtdlpUpdateInProgress ? 'disabled' : ''}>Установить stable</button>
          <button class="ghost bordered" data-install-ytdlp-channel="nightly" type="button" ${isYtdlpUpdateInProgress ? 'disabled' : ''}>Установить nightly</button>
        </div>
        ${renderYtdlpCandidates()}
      </section>
    `
    : '';
  const clearHistoryMarkup = showClearHistoryButton
    ? '<button class="danger" id="clear-history" type="button">Очистить историю</button>'
    : '';
  const hasAnyMatches =
    Boolean(renderedGroups) ||
    showYtdlpBinarySection ||
    showAgentApiSection ||
    showApplicationUpdateSection ||
    showClearHistoryButton;

  return `
    <nav class="categories">${renderSettingsSearch()}${settingsNavigation.map((section, i) => `<button type="button" data-cat="${i}" aria-pressed="${!query && category === i}">${icon(section.icon)}${section.label}</button>`).join('')}</nav><section class="settings-list">

      <datalist id="path-suggestions">
        <option value="${escapeHtml(settings.downloadDir)}"></option>
        <option value="~/Downloads"></option>
        <option value="~/Desktop"></option>
        <option value="/tmp"></option>
      </datalist>
      ${renderedGroups}
      ${ytdlpBinarySectionMarkup}
      <div ${showAgentApiSection ? '' : 'hidden'}>${renderAgentApiSettingsSection()}</div>
      <div ${showApplicationUpdateSection ? '' : 'hidden'}>${renderApplicationUpdateSettingsSection()}</div>
      ${clearHistoryMarkup}
      ${hasAnyMatches ? '' : '<p class="settings-search-empty">Ничего не найдено.</p>'}
    </section>
  `;
}

/** Рендерит найденные исполняемые файлы, чтобы пользователь выбрал версию осознанно. */
function renderYtdlpCandidates(): string {
  if (!ytdlpCandidates.length) {
    return '';
  }

  return `
    <ul class="ytdlp-candidates" aria-label="Найденные бинарники yt-dlp">
      ${ytdlpCandidates
        .map(
          (candidate) => `
            <li>
              <span>${escapeHtml(candidate.path || '')} · ${escapeHtml(candidate.version || 'версия не определена')} · ${candidate.source === 'app-managed' ? 'управляется Savvy' : 'системный'}</span>
              <button class="ghost bordered" data-use-ytdlp-binary="${escapeHtml(candidate.path || '')}" type="button">Использовать</button>
            </li>
          `
        )
        .join('')}
    </ul>
  `;
}

function getMcpScriptPath(): string {
  return agentApiStatus?.mcpScriptPath ?? 'resources/mcp/savvy-mcp.mjs';
}

function renderAgentApiStatusBox(): string {
  const status = agentApiStatus;
  const mcpScriptPath = getMcpScriptPath();
  const statusText = !settings.agentApiEnabled
    ? 'Отключён'
    : status?.running && status.baseUrl
      ? `Запущен на ${status.baseUrl}`
      : status?.errorMessage
        ? `Ошибка: ${status.errorMessage}`
        : 'Запускается…';

  return `
    <p>Состояние: ${escapeHtml(statusText)}</p>
    ${status?.mcpHttpUrl ? `<p>MCP HTTP: ${escapeHtml(status.mcpHttpUrl)}</p>` : ''}
    <p>MCP-мост (stdio): ${escapeHtml(mcpScriptPath)}</p>
  `;
}

const AGENT_MCP_TARGETS: Array<{
  target: 'claude' | 'codex' | 'gemini';
  label: string;
  buttonId: string;
  defaultConfigPath: string;
}> = [
  {
    target: 'claude',
    label: 'Claude',
    buttonId: 'install-claude-mcp-config',
    defaultConfigPath: '~/.claude.json'
  },
  {
    target: 'codex',
    label: 'Codex',
    buttonId: 'install-codex-mcp-config',
    defaultConfigPath: '~/.codex/config.toml'
  },
  {
    target: 'gemini',
    label: 'Gemini',
    buttonId: 'install-gemini-mcp-config',
    defaultConfigPath: '~/.gemini/settings.json'
  }
];

function renderAgentMcpTargetRow(item: (typeof AGENT_MCP_TARGETS)[number]): string {
  const targetConfig = settings.agentMcpConfigs?.[item.target] ?? {
    binaryPath: '',
    configPath: ''
  };

  return `
    <div class="inherited-box">
      <div class="section-head">
        <strong>${item.label}</strong>
        <button class="ghost bordered" id="${item.buttonId}" type="button">Добавить в ${item.label}</button>
      </div>
      <div class="settings-grid">
        <div class="field">
          <label for="mcp-binary-path-${item.target}">Бинарник Node / CLI</label>
          <input id="mcp-binary-path-${item.target}" type="text" value="${escapeHtml(targetConfig.binaryPath)}" placeholder="node" />
        </div>
        <div class="field">
          <label for="mcp-config-path-${item.target}">Путь к конфигу</label>
          <input id="mcp-config-path-${item.target}" type="text" value="${escapeHtml(targetConfig.configPath)}" placeholder="${item.defaultConfigPath}" />
        </div>
      </div>
    </div>
  `;
}

/** Секция настроек: локальный HTTP/MCP-сервер для Claude, Codex, Gemini и других ИИ-агентов. */
function renderAgentApiSettingsSection(): string {
  return `
    <section class="panel settings-panel settings-list-panel">
      <div class="section-head">
        <h2>API для ИИ-агентов (MCP)</h2>
        <span>Claude, Codex, Gemini</span>
      </div>
      <label class="settings-option">
        <input data-setting-checkbox="agentApiEnabled" type="checkbox" ${settings.agentApiEnabled ? 'checked' : ''} />
        <span class="settings-option-copy">
          <span class="settings-option-title">Локальный сервер для ИИ-агентов</span>
          <span class="settings-option-description">Позволяет Claude, Codex, Gemini и локальным скриптам запускать скачивание и отслеживать очередь через Savvy.</span>
        </span>
      </label>
      <label class="settings-option">
        <input data-setting-checkbox="agentApiHeadless" type="checkbox" ${settings.agentApiHeadless ? 'checked' : ''} />
        <span class="settings-option-copy">
          <span class="settings-option-title">Фоновый режим (headless)</span>
          <span class="settings-option-description">Запускать Savvy без окна и не завершать работу при его закрытии, чтобы локальный API и MCP оставались доступны.</span>
        </span>
      </label>
      <div class="inherited-box" id="agent-api-status-box">
        ${renderAgentApiStatusBox()}
      </div>
      ${AGENT_MCP_TARGETS.map((item) => renderAgentMcpTargetRow(item)).join('')}
      <div class="modal-actions">
        <button class="ghost bordered" id="enter-headless-mode" type="button">Свернуть в фон (headless)</button>
        <button class="ghost bordered" id="regenerate-agent-api-token" type="button">Обновить токен</button>
      </div>
    </section>
  `;
}

/** Секция настроек: версия, действие текущего этапа, ручная проверка и список изменений. */
function renderApplicationUpdateSettingsSection(): string {
  const update = applicationUpdate;
  const hasUpdate = update !== null && update.status !== 'idle';
  const isChecking = isApplicationUpdateCheckInProgress;

  return `
    <section class="panel settings-panel settings-list-panel">
      <div class="section-head">
        <h2>Обновление приложения</h2>
      </div>
      <div class="inherited-box">
        <p>Версия приложения: ${escapeHtml(update?.currentVersion ?? 'не определена')}</p>
        ${update && hasUpdate && update.version ? `<p>Новая версия: ${escapeHtml(update.version)}</p>` : ''}
        ${update?.status === 'downloading' ? renderApplicationUpdateProgress(update.downloadPercent) : ''}
        ${update?.status === 'error' && update.errorMessage ? `<p class="settings-warning">${escapeHtml(update.errorMessage)}</p>` : ''}
        ${applicationUpdateCheckError ? `<p class="settings-warning">${escapeHtml(applicationUpdateCheckError)}</p>` : ''}
      </div>
      <div class="modal-actions">
        ${update && hasUpdate ? renderApplicationUpdatePrimaryAction(update) : ''}
        ${update?.releaseUrl && !update.requiresManualDownload ? '<button class="ghost bordered" id="open-application-release" type="button">Открыть на GitHub</button>' : ''}
        <button class="ghost bordered" id="check-application-update" type="button" ${isChecking ? 'disabled' : ''}>${isChecking ? 'Проверка…' : 'Проверить сейчас'}</button>
      </div>
      ${update && hasUpdate ? renderApplicationUpdateChanges(update) : ''}
    </section>
  `;
}

/** Основная кнопка секции выполняет то же действие, что и клик по иконке в topbar. */
function renderApplicationUpdatePrimaryAction(update: ApplicationUpdateState): string {
  if (update.status === 'downloading') {
    return '<button class="primary" type="button" disabled>Скачивание…</button>';
  }

  if (update.status === 'downloaded') {
    return '<button class="primary" data-application-update-action type="button">Установить и перезапустить</button>';
  }

  return `<button class="primary" data-application-update-action type="button">${getApplicationUpdatePrimaryLabel(update)}</button>`;
}

function getApplicationUpdatePrimaryLabel(update: ApplicationUpdateState): string {
  if (update.requiresManualDownload && update.releaseUrl) {
    return 'Открыть релиз';
  }

  return update.status === 'error' ? 'Повторить' : 'Скачать';
}

function renderApplicationUpdateProgress(downloadPercent: number | null): string {
  const percent = getApplicationUpdatePercent(downloadPercent);

  return `
    <div class="application-update-progress-row">
      <span class="progress-track" aria-label="Прогресс">
        <span class="progress-fill" style="width: ${percent}%"></span>
      </span>
      <span class="progress-value">${percent}%</span>
    </div>
  `;
}

/** Сворачиваемый полный список изменений; состояние открытия сохраняется между перерисовками. */
function renderApplicationUpdateChanges(update: ApplicationUpdateState): string {
  return `
    <details class="application-update-details" id="application-update-changes" ${isApplicationUpdateChangesOpen ? 'open' : ''}>
      <summary>Список изменений</summary>
      ${update.changes.length ? renderReleaseChangeList(update.changes) : '<p class="hint">Список изменений недоступен</p>'}
    </details>
  `;
}

function renderSettingsTextPanel(): string {
  const currentText = getCurrentConfigText();
  const savedText = getSavedConfigText();
  const isDirty = currentText !== savedText;
  const versions = readConfigVersions();
  const previousText = versions.at(0)?.text ?? savedText;

  return `
    <section class="settings-grid text-config-grid">
      <div class="panel settings-panel">
        <div class="section-head">
          <h2>yt-dlp.conf</h2>
          <span>${isDirty ? 'есть изменения' : 'сохранено'}</span>
        </div>
        <textarea class="config-textarea" id="text-config-input" spellcheck="false" placeholder="--extract-audio&#10;--audio-format mp3">${escapeHtml(currentText)}</textarea>
        <div class="modal-actions">
          <button type="button" class="ghost bordered" data-import>Импорт файла</button><button class="ghost bordered" id="reset-text-config" type="button">Сбросить</button>
          <button class="primary" id="save-text-config" type="button" ${isDirty && !pendingSettingsUpdates ? '' : 'disabled'}>Сохранить</button>
        </div>
      </div>
      <div class="settings-stack">
        <div class="panel settings-panel">
          <div class="section-head">
            <h2>Изменения</h2>
            <span>с предыдущей версией</span>
          </div>
          <pre class="options-preview diff-preview" id="config-diff">${escapeHtml(buildConfigDiff(previousText, currentText))}</pre>
        </div>
        <div class="panel settings-panel">
          <div class="section-head">
            <h2>Версии</h2>
            <span>${versions.length}</span>
          </div>
          ${getConfigVersionsMarkup()}
        </div>
      </div>
    </section>
  `;
}

function getCustomizedOptionKeys(partialSettings: Partial<AppSettings>): string[] {
  const customizedKeys = new Set(settings.customizedOptionKeys ?? []);
  const changedKeys = new Set(Object.keys(partialSettings));

  SETTINGS_OPTION_GROUPS.flatMap((group) => group.options).forEach((option) => {
    const optionKey = option.kind === 'exclusive' ? option.id : String(option.key);
    const isDirectlyChanged = changedKeys.has(optionKey);
    const isChoiceChanged =
      option.kind === 'exclusive' &&
      option.choices.some((choice) =>
        Object.keys(choice.patch).some((key) => changedKeys.has(key))
      );

    if (isDirectlyChanged || isChoiceChanged) {
      customizedKeys.add(optionKey);
    }
  });

  if (partialSettings.inlineConfigText !== undefined) {
    SETTINGS_OPTION_GROUPS.flatMap((group) => group.options).forEach((option) => {
      customizedKeys.add(option.kind === 'exclusive' ? option.id : String(option.key));
    });
  }

  return [...customizedKeys];
}

async function updateLocalSettings(partialSettings: Partial<AppSettings>): Promise<void> {
  pendingSettingsUpdates++;
  refreshTextConfigState();
  try {
    await persistSettings(partialSettings);
  } finally {
    pendingSettingsUpdates--;
    refreshTextConfigState();
  }
}

async function persistSettings(partialSettings: Partial<AppSettings>): Promise<void> {
  const nextSettings: AppSettings = {
    ...settings,
    ...partialSettings,
    customizedOptionKeys: getCustomizedOptionKeys(partialSettings),
    maxConcurrentDownloads: Math.max(
      1,
      Math.min(
        8,
        Math.floor(
          Number(partialSettings.maxConcurrentDownloads ?? settings.maxConcurrentDownloads)
        )
      )
    ),
    concurrentFragments: Math.max(
      1,
      Math.min(
        16,
        Math.floor(Number(partialSettings.concurrentFragments ?? settings.concurrentFragments))
      )
    )
  };

  const savedSettings = await window.ytdlp.updateSettings(nextSettings);
  const currentMcpConfigs = settings.agentMcpConfigs;
  settings = {
    ...savedSettings,
    agentMcpConfigs:
      currentMcpConfigs === nextSettings.agentMcpConfigs
        ? savedSettings.agentMcpConfigs
        : currentMcpConfigs
  };
  [effectiveOptionsPreview, effectiveConfigText, agentApiStatus] = await Promise.all([
    window.ytdlp.getEffectiveOptionsPreview(),
    window.ytdlp.getEffectiveConfigText(),
    window.ytdlp.getAgentApiStatus()
  ]);
  refreshSettingsPanelView();
}

function refreshSettingsPanelView(): void {
  if (currentTab !== 'settings') {
    return;
  }

  const optionsPreview = document.querySelector<HTMLElement>('#effective-options-preview');

  if (optionsPreview) {
    optionsPreview.textContent = effectiveOptionsPreview || 'Без дополнительных аргументов';
  }

  const agentApiStatusBox = document.querySelector<HTMLElement>('#agent-api-status-box');
  if (agentApiStatusBox) {
    agentApiStatusBox.innerHTML = renderAgentApiStatusBox();
  }

  if (settingsMode === 'text' && textConfigDraft === null) {
    render();
  }
}

function renderSettingsPanel(): string {
  return `
    <section class="settings-screen">
      <details class="panel settings-panel command-preview-panel">
        <summary class="command-preview-summary">
          <span>
            <strong>Итоговая команда</strong>
            <small>Перед ссылкой</small>
          </span>
          <span class="command-preview-hint">Показать</span>
        </summary>
        <pre class="options-preview" id="effective-options-preview">${escapeHtml(
          effectiveOptionsPreview || 'Без дополнительных аргументов'
        )}</pre>
      </details>
      ${settingsMessage ? `<p role="status" class="hint">${escapeHtml(settingsMessage)}</p>` : ''}

<div class="prefhead"><h2>Настройки</h2>${renderSettingsModeTabs()}<button type="button" class="cmd" aria-pressed="${showCmd}">${icon('code')} Команда</button></div>
      ${settingsMode === 'ui' ? renderSettingsUiPanel() : renderSettingsTextPanel()}
    </section>
  `;
}

function renderConfigModal(): string {
  if (!isConfigModalOpen) {
    return '';
  }

  return `
    <div class="modal-backdrop" role="presentation">
      <section class="modal" role="dialog" aria-modal="true" aria-labelledby="config-modal-title">
        <div class="section-head">
          <h2 id="config-modal-title">Config yt-dlp</h2>
          <button class="ghost bordered" id="close-config-modal" type="button">Закрыть</button>
        </div>
        <textarea id="inline-config-text" spellcheck="false" placeholder="Например:&#10;--extract-audio&#10;--audio-format mp3">${escapeHtml(
          settings.inlineConfigText
        )}</textarea>
        <div class="modal-actions">
          <button class="ghost bordered" id="clear-inline-config" type="button">Очистить</button>
          <button class="primary" id="save-inline-config" type="button">Сохранить</button>
        </div>
      </section>
    </div>
  `;
}

function getDayKey(dateValue: string | number | Date): string {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function formatDayLabel(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const todayKey = getDayKey(today);
  const yesterdayKey = getDayKey(yesterday);

  if (dayKey === todayKey) {
    return 'Сегодня';
  }

  if (dayKey === yesterdayKey) {
    return 'Вчера';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

function groupQueueByDay(tasks: DownloadTask[]): Array<{
  dayKey: string;
  label: string;
  tasks: DownloadTask[];
  doneCount: number;
  failedCount: number;
  totalCount: number;
}> {
  const groups = new Map<string, DownloadTask[]>();

  tasks.forEach((task) => {
    const dayKey = getDayKey(task.createdAt);
    const existingGroup = groups.get(dayKey);

    if (existingGroup) {
      existingGroup.push(task);
      return;
    }

    groups.set(dayKey, [task]);
  });

  return [...groups.entries()]
    .sort(([leftDayKey], [rightDayKey]) => rightDayKey.localeCompare(leftDayKey))
    .map(([dayKey, groupedTasks]) => {
      const sortedTasks = [...groupedTasks].sort(
        (leftTask, rightTask) => rightTask.createdAt - leftTask.createdAt
      );
      const doneCount = sortedTasks.filter((task) => task.status === 'done').length;
      const failedCount = sortedTasks.filter((task) => task.status === 'failed').length;

      return {
        dayKey,
        label: formatDayLabel(dayKey),
        tasks: sortedTasks,
        doneCount,
        failedCount,
        totalCount: sortedTasks.length
      };
    });
}

function groupTasksByUrl(tasks: DownloadTask[]): Array<{
  url: string;
  tasks: DownloadTask[];
}> {
  const groups = new Map<string, DownloadTask[]>();

  tasks.forEach((task) => {
    const existingGroup = groups.get(task.url);

    if (existingGroup) {
      existingGroup.push(task);
      return;
    }

    groups.set(task.url, [task]);
  });

  return [...groups.entries()].map(([url, groupedTasks]) => ({ url, tasks: groupedTasks }));
}

function getUrlGroupKey(dayKey: string, url: string): string {
  return `${dayKey}:${url}`;
}

function getUrlGroupProgress(tasks: DownloadTask[]): string {
  const progressValues = tasks
    .map((task) => task.progress)
    .filter((progress): progress is number => typeof progress === 'number');

  if (!progressValues.length) {
    return '—';
  }

  const progress =
    progressValues.reduce((total, value) => total + value, 0) / progressValues.length;
  return `${progress.toFixed(1)}%`;
}

function getUrlGroupStatus(tasks: DownloadTask[]): DownloadTask['status'] {
  if (tasks.some((task) => task.status === 'running')) {
    return 'running';
  }

  if (tasks.some((task) => task.status === 'queued')) {
    return 'queued';
  }

  if (tasks.some((task) => task.status === 'done')) {
    return 'done';
  }

  return 'failed';
}

function getUrlGroupTitle(url: string, tasks: DownloadTask[]): string {
  const successfulTask = tasks.find(
    (task) => task.status === 'done' && task.title && task.title !== task.url
  );

  return (
    successfulTask?.title ??
    tasks.find((task) => task.title && task.title !== task.url)?.title ??
    url
  );
}

function getSuccessfulTask(tasks: DownloadTask[]): DownloadTask | undefined {
  return tasks.find((task) => task.status === 'done');
}

function renderTaskMenu(task: DownloadTask): string {
  const canCancel = task.status === 'queued' || task.status === 'running';

  return `
    <div class="task-actions">
      <button class="task-action" data-open-url="${task.id}" type="button">Ссылка</button>
      <button class="task-action" data-open-folder="${task.id}" type="button">Папка</button>
      <button class="task-action" data-open-log="${task.id}" type="button">Лог</button>
      ${canCancel ? `<button class="task-action danger-action" data-cancel-task="${task.id}" type="button">Отменить</button>` : ''}
      ${!canCancel ? `<button class="task-action" data-retry-task="${task.id}" type="button">Снова</button>` : ''}
      ${task.ytdlpUpdateRecommended ? '<button class="task-action" data-recommend-403-update type="button">Обновить yt-dlp</button>' : ''}
      <button class="task-action danger-action" data-remove-task="${task.id}" type="button">Удалить</button>
    </div>
  `;
}

function renderUrlTaskGroupMarkup(
  dayKey: string,
  url: string,
  tasks: DownloadTask[],
  selectedTask: DownloadTask | null,
  forceExpanded = false
): string {
  const groupKey = getUrlGroupKey(dayKey, url);
  const isExpanded = forceExpanded || expandedUrlGroups[groupKey] === true;
  const status = getUrlGroupStatus(tasks);
  const title = getUrlGroupTitle(url, tasks);
  const actionableTask =
    tasks.find((task) => task.status === 'queued' || task.status === 'running') ??
    getSuccessfulTask(tasks) ??
    tasks[0];

  return `
    <div class="task-url-group">
      <div class="task task-url-group-header">
        <button class="task-url-toggle" data-url-group-toggle="${escapeHtml(groupKey)}" type="button">
          <span class="task-day-arrow">${isExpanded ? '▾' : '▸'}</span>
          <span class="task-url-group-body">
            <span class="task-title">${escapeHtml(title)}</span>
            <span class="task-url">${escapeHtml(url)}</span>
          </span>
          <span class="task-url-group-state">
            <span class="task-url-group-count">${tasks.length}</span>
            <span class="progress-value">${getUrlGroupProgress(tasks)}</span>
            <span class="status ${status}">${formatStatus(status)}</span>
          </span>
        </button>
        ${actionableTask ? renderTaskActions(actionableTask) : ''}
      </div>
      <div class="task-url-group-items ${isExpanded ? '' : 'collapsed'}">
        ${isExpanded ? tasks.map((task) => renderTaskMarkup(task, selectedTask)).join('') : ''}
      </div>
    </div>
  `;
}

function renderTaskActions(task: DownloadTask, key = task.id): string {
  const { status, id } = task;
  const primaryAction =
    status === 'running' || status === 'queued'
      ? renderAction('cancel-task', id, 'stop', 'Отменить')
      : status === 'done'
        ? renderAction('open-folder', id, 'folder', 'Открыть папку')
        : renderAction('retry-task', id, 'retry', 'Повторить');
  const expanded = menuTask === key;
  return `
    <div class="quick">
      ${primaryAction}
      <button type="button" data-more="${key}" aria-expanded="${expanded}" aria-label="Действия" title="Действия">${icon('more')}</button>
    </div>
    ${expanded ? `<div class="commands">${renderTaskMenu(task)}</div>` : ''}
  `;
}

function renderTaskMarkup(task: DownloadTask, selected: DownloadTask | null): string {
  const expanded = selected?.id === task.id;
  const running = task.status === 'running';
  const { site, thumbnail, speed, size, extension } = taskPresentation(task);
  const meta = [site, extension, size]
    .filter((value): value is string => !!value)
    .map(escapeHtml)
    .join(' · ');
  const cover = thumbnail
    ? `<img alt="" referrerpolicy="no-referrer" loading="lazy" src="${thumbnail}">`
    : '';
  const progress = Math.round(task.progress ?? 0);
  const status = running
    ? task.progress == null
      ? 'Загрузка'
      : progress + '%'
    : icon(task.status) + ' ' + formatStatus(task.status);
  return `
    <article class="entry ${task.status} ${expanded ? 'opened' : ''}">
      <button type="button" class="item" data-task-id="${task.id}" aria-expanded="${expanded}" title="${escapeHtml(task.url)}">
        <span class="art">${icon('film')}${cover}</span>
        <span class="info">
          <strong>${escapeHtml(task.title || task.url)}</strong>
          <small>${meta}</small>
          ${running ? `<span class="progress-track track"><span class="progress-fill" style="width:${progress}%"></span></span>` : ''}
        </span>
        <span class="status state ${task.status}">${status}${running && speed ? `<small>${escapeHtml(speed)}</small>` : ''}</span>
      </button>
      ${renderTaskActions(task, 'item-' + task.id)}
      ${renderTaskHint(task)}
      ${expanded ? renderTaskLog(task) : ''}
    </article>
  `;
}

function renderTaskListMarkup(tasks: DownloadTask[], selectedTask: DownloadTask | null): string {
  if (!tasks.length) {
    return '<p class="empty">Нет задач для отображения.</p>';
  }

  const isSearching = normalizeSearchQuery(queueSearchQuery).length > 0;
  const renderedGroups = groupQueueByDay(tasks)
    .map((group) => {
      const visibleGroupTasks = filterTasksBySearch(
        filterVisibleTasks(group.tasks, hideInactive),
        queueSearchQuery,
        formatStatus
      );
      if (isSearching && !visibleGroupTasks.length) {
        return '';
      }

      const isCollapsed = !isSearching && collapsedDays[group.dayKey] === true;

      return `
        <section class="task-day-group">
          <div class="task-day-header">
            <button class="task-day-toggle" data-day-toggle="${group.dayKey}" type="button">
              <span class="task-day-arrow">${isCollapsed ? '▸' : '▾'}</span>
              <span class="task-day-label">${escapeHtml(group.label)}</span>
              <span class="task-day-stats" title="Успешно / Ошибки / Всего">
                <span class="task-day-stat done">${group.doneCount}</span>
                <span class="task-day-separator">/</span>
                <span class="task-day-stat failed">${group.failedCount}</span>
                <span class="task-day-separator">/</span>
                <span class="task-day-stat total">${group.totalCount}</span>
              </span>
            </button>
            <label class="task-day-hide-inactive" title="Скрыть неактивные задачи во всех датах">
              <input data-hide-inactive-toggle type="checkbox" ${hideInactive ? 'checked' : ''} />
              <span>Скрыть неактивные</span>
            </label>
          </div>
          <div class="task-day-items ${isCollapsed ? 'collapsed' : ''}">
            ${
              isCollapsed
                ? ''
                : visibleGroupTasks.length
                  ? groupTasksByUrl(visibleGroupTasks)
                      .map((urlGroup) =>
                        urlGroup.tasks.length > 1
                          ? renderUrlTaskGroupMarkup(
                              group.dayKey,
                              urlGroup.url,
                              urlGroup.tasks,
                              selectedTask,
                              isSearching
                            )
                          : renderTaskMarkup(urlGroup.tasks[0], selectedTask)
                      )
                      .join('')
                  : '<p class="empty">Неактивные задачи скрыты.</p>'
            }
          </div>
        </section>
      `;
    })
    .filter(Boolean);

  if (!renderedGroups.length) {
    return '<p class="empty">Ничего не найдено.</p>';
  }

  return renderedGroups.join('');
}

function renderMinimapItem(task: DownloadTask): string {
  const isSelected = task.id === selectedTaskId;
  const title = task.title || task.url;

  return `
    <button class="minimap-item ${isSelected ? 'active' : ''}" data-minimap-task-id="${task.id}" type="button" title="${escapeHtml(title)}">
      <span class="minimap-item-head">
        <span class="minimap-dot ${task.status}"></span>
        <span class="minimap-title">${escapeHtml(title)}</span>
        <span class="progress-value">${formatProgress(task)}</span>
      </span>
      <span class="progress-track minimap-progress-track" aria-hidden="true">
        <span class="progress-fill" style="width: ${typeof task.progress === 'number' ? task.progress : 0}%"></span>
      </span>
    </button>
  `;
}

function renderDownloadsMinimap(tasks: DownloadTask[]): string {
  const emptyText = normalizeSearchQuery(queueSearchQuery) ? 'Ничего не найдено.' : 'Нет задач.';

  return `
    <aside class="panel downloads-minimap" aria-label="Миникарта закачек">
      <div class="section-head">
        <h2>Миникарта</h2>
        <span id="minimap-count">${tasks.length}</span>
      </div>
      <div class="minimap-items" id="minimap-items">
        ${
          tasks.length
            ? tasks.map((task) => renderMinimapItem(task)).join('')
            : `<p class="empty">${emptyText}</p>`
        }
      </div>
    </aside>
  `;
}

/** Раскрывает свёрнутые день/группу ссылки, чтобы выбранная задача стала видимой. */
function revealTaskInTaskList(task: DownloadTask): void {
  const dayKey = getDayKey(task.createdAt);
  collapsedDays[dayKey] = false;
  saveCollapsedDays();

  const sameUrlCount = getVisibleQueue().filter((item) => item.url === task.url).length;
  if (sameUrlCount > 1) {
    expandedUrlGroups[getUrlGroupKey(dayKey, task.url)] = true;
    saveExpandedUrlGroups();
  }
}

/** Выбирает задачу из миникарты и прокручивает список к её карточке. */
function handleMinimapClick(taskId: string | undefined): void {
  const task = taskId ? queue.find((item) => item.id === taskId) : null;
  if (!task) {
    return;
  }

  selectedTaskId = task.id;
  revealTaskInTaskList(task);
  refreshQueueView();
  document
    .querySelector<HTMLElement>(`[data-task-id="${CSS.escape(task.id)}"]`)
    ?.closest('.entry, .task')
    ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function bindMinimapEvents(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-minimap-task-id]').forEach((button) => {
    button.addEventListener('click', () => {
      handleMinimapClick(button.dataset.minimapTaskId);
    });
  });
}

function refreshQueueView(): void {
  if (currentTab !== 'queue') {
    return;
  }

  const queueCount = document.querySelector<HTMLElement>('#queue-count');
  const queueMetaDir = document.querySelector<HTMLElement>('#queue-download-dir');
  const queueMetaConcurrent = document.querySelector<HTMLElement>('#queue-concurrent');
  const queueMessage = document.querySelector<HTMLElement>('#queue-message');
  const taskList = document.querySelector<HTMLElement>('#task-list');

  if (!queueCount || !queueMetaDir || !queueMetaConcurrent || !queueMessage || !taskList) {
    render();
    return;
  }

  const visibleQueue = getVisibleQueue();
  const selectedTask = selectedTaskId
    ? (queue.find((task) => task.id === selectedTaskId) ?? null)
    : null;
  const previousScrollTop = taskList.scrollTop;
  const previousTaskLogScrollState = captureTaskLogScrollState(taskList);

  queueCount.textContent = formatQueueCount(visibleQueue);
  queueMetaDir.textContent = `Папка: ${settings.downloadDir || 'не выбрана'}`;
  queueMetaConcurrent.textContent = `Параллельно: ${settings.maxConcurrentDownloads}`;
  const queueSearchInput = document.querySelector<HTMLInputElement>('#queue-search');
  const queueSearchClear = document.querySelector<HTMLButtonElement>('#queue-search-clear');
  if (
    queueSearchInput &&
    document.activeElement !== queueSearchInput &&
    queueSearchInput.value !== queueSearchQuery
  ) {
    queueSearchInput.value = queueSearchQuery;
  }
  if (queueSearchClear) {
    queueSearchClear.hidden = !queueSearchQuery;
  }
  queueMessage.innerHTML = addMessage ? escapeHtml(addMessage) : '';
  queueMessage.style.display = addMessage ? 'block' : 'none';
  taskList.innerHTML = renderTaskListMarkup(filterByStatus(queue), selectedTask);
  taskList.scrollTop = previousScrollTop;
  restoreTaskLogScrollState(taskList, previousTaskLogScrollState);

  const minimapCount = document.querySelector<HTMLElement>('#minimap-count');
  const minimapItems = document.querySelector<HTMLElement>('#minimap-items');
  const minimapEmptyText = normalizeSearchQuery(queueSearchQuery)
    ? 'Ничего не найдено.'
    : 'Нет задач.';

  if (minimapCount && minimapItems) {
    minimapCount.textContent = String(visibleQueue.length);
    minimapItems.innerHTML = visibleQueue.length
      ? visibleQueue.map((task) => renderMinimapItem(task)).join('')
      : `<p class="empty">${minimapEmptyText}</p>`;
    bindMinimapEvents();
  }

  bindQueueTaskEvents();
  bindQueueGroupEvents();
  bindHideInactiveToggle();
}

function refreshViewAfterQueueUpdate(): void {
  if (currentTab === 'queue') {
    refreshQueueView();
  }
}

function readTheme(): Theme {
  return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

function deriveCookiesSource(appSettings: AppSettings): CookiesSource {
  if (appSettings.cookiesFromBrowser) {
    return 'browser';
  }

  return appSettings.cookiesFile ? 'file' : 'none';
}

function readCookiesSource(): CookiesSource {
  const savedSource = localStorage.getItem(COOKIES_SOURCE_KEY);
  return savedSource === 'browser' || savedSource === 'file' ? savedSource : 'none';
}

function applyTheme(): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function toggleTheme(): void {
  theme = theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, theme);
  applyTheme();
  render();
}

type ApplicationUpdateStage =
  ApplicationUpdateState['status'] | 'checking' | 'up-to-date' | 'check-error';

/** Этап иконки: к статусу updater добавлены состояния ручной проверки, пока обновления нет. */
function getApplicationUpdateStage(): ApplicationUpdateStage {
  const status = applicationUpdate?.status ?? 'idle';
  if (status !== 'idle') {
    return status;
  }

  if (isApplicationUpdateCheckInProgress) {
    return 'checking';
  }

  if (applicationUpdateCheckError) {
    return 'check-error';
  }

  return isApplicationUpdateUpToDate ? 'up-to-date' : 'idle';
}

/** Формирует подписи кнопки и подсказки для текущего этапа обновления yt-dlp. */
function getYtdlpUpdateBadgeCopy(
  progress: YtdlpUpdateProgress,
  latestVersion: string
): {
  actionLabel: string;
  ariaLabel: string;
  tooltipText: string;
  percentValue: number | null;
} {
  const percentValue =
    progress.percent === null ? null : getApplicationUpdatePercent(progress.percent);

  if (progress.stage === 'updating') {
    const suffix = percentValue === null ? '…' : `: ${percentValue}%`;
    return {
      actionLabel: percentValue === null ? 'Обновление…' : `Обновление ${percentValue}%`,
      ariaLabel: `Обновление yt-dlp${percentValue === null ? '' : ` ${percentValue}%`}`,
      tooltipText: `Идёт обновление yt-dlp (${settings.ytdlpReleaseChannel})${suffix}`,
      percentValue
    };
  }

  if (progress.stage === 'error') {
    return {
      actionLabel: 'Повторить',
      ariaLabel: 'Повторить обновление yt-dlp',
      tooltipText:
        progress.message ??
        `Не удалось обновить yt-dlp (${settings.ytdlpReleaseChannel}). Нажмите, чтобы повторить.`,
      percentValue
    };
  }

  return {
    actionLabel: 'Обновить',
    ariaLabel: `Обновить yt-dlp до версии ${latestVersion}`,
    tooltipText: `Доступна новая версия yt-dlp (${settings.ytdlpReleaseChannel}). Нажмите, чтобы обновить.`,
    percentValue
  };
}

/**
 * Показывает в topbar кнопку обновления yt-dlp с прогрессом, если опубликованный релиз
 * выбранного канала новее установленного бинарника или обновление выполняется.
 */
function renderYtdlpUpdateBadge(): string {
  const hasUpdate = isYtdlpUpdateAvailable(ytdlpBinaryInfo.version, ytdlpLatestReleaseVersion);
  const stage = ytdlpUpdateProgress.stage;
  if (!hasUpdate && stage !== 'updating') {
    return '';
  }

  const currentVersion = ytdlpBinaryInfo.version ?? '';
  const latestVersion = ytdlpLatestReleaseVersion ?? '';
  const isUpdating = stage === 'updating';
  const { actionLabel, ariaLabel, tooltipText, percentValue } = getYtdlpUpdateBadgeCopy(
    ytdlpUpdateProgress,
    latestVersion
  );
  const progressBar = isUpdating
    ? `<span class="ytdlp-update-progress${percentValue === null ? ' is-indeterminate' : ''}" aria-hidden="true"><span class="ytdlp-update-progress-fill" style="width: ${percentValue ?? 40}%"></span></span>`
    : '';

  return `
    <div class="ytdlp-update">
      <button class="ghost bordered ytdlp-update-button" data-ytdlp-update data-ytdlp-stage="${stage}" type="button" aria-label="${escapeHtml(ariaLabel)}" aria-describedby="ytdlp-update-tooltip" ${isUpdating ? 'disabled' : ''}>
        <span class="ytdlp-update-dot" aria-hidden="true"></span>
        <span>yt-dlp ${escapeHtml(latestVersion || currentVersion)}</span>
        <span class="ytdlp-update-action">${escapeHtml(actionLabel)}</span>
        ${progressBar}
      </button>
      <div class="application-update-tooltip ytdlp-update-tooltip" id="ytdlp-update-tooltip" role="tooltip">
        <strong>yt-dlp: ${escapeHtml(currentVersion)} → ${escapeHtml(latestVersion || 'новая')}</strong>
        <p>${escapeHtml(tooltipText)}</p>
      </div>
    </div>
  `;
}

/**
 * Рендерит иконку обновления в topbar: этап передаётся цветом, знаком и кольцом прогресса,
 * а текст доступен только через aria-label и подсказку. Без найденного обновления иконка
 * запускает проверку.
 */
function renderApplicationUpdateButton(): string {
  const update = applicationUpdate;
  const stage = getApplicationUpdateStage();
  const isDisabled = stage === 'downloading' || stage === 'checking';

  return `
    <div class="application-update">
      <button class="ghost bordered theme-toggle application-update-button" data-application-update data-update-stage="${stage}" type="button" aria-label="${escapeHtml(getApplicationUpdateActionLabel(stage, update))}" aria-describedby="application-update-tooltip" ${isDisabled ? 'disabled' : ''}>
        ${stage === 'downloading' ? renderApplicationUpdateRing(getApplicationUpdatePercent(update?.downloadPercent ?? null)) : ''}
        ${renderApplicationUpdateIcon(stage, update?.requiresManualDownload ?? false)}
        ${renderApplicationUpdateIndicator(stage)}
      </button>
      <div class="application-update-tooltip" id="application-update-tooltip" role="tooltip">
        ${renderApplicationUpdateTooltipContent(stage, update)}
      </div>
    </div>
  `;
}

/** Содержимое подсказки: версии и список изменений для найденного обновления, иначе состояние проверки. */
function renderApplicationUpdateTooltipContent(
  stage: ApplicationUpdateStage,
  update: ApplicationUpdateState | null
): string {
  if (update && update.status !== 'idle') {
    const versionLine = update.version
      ? `${update.currentVersion} → ${update.version}`
      : update.currentVersion;
    const shownChanges = update.changes.slice(0, 5);
    const hiddenChangesCount = update.changes.length - shownChanges.length;

    return `
        <strong>${escapeHtml(versionLine)}</strong>
        ${shownChanges.length ? renderReleaseChangeList(shownChanges) : '<p>Список изменений недоступен</p>'}
        ${hiddenChangesCount > 0 ? `<p>и ещё ${hiddenChangesCount}</p>` : ''}
        ${update.releaseUrl ? `<a class="application-update-release-link" href="${escapeHtml(update.releaseUrl)}" data-application-release-link>Открыть на GitHub</a>` : ''}
    `;
  }

  const message =
    stage === 'check-error'
      ? applicationUpdateCheckError
      : getApplicationUpdateActionLabel(stage, update);
  return `
        ${update ? `<strong>${escapeHtml(update.currentVersion)}</strong>` : ''}
        <p>${escapeHtml(message ?? '')}</p>
  `;
}

/** Подпись иконки: название этапа и действие, которое выполнит клик. */
function getApplicationUpdateActionLabel(
  stage: ApplicationUpdateStage,
  update: ApplicationUpdateState | null
): string {
  if (!update || update.status === 'idle') {
    return IDLE_APPLICATION_UPDATE_LABELS[stage] ?? 'Проверить обновления';
  }

  if (update.requiresManualDownload && update.releaseUrl) {
    return 'Открыть релиз';
  }

  if (update.status === 'downloading') {
    return `Скачивание обновления ${getApplicationUpdatePercent(update.downloadPercent)}%`;
  }

  if (update.status === 'downloaded') {
    return withUpdateVersion('Установить обновление', update.version);
  }

  if (update.status === 'error') {
    return 'Повторить скачивание';
  }

  return withUpdateVersion('Скачать обновление', update.version);
}

const IDLE_APPLICATION_UPDATE_LABELS: Partial<Record<ApplicationUpdateStage, string>> = {
  checking: 'Проверка обновлений…',
  'up-to-date': 'Установлена последняя версия',
  'check-error': 'Повторить проверку обновлений'
};

function withUpdateVersion(title: string, version: string | null): string {
  return version ? `${title} ${version}` : title;
}

/** Процент скачивания для кольца и подписи; значения вне диапазона приводятся к 0–100. */
function getApplicationUpdatePercent(percent: number | null): number {
  return Math.min(100, Math.max(0, Math.round(percent ?? 0)));
}

const REFRESH_ICON_PATH =
  '<path d="M20 11a8 8 0 0 0-14.3-4.5L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.5l1.7-2M20 20v-4.5h-4.5" />';
const IDLE_APPLICATION_UPDATE_STAGES: ReadonlySet<ApplicationUpdateStage> = new Set([
  'idle',
  'checking',
  'up-to-date',
  'check-error'
]);

/** Круговая стрелка для проверки, стрелка вниз для скачивания или стрелка наружу, когда обновление открывается на странице релиза. */
function renderApplicationUpdateIcon(
  stage: ApplicationUpdateStage,
  isManualDownload: boolean
): string {
  let iconPath = '<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />';
  if (IDLE_APPLICATION_UPDATE_STAGES.has(stage)) {
    iconPath = REFRESH_ICON_PATH;
  } else if (isManualDownload) {
    iconPath =
      '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />';
  }

  return `<svg class="application-update-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPath}</svg>`;
}

/** Кольцо прогресса вокруг иконки: видимая длина дуги задаётся через stroke-dashoffset. */
function renderApplicationUpdateRing(percent: number): string {
  return `
    <svg class="application-update-progress" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      <circle class="application-update-progress-track" cx="18" cy="18" r="17" pathLength="100" />
      <circle class="application-update-progress-value" cx="18" cy="18" r="17" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 - percent}" transform="rotate(-90 18 18)" />
    </svg>
  `;
}

const APPLICATION_UPDATE_INDICATOR_MARKS: Partial<Record<ApplicationUpdateStage, string>> = {
  downloaded: '<path d="M7.5 12.2l3 3 6-6.4" />',
  error: '<path d="M12 8v5M12 16.3v.2" />',
  'check-error': '<path d="M12 8v5M12 16.3v.2" />'
};

/** Маленький знак этапа: точка для доступного обновления, галочка или восклицательный знак; без знака, пока нечего сообщить или обновлений нет. */
function renderApplicationUpdateIndicator(stage: ApplicationUpdateStage): string {
  if (
    stage === 'downloading' ||
    stage === 'idle' ||
    stage === 'checking' ||
    stage === 'up-to-date'
  ) {
    return '';
  }

  const mark = APPLICATION_UPDATE_INDICATOR_MARKS[stage];
  return `<span class="application-update-indicator" aria-hidden="true">${mark ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" focusable="false">${mark}</svg>` : ''}</span>`;
}

/** Список пунктов релиза: тип изменения служит коротким префиксом перед текстом. */
function renderReleaseChangeList(changes: ReleaseChange[]): string {
  const items = changes
    .map(
      (change) =>
        `<li><span class="release-change-type">${escapeHtml(change.type)}</span><span>${escapeHtml(change.text)}</span></li>`
    )
    .join('');

  return `<ul class="release-changes">${items}</ul>`;
}

/** Показывает подтверждение, когда установка закроет приложение с незавершёнными задачами. */
function renderInstallUpdateModal(): string {
  if (!isInstallUpdateModalOpen || !applicationUpdate) {
    return '';
  }

  const { active: activeTasks, queued: queuedTasks } = getPendingQueueTaskCounts();
  const taskMessage = `Активные и ожидающие загрузки будут прерваны: выполняются ${activeTasks}, ожидают ${queuedTasks}.`;

  return `
    <div class="modal-backdrop" role="presentation">
      <section class="modal application-update-modal" role="dialog" aria-modal="true" aria-labelledby="application-update-modal-title">
        <h2 id="application-update-modal-title">Установить обновление?</h2>
        <p>${escapeHtml(taskMessage)}</p>
        <div class="modal-actions">
          <button class="ghost bordered" data-cancel-application-update-install type="button">Отмена</button>
          <button class="primary" data-confirm-application-update-install type="button">Установить и перезапустить</button>
        </div>
      </section>
    </div>
  `;
}

function render(): void {
  const previousTaskList = document.querySelector<HTMLElement>('#task-list');
  const previousTaskLogScrollState = previousTaskList
    ? captureTaskLogScrollState(previousTaskList)
    : null;
  const visibleQueue = getVisibleQueue();
  const selectedTask = selectedTaskId
    ? (queue.find((task) => task.id === selectedTaskId) ?? null)
    : null;

  appRoot.innerHTML = `
    <main class="shell">
      <header class="topbar">
<div class="logo"><img class="app-brand-icon" src="./savvy.png" alt="">Savvy</div>
        <div class="topbar-actions">
          ${renderYtdlpUpdateBadge()}
          ${renderApplicationUpdateButton()}
          <button class="ghost bordered theme-toggle" data-toggle-theme type="button" title="${theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}" aria-label="${theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}">${theme === 'dark' ? '☀' : '☾'}</button>
          <nav class="tabs" aria-label="Разделы">
            <button class="tab ${currentTab === 'queue' ? 'active' : ''}" data-tab="queue">Загрузки</button>
            <button class="tab settings-tab ${currentTab === 'settings' ? 'active' : ''}" data-tab="settings" title="Настройки" aria-label="Настройки">Настройки</button>
          </nav>
        </div>
      </header>

      ${
        runtimeNotice
          ? `
            <section class="panel runtime-notice">
              <p>${escapeHtml(runtimeNotice)}</p>
            </section>
          `
          : ''
      }

      ${
        startupError
          ? `
            <section class="panel startup-error">
              <h2>Ошибка запуска</h2>
              <p>${escapeHtml(startupError)}</p>
            </section>
          `
          : currentTab === 'queue'
            ? `
<section class="hero">
<div class="headline"><h2>Загрузки</h2><span id="queue-count">${formatQueueCount(visibleQueue)}</span><button aria-pressed="${mapOpen}" data-map title="Миникарта закачек">${icon('map')} Миникарта</button></div>
<form id="add-form">${icon('link')}<input id="url-input" type="url" value="${escapeHtml(urlDraft)}" placeholder="Вставьте ссылку на видео или плейлист" required autocomplete="off"><button class="primary" type="submit">${icon('down')} Добавить</button></form>
<div class="meta"><button type="button" data-pref="downloadDir">${icon('folder')}<span id="queue-download-dir">Папка: ${escapeHtml(settings.downloadDir || 'не выбрана')}</span></button><button type="button" data-pref="maxConcurrentDownloads">${icon('layers')}<span id="queue-concurrent">Параллельно: ${settings.maxConcurrentDownloads}</span></button></div>
<div class="tools"><div id="filters">${renderFilters()}</div><div class="views"><button type="button" data-layout="grid" title="Карточки" aria-label="Карточки" aria-pressed="${layout === 'grid'}">${icon('grid')}</button><button type="button" data-layout="list" title="Список" aria-label="Список" aria-pressed="${layout === 'list'}">${icon('list')}</button></div><div class="searchbox">${icon('search')}<input id="queue-search" type="search" value="${escapeHtml(queueSearchQuery)}" placeholder="Поиск" aria-label="Поиск по загрузкам"><button type="button" id="queue-search-clear" ${queueSearchQuery ? '' : 'hidden'}>×</button></div></div>
</section>
            <section class="workspace ${mapOpen ? 'mapped' : ''}">
              <div class="panel queue-panel">
                <p class="inline-message" id="queue-message" ${addMessage ? '' : 'style="display: none;"'}>${addMessage ? escapeHtml(addMessage) : ''}</p>
                <div class="task-list" data-layout="${layout}" id="task-list">
                  ${renderTaskListMarkup(filterByStatus(queue), selectedTask)}
                </div>
              </div>
              ${mapOpen ? renderDownloadsMinimap(visibleQueue) : ''}
            </section>
          `
            : renderSettingsPanel()
      }
    </main>
  ${renderFolderPicker()}
  ${renderConfigModal()}
  ${renderInstallUpdateModal()}
  `;

  bindEvents();
  const taskList = document.querySelector<HTMLElement>('#task-list');
  if (taskList) {
    restoreTaskLogScrollState(taskList, previousTaskLogScrollState);
  }
}

function bindSettingsEvents(): void {
  const cmd = document.querySelector<HTMLDetailsElement>('.command-preview-panel');
  if (cmd) {
    cmd.open = showCmd;
    cmd.hidden = !showCmd;
  }
  document.querySelectorAll<HTMLDetailsElement>('[data-settings-section]').forEach((section) => {
    section.addEventListener('toggle', () => {
      const sectionIndex = Number(section.dataset.settingsSection);
      if (!Number.isInteger(sectionIndex)) {
        return;
      }

      if (section.open) {
        collapsedSettingsSections.delete(sectionIndex);
      } else {
        collapsedSettingsSections.add(sectionIndex);
      }
      saveCollapsedSettingsSections();
    });
  });

  const settingsSearchInput = document.querySelector<HTMLInputElement>('#settings-search');
  settingsSearchInput?.addEventListener('input', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const cursorPosition = input.selectionStart ?? input.value.length;
    settingsSearchQuery = input.value;
    render();
    const nextInput = document.querySelector<HTMLInputElement>('#settings-search');
    nextInput?.focus();
    nextInput?.setSelectionRange(cursorPosition, cursorPosition);
  });
  settingsSearchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && settingsSearchQuery) {
      event.preventDefault();
      settingsSearchQuery = '';
      render();
      document.querySelector<HTMLInputElement>('#settings-search')?.focus();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-settings-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      settingsMode = button.dataset.settingsMode as SettingsMode;
      render();
    });
  });

  document.querySelectorAll<HTMLInputElement>('[data-setting-checkbox]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const key = checkbox.dataset.settingCheckbox as keyof AppSettings | undefined;
      if (key) {
        void updateLocalSettings({ [key]: checkbox.checked } as Partial<AppSettings>);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.eng-help').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();

      const text = button.nextElementSibling;
      if (!(text instanceof HTMLElement)) {
        return;
      }

      const isExpanded = button.getAttribute('aria-expanded') === 'true';
      text.textContent = isExpanded ? '' : (button.dataset.originalText ?? '');
      text.hidden = isExpanded;
      button.setAttribute('aria-expanded', String(!isExpanded));
    });
  });

  document.querySelectorAll<HTMLButtonElement>('.settings-help-button').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  });

  document
    .querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-setting-input]')
    .forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset.settingInput as keyof AppSettings | undefined;
        if (!key) {
          return;
        }

        const value =
          input instanceof HTMLInputElement && input.type === 'number'
            ? Math.floor(Number(input.value || '0'))
            : input.value;
        const updatePromise = updateLocalSettings({ [key]: value } as Partial<AppSettings>);
        if (key === 'cookiesFromBrowser' || key === 'cookiesFile') {
          void updatePromise.then(() => render());
        }
      });
    });

  document
    .querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-cookies-browser-part]')
    .forEach((control) => {
      control.addEventListener('change', () => {
        const part = control.dataset.cookiesBrowserPart as keyof BrowserCookiesSpec | undefined;
        if (part) {
          void updateBrowserCookies(part, control.value);
        }
      });
    });

  document.querySelectorAll<HTMLSelectElement>('[data-setting-exclusive]').forEach((select) => {
    select.addEventListener('change', () => {
      const option = SETTINGS_OPTION_GROUPS.flatMap((group) => group.options).find(
        (item): item is Extract<SettingsOption, { kind: 'exclusive' }> =>
          item.kind === 'exclusive' && item.id === select.dataset.settingExclusive
      );
      const choice = option?.choices.find((item) => item.value === select.value);

      if (choice) {
        if (select.dataset.settingExclusive === 'cookies-source') {
          cookiesSource = select.value as CookiesSource;
          localStorage.setItem(COOKIES_SOURCE_KEY, cookiesSource);
          void updateLocalSettings(choice.patch).then(() => render());
        } else {
          void updateLocalSettings(choice.patch);
        }
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-choose-setting-path]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.chooseSettingPath as keyof AppSettings | undefined;
      if (key) {
        void chooseSettingPath(key);
      }
    });
  });

  document
    .querySelector<HTMLTextAreaElement>('#text-config-input')
    ?.addEventListener('input', () => {
      if (textConfigDraft === null) draftBase = effectiveConfigText;
      textConfigDraft =
        document.querySelector<HTMLTextAreaElement>('#text-config-input')?.value ?? '';
      refreshTextConfigState();
    });

  document.querySelector<HTMLButtonElement>('#save-text-config')?.addEventListener('click', () => {
    void saveTextConfig();
  });

  document.querySelector<HTMLButtonElement>('#reset-text-config')?.addEventListener('click', () => {
    textConfigDraft = null;
    render();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-load-config-version]').forEach((button) => {
    button.addEventListener('click', () => {
      const version = readConfigVersions().find(
        (item) => item.id === button.dataset.loadConfigVersion
      );
      if (!version) {
        return;
      }

      draftBase = effectiveConfigText;
      textConfigDraft = version.text;
      render();
    });
  });

  document.querySelector<HTMLButtonElement>('#clear-history')?.addEventListener('click', () => {
    void clearHistory();
  });

  for (const { buttonId, target, label } of AGENT_MCP_TARGETS) {
    const binaryInput = document.querySelector<HTMLInputElement>(`#mcp-binary-path-${target}`);
    const configInput = document.querySelector<HTMLInputElement>(`#mcp-config-path-${target}`);

    const syncAgentMcpDraft = (): { binaryPath: string; configPath: string } => {
      const nextTargetConfig = {
        binaryPath: binaryInput?.value ?? '',
        configPath: configInput?.value ?? ''
      };
      settings = {
        ...settings,
        agentMcpConfigs: {
          ...settings.agentMcpConfigs,
          [target]: nextTargetConfig
        }
      };
      return nextTargetConfig;
    };

    const persistAgentMcpConfig = (): void => {
      syncAgentMcpDraft();
      void updateLocalSettings({ agentMcpConfigs: settings.agentMcpConfigs });
    };

    binaryInput?.addEventListener('input', syncAgentMcpDraft);
    configInput?.addEventListener('input', syncAgentMcpDraft);
    binaryInput?.addEventListener('change', persistAgentMcpConfig);
    configInput?.addEventListener('change', persistAgentMcpConfig);

    document.querySelector<HTMLButtonElement>(`#${buttonId}`)?.addEventListener('click', () => {
      const { binaryPath, configPath } = syncAgentMcpDraft();
      void updateLocalSettings({ agentMcpConfigs: settings.agentMcpConfigs });
      void window.ytdlp
        .installAgentMcpConfig({
          target,
          binaryPath: binaryPath.trim() || undefined,
          configPath: configPath.trim() || undefined
        })
        .then((result) => {
          settingsMessage = `MCP-сервер Savvy добавлен в ${label}: ${result.configPaths.join(', ')}`;
          render();
        })
        .catch((error) => {
          settingsMessage =
            error instanceof Error ? error.message : `Не удалось добавить MCP в ${label}.`;
          render();
        });
    });
  }

  document
    .querySelector<HTMLButtonElement>('#enter-headless-mode')
    ?.addEventListener('click', () => {
      void window.ytdlp.enterHeadlessMode();
    });

  document
    .querySelector<HTMLButtonElement>('#regenerate-agent-api-token')
    ?.addEventListener('click', () => {
      void window.ytdlp.regenerateAgentApiToken().then((nextStatus) => {
        agentApiStatus = nextStatus;
        settingsMessage = 'Токен локального API обновлён.';
        render();
      });
    });

  document
    .querySelector<HTMLButtonElement>('#find-ytdlp-binaries')
    ?.addEventListener('click', () => {
      void findYtdlpBinaries();
    });

  document
    .querySelector<HTMLButtonElement>('#check-ytdlp-latest-release')
    ?.addEventListener('click', () => {
      void checkYtdlpLatestRelease();
    });

  document
    .querySelector<HTMLButtonElement>('#choose-ytdlp-binary')
    ?.addEventListener('click', () => {
      void chooseYtdlpBinary();
    });

  document
    .querySelector<HTMLButtonElement>('#update-ytdlp-binary')
    ?.addEventListener('click', () => {
      void updateYtdlpBinary();
    });

  document
    .querySelector<HTMLButtonElement>('#reset-ytdlp-binary')
    ?.addEventListener('click', () => {
      void resetYtdlpBinarySelection();
    });

  document.querySelectorAll<HTMLButtonElement>('[data-install-ytdlp-channel]').forEach((button) => {
    button.addEventListener('click', () => {
      const channel = button.dataset.installYtdlpChannel;
      if (channel === 'stable' || channel === 'nightly') {
        void installYtdlpBinary(channel);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-use-ytdlp-binary]').forEach((button) => {
    button.addEventListener('click', () => {
      const ytdlpPath = button.dataset.useYtdlpBinary;
      if (ytdlpPath) {
        void useFoundYtdlpBinary(ytdlpPath);
      }
    });
  });

  document
    .querySelector<HTMLButtonElement>('#check-application-update')
    ?.addEventListener('click', () => {
      void checkApplicationUpdate();
    });

  document
    .querySelector<HTMLButtonElement>('[data-application-update-action]')
    ?.addEventListener('click', () => {
      void handleApplicationUpdateAction();
    });

  document
    .querySelector<HTMLButtonElement>('#open-application-release')
    ?.addEventListener('click', () => {
      if (applicationUpdate?.releaseUrl) {
        void window.ytdlp.openUrl(applicationUpdate.releaseUrl);
      }
    });

  const changesDetails = document.querySelector<HTMLDetailsElement>('#application-update-changes');
  if (changesDetails) {
    changesDetails.addEventListener('toggle', () => {
      isApplicationUpdateChangesOpen = changesDetails.open;
    });
  }

  bindConfigModalEvents();
}

/** Запрашивает в main-процессе путь и версию бинарника, который будет использоваться. */
async function refreshYtdlpBinaryInfo(): Promise<void> {
  ytdlpBinaryInfo = await window.ytdlp.getYtdlpBinaryInfo();
}

/** Фоново проверяет наличие новой версии yt-dlp без показа ошибок пользователю. */
async function checkYtdlpLatestReleaseInBackground(): Promise<void> {
  if (!ytdlpBinaryInfo.version) {
    return;
  }

  try {
    ytdlpLatestReleaseVersion = await window.ytdlp.getYtdlpLatestRelease(
      settings.ytdlpReleaseChannel
    );
    render();
  } catch {
    // Фоновая проверка не должна мешать работе при отсутствии сети или лимитах GitHub.
  }
}

/** Запрашивает опубликованную версию выбранного канала, не изменяя установленный бинарник. */
async function checkYtdlpLatestRelease(): Promise<void> {
  isYtdlpLatestReleaseCheckInProgress = true;
  render();

  try {
    ytdlpLatestReleaseVersion = await window.ytdlp.getYtdlpLatestRelease(
      settings.ytdlpReleaseChannel
    );
    settingsMessage = `Последняя ${settings.ytdlpReleaseChannel}-версия yt-dlp: ${ytdlpLatestReleaseVersion}.`;
  } catch (error) {
    settingsMessage =
      error instanceof Error ? error.message : 'Не удалось проверить последнюю версию yt-dlp.';
  } finally {
    isYtdlpLatestReleaseCheckInProgress = false;
    render();
  }
}

/** Ищет доступные yt-dlp и отображает их без автоматической смены активного файла. */
async function findYtdlpBinaries(): Promise<void> {
  try {
    ytdlpCandidates = await window.ytdlp.findYtdlpBinaries();
    settingsMessage = ytdlpCandidates.length
      ? `Найдено бинарников yt-dlp: ${ytdlpCandidates.length}. Выбери подходящий.`
      : 'yt-dlp не найден. Установи официальный stable или nightly-бинарник.';
  } catch (error) {
    settingsMessage = error instanceof Error ? error.message : 'Не удалось найти yt-dlp.';
  }

  render();
}

/** Сохраняет явно выбранный из результатов поиска бинарник. */
async function useFoundYtdlpBinary(ytdlpPath: string): Promise<void> {
  await updateLocalSettings({ ytdlpPath });
  await refreshYtdlpBinaryInfo();
  settingsMessage = 'Выбран найденный бинарник yt-dlp.';
  render();
}

/** Устанавливает проверенный официальный standalone-бинарник и делает его активным. */
async function installYtdlpBinary(channel: YtdlpReleaseChannel): Promise<void> {
  isYtdlpUpdateInProgress = true;
  render();

  try {
    const binaryInfo = await window.ytdlp.installYtdlpBinary(channel);
    if (!binaryInfo.path) {
      throw new Error('После установки путь к yt-dlp не определён.');
    }

    await updateLocalSettings({ ytdlpPath: binaryInfo.path, ytdlpReleaseChannel: channel });
    ytdlpBinaryInfo = binaryInfo;
    ytdlpLatestReleaseVersion = binaryInfo.version;
    settingsMessage = `Установлен официальный ${channel}-бинарник yt-dlp версии ${binaryInfo.version || 'не определена'}.`;
  } catch (error) {
    settingsMessage = error instanceof Error ? error.message : 'Не удалось установить yt-dlp.';
  } finally {
    isYtdlpUpdateInProgress = false;
    render();
  }
}

/** Открывает выбор системного yt-dlp и сохраняет выбранный путь в настройках. */
async function chooseYtdlpBinary(): Promise<void> {
  try {
    const ytdlpPath = await window.ytdlp.chooseYtdlpBinary();
    if (!ytdlpPath) {
      return;
    }

    await updateLocalSettings({ ytdlpPath });
    await refreshYtdlpBinaryInfo();
    settingsMessage = 'Системный бинарник yt-dlp выбран.';
  } catch (error) {
    settingsMessage =
      error instanceof Error ? error.message : 'Не удалось выбрать бинарник yt-dlp.';
  }

  render();
}

/** Сбрасывает ручной путь и возвращает загрузки к бинарнику, найденному в системе. */
async function resetYtdlpBinarySelection(): Promise<void> {
  await updateLocalSettings({ ytdlpPath: '' });
  await refreshYtdlpBinaryInfo();
  settingsMessage = 'Ручной выбор yt-dlp сброшен.';
  render();
}

/** Обновляет выбранный yt-dlp через его встроенную команду обновления. */
async function updateYtdlpBinary(): Promise<void> {
  if (!settings.ytdlpPath) {
    settingsMessage = 'Сначала выбери файл yt-dlp для обновления.';
    render();
    return;
  }

  isYtdlpUpdateInProgress = true;
  render();

  try {
    ytdlpBinaryInfo = await window.ytdlp.updateYtdlpBinary();
    settingsMessage = `yt-dlp обновлён до версии ${ytdlpBinaryInfo.version || 'не определена'}.`;
  } catch (error) {
    settingsMessage = error instanceof Error ? error.message : 'Не удалось обновить yt-dlp.';
  } finally {
    isYtdlpUpdateInProgress = false;
    render();
  }
}

function bindConfigModalEvents(): void {
  document
    .querySelector<HTMLButtonElement>('#close-config-modal')
    ?.addEventListener('click', () => {
      isConfigModalOpen = false;
      render();
    });

  document
    .querySelector<HTMLButtonElement>('#clear-inline-config')
    ?.addEventListener('click', () => {
      void updateLocalSettings({ inlineConfigText: '' });
      isConfigModalOpen = false;
      render();
    });

  document
    .querySelector<HTMLButtonElement>('#save-inline-config')
    ?.addEventListener('click', () => {
      const configInput = document.querySelector<HTMLTextAreaElement>('#inline-config-text');
      void updateLocalSettings({ inlineConfigText: configInput?.value ?? '' });
      isConfigModalOpen = false;
      render();
    });
}

function bindQueueTaskEvents(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-task-id]').forEach((button) => {
    button.addEventListener('click', () => {
      selectedTaskId =
        selectedTaskId === button.dataset.taskId ? null : (button.dataset.taskId ?? null);
      refreshQueueView();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-open-url]').forEach((button) => {
    button.addEventListener('click', () => {
      const task = queue.find((item) => item.id === button.dataset.openUrl);
      if (task) {
        void window.ytdlp.openUrl(task.url);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-open-folder]').forEach((button) => {
    button.addEventListener('click', () => {
      const task = queue.find((item) => item.id === button.dataset.openFolder);
      if (task) {
        void window.ytdlp.openFolder(task.downloadDir);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-open-log]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskId = button.dataset.openLog ?? null;
      const task = queue.find((item) => item.id === taskId);
      if (task) revealTaskInTaskList(task);
      menuTask = null;
      selectedTaskId = selectedTaskId === taskId ? null : taskId;
      refreshQueueView();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-retry-task]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskId = button.dataset.retryTask;
      if (taskId) {
        void retryDownload(taskId);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cancel-task]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskId = button.dataset.cancelTask;
      if (taskId) {
        void cancelDownload(taskId);
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-recommend-403-cookies]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskId = button.dataset.recommend403Cookies;
      if (taskId) {
        void applyHttp403CookiesRecommendation(taskId);
      }
    });
  });

  document
    .querySelectorAll<HTMLButtonElement>('[data-recommend-403-throttle]')
    .forEach((button) => {
      button.addEventListener('click', () => {
        const taskId = button.dataset.recommend403Throttle;
        if (taskId) {
          void applyHttp403ThrottleRecommendation(taskId);
        }
      });
    });

  document.querySelectorAll<HTMLButtonElement>('[data-recommend-403-network]').forEach((button) => {
    button.addEventListener('click', openHttp403NetworkRecommendation);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-recommend-403-update]').forEach((button) => {
    button.addEventListener('click', openHttp403UpdateRecommendation);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-remove-task]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskId = button.dataset.removeTask;
      if (taskId) {
        void removeDownload(taskId);
      }
    });
  });

  document.querySelectorAll<HTMLPreElement>('[data-task-log]').forEach((taskLog) => {
    taskLog.addEventListener('scroll', () => {
      updateTaskLogJumpButton(taskLog);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-scroll-task-log]').forEach((button) => {
    button.addEventListener('click', () => {
      const taskLog = button.parentElement?.querySelector<HTMLPreElement>('[data-task-log]');
      if (taskLog) {
        scrollTaskLogToEnd(taskLog);
      }
    });
  });
}

function bindQueueGroupEvents(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-day-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const dayKey = button.dataset.dayToggle;
      if (!dayKey) {
        return;
      }

      collapsedDays = {
        ...collapsedDays,
        [dayKey]: !collapsedDays[dayKey]
      };
      saveCollapsedDays();
      refreshQueueView();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-url-group-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const groupKey = button.dataset.urlGroupToggle;
      if (!groupKey) {
        return;
      }

      expandedUrlGroups = {
        ...expandedUrlGroups,
        [groupKey]: !expandedUrlGroups[groupKey]
      };
      selectedTaskId = null;
      saveExpandedUrlGroups();
      refreshQueueView();
    });
  });
}

/** Флажок находится внутри `#task-list`, поэтому обработчик нужно вешать после каждой перерисовки списка. */
function bindHideInactiveToggle(): void {
  document.querySelectorAll<HTMLInputElement>('[data-hide-inactive-toggle]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      hideInactive = checkbox.checked;
      if (hideInactive) filter = 'all';
      localStorage.setItem('ytdlp-hide-inactive', String(hideInactive));
      render();
    });
  });
}

function bindQueueStaticEvents(): void {
  bindHideInactiveToggle();

  document.querySelector<HTMLFormElement>('#add-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void addDownload();
  });

  const queueSearchInput = document.querySelector<HTMLInputElement>('#queue-search');
  const queueSearchClear = document.querySelector<HTMLButtonElement>('#queue-search-clear');

  queueSearchInput?.addEventListener('input', () => {
    queueSearchQuery = queueSearchInput.value;
    refreshQueueView();
  });

  queueSearchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && queueSearchQuery) {
      event.preventDefault();
      queueSearchQuery = '';
      queueSearchInput.value = '';
      refreshQueueView();
    }
  });

  queueSearchClear?.addEventListener('click', () => {
    queueSearchQuery = '';
    if (queueSearchInput) {
      queueSearchInput.value = '';
      queueSearchInput.focus();
    }
    refreshQueueView();
  });
}

function bindEvents(): void {
  document
    .querySelector<HTMLButtonElement>('[data-toggle-theme]')
    ?.addEventListener('click', () => {
      toggleTheme();
    });

  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      currentTab = button.dataset.tab as Tab;
      addMessage = null;
      render();
    });
  });

  document
    .querySelector<HTMLButtonElement>('[data-ytdlp-update]')
    ?.addEventListener('click', () => {
      void startYtdlpUpdateFromMain();
    });

  document
    .querySelector<HTMLButtonElement>('[data-application-update]')
    ?.addEventListener('click', () => {
      void handleApplicationUpdateAction();
    });

  document
    .querySelector<HTMLAnchorElement>('[data-application-release-link]')
    ?.addEventListener('click', (event) => {
      event.preventDefault();
      if (applicationUpdate?.releaseUrl) {
        void window.ytdlp.openUrl(applicationUpdate.releaseUrl);
      }
    });

  document
    .querySelector<HTMLButtonElement>('[data-cancel-application-update-install]')
    ?.addEventListener('click', () => {
      isInstallUpdateModalOpen = false;
      render();
    });

  document
    .querySelector<HTMLButtonElement>('[data-confirm-application-update-install]')
    ?.addEventListener('click', () => {
      void installApplicationUpdate();
    });

  bindQueueTaskEvents();
  bindQueueGroupEvents();
  bindQueueStaticEvents();
  bindMinimapEvents();
  bindFolderPickerEvents();

  document.querySelector<HTMLInputElement>('#url-input')?.addEventListener('blur', () => {
    applyPendingQueue();
  });

  document.querySelector<HTMLInputElement>('#url-input')?.addEventListener('input', (event) => {
    urlDraft = (event.currentTarget as HTMLInputElement).value;
  });

  if (currentTab === 'settings') {
    bindSettingsEvents();
  }
}

/** Выполняет действие текущего этапа: проверку, скачивание (или повтор после ошибки), открытие релиза или установку. */
async function handleApplicationUpdateAction(): Promise<void> {
  if (!applicationUpdate || applicationUpdate.status === 'idle') {
    await checkApplicationUpdate();
    return;
  }

  if (applicationUpdate.status === 'available' || applicationUpdate.status === 'error') {
    if (applicationUpdate.requiresManualDownload && applicationUpdate.releaseUrl) {
      await window.ytdlp.openUrl(applicationUpdate.releaseUrl);
      return;
    }

    await downloadApplicationUpdate();
    return;
  }

  if (applicationUpdate.status !== 'downloaded') {
    return;
  }

  const pendingTasks = getPendingQueueTaskCounts();
  if (pendingTasks.active + pendingTasks.queued > 0) {
    isInstallUpdateModalOpen = true;
    render();
    return;
  }

  await installApplicationUpdate();
}

/** Возвращает текущие задачи очереди, которые будут прерваны закрытием приложения. */
function getPendingQueueTaskCounts(): { active: number; queued: number } {
  return {
    active: queue.filter((task) => task.status === 'running').length,
    queued: queue.filter((task) => task.status === 'queued').length
  };
}

/** Запрашивает фоновое скачивание и оставляет повторную попытку доступной при ошибке. */
async function downloadApplicationUpdate(): Promise<void> {
  try {
    await window.ytdlp.downloadApplicationUpdate();
  } catch (error) {
    runtimeNotice = error instanceof Error ? error.message : 'Не удалось скачать обновление.';
    render();
  }
}

/** Передаёт явное подтверждение прерывания задач main-процессу перед quitAndInstall. */
async function installApplicationUpdate(): Promise<void> {
  try {
    const pendingTasks = getPendingQueueTaskCounts();
    await window.ytdlp.installApplicationUpdate(pendingTasks.active, pendingTasks.queued);
  } catch (error) {
    isInstallUpdateModalOpen = false;
    runtimeNotice = error instanceof Error ? error.message : 'Не удалось установить обновление.';
    render();
  }
}

/**
 * Запускает проверку обновления вручную. Результат приходит через onApplicationUpdate,
 * а ошибка показывается только в секции настроек, без общего runtimeNotice.
 */
async function checkApplicationUpdate(): Promise<void> {
  isApplicationUpdateCheckInProgress = true;
  isApplicationUpdateUpToDate = false;
  applicationUpdateCheckError = null;
  render();

  try {
    await window.ytdlp.checkApplicationUpdate();
    isApplicationUpdateUpToDate = true;
  } catch (error) {
    applicationUpdateCheckError =
      error instanceof Error ? error.message : 'Не удалось проверить обновление.';
  } finally {
    isApplicationUpdateCheckInProgress = false;
    render();
  }
}

/**
 * Применяет изменение одной части `--cookies-from-browser`.
 *
 * Смена браузера сбрасывает профиль и контейнер: путь профиля одного браузера
 * не подходит другому.
 */
async function updateBrowserCookies(part: keyof BrowserCookiesSpec, value: string): Promise<void> {
  const spec = parseBrowserCookies(settings.cookiesFromBrowser);
  const nextSpec: BrowserCookiesSpec =
    part === 'browser'
      ? { browser: value, keyring: '', profile: '', container: '' }
      : { ...spec, [part]: value };

  await updateLocalSettings({ cookiesFromBrowser: formatBrowserCookies(nextSpec) });
  render();
}

/** Папка, с которой открывается выбор: профиль браузера, если это путь, иначе домашняя папка. */
function getFolderPickerStartPath(targetKey: keyof AppSettings): string {
  if (targetKey === 'cookiesFromBrowser') {
    const { profile } = parseBrowserCookies(settings.cookiesFromBrowser);
    return /[\\/]|^~/.test(profile) ? profile : '~';
  }

  const currentValue = settings[targetKey];
  return typeof currentValue === 'string' ? currentValue : settings.downloadDir;
}

/** Превращает выбранную папку в изменение настроек; для cookies папка становится профилем браузера. */
function buildFolderSelectionPatch(
  targetKey: keyof AppSettings,
  selectedPath: string
): Partial<AppSettings> {
  if (targetKey === 'cookiesFromBrowser') {
    return {
      cookiesFromBrowser: formatBrowserCookies({
        ...parseBrowserCookies(settings.cookiesFromBrowser),
        profile: selectedPath
      })
    };
  }

  return { [targetKey]: selectedPath } as Partial<AppSettings>;
}

async function chooseSettingPath(key: keyof AppSettings): Promise<void> {
  await openFolderPicker(key);
}

async function openFolderPicker(targetKey: keyof AppSettings): Promise<void> {
  const picker: FolderPickerState = {
    targetKey,
    listing: null,
    error: null,
    selectedIndex: 0,
    suggestions: [],
    pathDraft: '',
    suggestionRequestId: 0
  };
  folderPicker = picker;
  render();

  try {
    picker.listing = await window.ytdlp.listFolderDirectories(getFolderPickerStartPath(targetKey));
    picker.selectedIndex = 0;
    picker.pathDraft = picker.listing.displayPath;
  } catch (error) {
    picker.error = error instanceof Error ? error.message : 'Не удалось открыть папку.';
  }

  render();
}

async function navigateFolderPicker(path: string): Promise<void> {
  if (!folderPicker) {
    return;
  }

  try {
    folderPicker.listing = await window.ytdlp.listFolderDirectories(path);
    folderPicker.error = null;
    folderPicker.selectedIndex = 0;
    folderPicker.pathDraft = folderPicker.listing.displayPath;
  } catch (error) {
    folderPicker.error = error instanceof Error ? error.message : 'Не удалось открыть папку.';
  }
  render();
}

async function addFolderPickerSelection(): Promise<void> {
  const selectedPath = folderPicker?.listing?.path;
  const targetKey = folderPicker?.targetKey;
  if (!selectedPath || !targetKey) {
    return;
  }

  folderPicker = null;
  await updateLocalSettings(buildFolderSelectionPatch(targetKey, selectedPath));
  render();
}

function renderFolderPicker(): string {
  const picker = folderPicker;
  if (!picker) {
    return '';
  }

  const listing = picker.listing;
  const directories = listing?.directories ?? [];
  const entries = listing
    ? [...(listing.parentPath ? [{ name: '..', path: listing.parentPath }] : []), ...directories]
    : [];
  const selectedIndex = Math.min(picker.selectedIndex, Math.max(entries.length - 1, 0));
  return `
    <div class="folder-picker-backdrop" data-folder-picker-close>
      <section class="folder-picker" role="dialog" aria-modal="true" aria-label="Выбор папки">
        <div class="folder-picker-header">
          <button class="folder-picker-back" id="folder-picker-back" type="button" aria-label="Назад" ${listing?.parentPath ? '' : 'disabled'}>↶</button>
          <input class="folder-picker-path-input" id="folder-picker-path-input" value="${escapeHtml(picker.pathDraft || listing?.displayPath || '')}" placeholder="~/Documents/" autocomplete="off" spellcheck="false" />
          <button class="folder-picker-add" id="folder-picker-add" type="button" ${listing ? '' : 'disabled'}>Add <span>⌘ Enter</span></button>
        </div>
        <div class="folder-picker-content">
          <h3>Directories</h3>
          ${picker.error ? `<p class="folder-picker-error">${escapeHtml(picker.error)}</p>` : ''}
          ${picker.suggestions.length ? `<div class="folder-picker-suggestions">${picker.suggestions.map((suggestion) => `<button class="folder-picker-suggestion" data-folder-picker-suggestion="${escapeHtml(suggestion.path)}" type="button"><span class="folder-picker-icon">□</span><span>${escapeHtml(suggestion.name)}</span></button>`).join('')}</div>` : ''}
          <div class="folder-picker-list">
            ${entries.length ? entries.map((entry, index) => `<button class="folder-picker-entry ${index === selectedIndex ? 'selected' : ''} ${entry.name === '..' ? 'folder-picker-parent' : ''}" data-folder-picker-index="${index}" data-folder-picker-path="${escapeHtml(entry.path)}" type="button"><span class="folder-picker-icon">${entry.name === '..' ? '↥' : '□'}</span><span>${escapeHtml(entry.name)}</span></button>`).join('') : '<p class="folder-picker-empty">Вложенных папок нет</p>'}
          </div>
        </div>
        <footer class="folder-picker-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
          <span><kbd>Enter</kbd> Select</span>
          <span><kbd>Backspace</kbd> Back</span>
          <span><kbd>Esc</kbd> Close</span>
          <button class="folder-picker-finder" id="folder-picker-finder" type="button" ${listing ? '' : 'disabled'}>Open in Finder</button>
        </footer>
      </section>
    </div>
  `;
}

function bindFolderPickerEvents(): void {
  if (!folderPicker) {
    document.onkeydown = null;
    return;
  }

  document
    .querySelector<HTMLDivElement>('[data-folder-picker-close]')
    ?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) {
        folderPicker = null;
        render();
      }
    });
  document
    .querySelector<HTMLButtonElement>('#folder-picker-back')
    ?.addEventListener('click', () => {
      const parentPath = folderPicker?.listing?.parentPath;
      if (parentPath) {
        void navigateFolderPicker(parentPath);
      }
    });
  document.querySelectorAll<HTMLButtonElement>('[data-folder-picker-path]').forEach((button) => {
    button.addEventListener('dblclick', () => {
      const path = button.dataset.folderPickerPath;
      if (path) {
        void navigateFolderPicker(path);
      }
    });
    button.addEventListener('click', () => {
      document
        .querySelectorAll('.folder-picker-entry.selected')
        .forEach((entry) => entry.classList.remove('selected'));
      button.classList.add('selected');
      if (folderPicker) {
        folderPicker.selectedIndex = Number(button.dataset.folderPickerIndex ?? '0');
      }
    });
  });
  document.querySelector<HTMLButtonElement>('#folder-picker-add')?.addEventListener('click', () => {
    void addFolderPickerSelection();
  });
  document
    .querySelector<HTMLButtonElement>('#folder-picker-finder')
    ?.addEventListener('click', () => {
      const path = folderPicker?.listing?.path;
      if (path) {
        void window.ytdlp.openFolder(path);
      }
    });
  document
    .querySelector<HTMLInputElement>('#folder-picker-path-input')
    ?.addEventListener('input', (event) => {
      const input = event.currentTarget as HTMLInputElement;
      if (folderPicker) {
        const cursorPosition = input.selectionStart ?? input.value.length;
        folderPicker.pathDraft = input.value;
        void refreshFolderSuggestions(input.value, cursorPosition);
      }
    });
  document
    .querySelectorAll<HTMLButtonElement>('[data-folder-picker-suggestion]')
    .forEach((button) => {
      button.addEventListener('click', () => {
        const path = button.dataset.folderPickerSuggestion;
        if (path) {
          void navigateFolderPicker(path);
        }
      });
    });
  document.onkeydown = (event) => {
    if (!folderPicker) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      folderPicker = null;
      render();
      return;
    }

    const isPathInput = event.target instanceof HTMLInputElement;
    if (
      !isPathInput &&
      event.key.length === 1 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      const input = document.querySelector<HTMLInputElement>('#folder-picker-path-input');
      if (input) {
        event.preventDefault();
        input.focus();
        const cursorPosition = input.value.length;
        input.setSelectionRange(cursorPosition, cursorPosition);
        input.setRangeText(event.key, cursorPosition, cursorPosition, 'end');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }

    if (event.key === 'Backspace' && !isPathInput && folderPicker.listing?.parentPath) {
      event.preventDefault();
      void navigateFolderPicker(folderPicker.listing.parentPath);
      return;
    }

    if (!isPathInput && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const entryCount = document.querySelectorAll<HTMLButtonElement>(
        '[data-folder-picker-path]'
      ).length;
      if (entryCount > 0) {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        folderPicker.selectedIndex =
          (folderPicker.selectedIndex + direction + entryCount) % entryCount;
        render();
      }
      return;
    }

    if (event.key === 'Tab' && isPathInput && folderPicker.suggestions[0]) {
      event.preventDefault();
      const suggestion = folderPicker.suggestions[0];
      const input = event.target as HTMLInputElement;
      folderPicker.pathDraft = `${suggestion.displayPath}/`;
      input.value = folderPicker.pathDraft;
      void refreshFolderSuggestions(folderPicker.pathDraft, folderPicker.pathDraft.length);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (isPathInput && folderPicker.suggestions[0]) {
        void navigateFolderPicker(folderPicker.suggestions[0].path);
        return;
      }
      const selectedEntry = document.querySelector<HTMLButtonElement>(
        `[data-folder-picker-index="${folderPicker.selectedIndex}"]`
      );
      if (selectedEntry?.dataset.folderPickerPath) {
        void navigateFolderPicker(selectedEntry.dataset.folderPickerPath);
      } else {
        void addFolderPickerSelection();
      }
    }
  };
}

async function refreshFolderSuggestions(inputPath: string, cursorPosition: number): Promise<void> {
  if (!folderPicker) {
    return;
  }

  const picker = folderPicker;
  const requestId = ++picker.suggestionRequestId;
  try {
    picker.suggestions = await window.ytdlp.suggestFolderDirectories(inputPath);
    picker.error = null;
  } catch {
    picker.suggestions = [];
    picker.error = null;
  }
  if (requestId !== picker.suggestionRequestId || folderPicker !== picker) {
    return;
  }
  render();
  const input = document.querySelector<HTMLInputElement>('#folder-picker-path-input');
  input?.focus();
  input?.setSelectionRange(cursorPosition, cursorPosition);
}

function refreshTextConfigState(): void {
  const textarea = document.querySelector<HTMLTextAreaElement>('#text-config-input');
  const saveButton = document.querySelector<HTMLButtonElement>('#save-text-config');
  const diffPreview = document.querySelector<HTMLElement>('#config-diff');

  if (!textarea || !saveButton || !diffPreview) {
    return;
  }

  const nextText = textarea.value.trim();
  const savedText = getSavedConfigText();
  const previousText = readConfigVersions().at(0)?.text ?? savedText;

  saveButton.disabled = pendingSettingsUpdates > 0 || nextText === savedText;
  diffPreview.textContent = buildConfigDiff(previousText, nextText);
}

function buildTextModeSettings(text: string): Partial<AppSettings> {
  return {
    inlineConfigText: text,
    downloadDirectlyToSelectedFolder: false,
    extractAudio: false,
    audioFormat: 'mp3',
    writeThumbnail: false,
    writeSubtitles: false,
    embedMetadata: false,
    sponsorBlock: false,
    outputTemplate: '',
    pathsTemp: '',
    format: '',
    formatSort: '',
    mergeOutputFormat: '',
    remuxVideo: '',
    recodeVideo: '',
    audioQuality: '',
    subtitlesLangs: '',
    convertSubtitles: '',
    proxy: '',
    socketTimeout: '',
    retries: '',
    fragmentRetries: '',
    concurrentFragments: 1,
    playlistStart: '',
    playlistEnd: '',
    maxDownloads: '',
    dateAfter: '',
    dateBefore: '',
    matchFilter: '',
    downloadArchive: '',
    cookiesFile: '',
    netrc: false,
    netrcLocation: '',
    username: '',
    extractorArgs: '',
    externalDownloader: '',
    externalDownloaderArgs: '',
    ffmpegLocation: '',
    postprocessorArgs: '',
    ignoreErrors: false,
    noWarnings: false,
    forceOverwrites: false,
    noOverwrites: false,
    continueDownload: false,
    noPart: false,
    restrictFilenames: false,
    windowsFilenames: false,
    writeDescription: false,
    writeInfoJson: false,
    writeComments: false,
    writeAutoSubtitles: false,
    embedSubtitles: false,
    embedThumbnail: false,
    splitChapters: false,
    removeChapters: '',
    sponsorBlockMark: '',
    rateLimit: '',
    cookiesFromBrowser: '',
    additionalOptions: ''
  };
}

async function saveTextConfig(): Promise<void> {
  if (pendingSettingsUpdates) return;
  const text = (
    textConfigDraft ??
    document.querySelector<HTMLTextAreaElement>('#text-config-input')?.value ??
    ''
  ).trim();

  if (
    textConfigDraft !== null &&
    draftBase !== effectiveConfigText &&
    !window.confirm(
      'Параметры изменились после начала редактирования. Заменить их текущим черновиком?'
    )
  )
    return;
  saveConfigVersion(text);
  await updateLocalSettings(buildTextModeSettings(text));
  cookiesSource = deriveCookiesSource(settings);
  localStorage.setItem(COOKIES_SOURCE_KEY, cookiesSource);
  textConfigDraft = null;
  settingsMessage = 'Текстовый config сохранен новой версией.';
  render();
}

async function clearHistory(): Promise<void> {
  queue = await window.ytdlp.clearHistory();
  selectedTaskId = null;
  render();
}

async function addDownload(): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('#url-input');
  if (!input) {
    return;
  }

  const url = input.value.trim();
  if (!url) {
    return;
  }

  try {
    await window.ytdlp.updateSettings(settings);
    const addedTask = await window.ytdlp.addDownload({
      url,
      optionsText: '',
      downloadDir: settings.downloadDir
    });

    filter = 'all';
    queueSearchQuery = '';
    revealTaskInTaskList(addedTask);
    selectedTaskId = null;
    addMessage = null;
    urlDraft = '';
    input.value = '';
    render();
    document.querySelector<HTMLInputElement>('#url-input')?.focus();
  } catch (error) {
    addMessage = error instanceof Error ? error.message : 'Не удалось добавить ссылку.';
    render();
    document.querySelector<HTMLInputElement>('#url-input')?.focus();
  }
}

async function retryDownload(taskId: string): Promise<void> {
  const task = await window.ytdlp.retryDownload(taskId);
  filter = 'all';
  queueSearchQuery = '';
  menuTask = null;
  revealTaskInTaskList(task);
  selectedTaskId = task.id;
  currentTab = 'queue';
  render();
}

/**
 * Подготавливает безопасный режим cookies и переводит пользователя к явному выбору браузера.
 * Cookies не копируются и не попадают в текстовую конфигурацию.
 */
async function applyHttp403CookiesRecommendation(taskId: string): Promise<void> {
  cookiesSource = 'browser';
  localStorage.setItem(COOKIES_SOURCE_KEY, cookiesSource);
  currentTab = 'settings';
  settingsMode = 'ui';
  settingsSearchQuery = 'cookies';
  settingsMessage = `Для повтора задачи ${taskId.slice(0, 8)} выбери браузер, где уже выполнен вход в сервис, затем нажми «Снова» у задачи.`;
  revealSettingsSection('cookies-source');

  try {
    await updateLocalSettings({ cookiesFile: '' });
  } catch (error) {
    settingsMessage =
      error instanceof Error ? error.message : 'Не удалось сохранить настройку cookies.';
    revealSettingsSection('cookies-source');
  }
}

/** Добавляет короткую паузу между запросами и повторяет задачу с сохранённой настройкой. */
async function applyHttp403ThrottleRecommendation(taskId: string): Promise<void> {
  const recommendedOption = '--sleep-requests 1';
  const additionalOptions = settings.additionalOptions.includes(recommendedOption)
    ? settings.additionalOptions
    : [settings.additionalOptions.trim(), recommendedOption].filter(Boolean).join(' ');

  await updateLocalSettings({ additionalOptions });
  settingsMessage =
    'Добавлена пауза 1 секунда между запросами. Повтор создаётся с этой настройкой.';
  await retryDownload(taskId);
}

/** Открывает настройку сети, не подставляя proxy или VPN без явного выбора пользователя. */
function openHttp403NetworkRecommendation(): void {
  currentTab = 'settings';
  settingsMode = 'ui';
  settingsSearchQuery = 'Proxy';
  settingsMessage =
    'Укажи только свой разрешённый proxy или оставь поле пустым, затем повтори задачу.';
  render();
}

/** Обновляет yt-dlp прямо с главной страницы с отображением прогресса. */
async function startYtdlpUpdateFromMain(): Promise<void> {
  if (ytdlpUpdateProgress.stage === 'updating' || isYtdlpUpdateInProgress) {
    return;
  }

  isYtdlpUpdateInProgress = true;
  ytdlpUpdateProgress = { stage: 'updating', percent: 0, message: null };
  render();

  try {
    if (settings.ytdlpPath) {
      ytdlpBinaryInfo = await window.ytdlp.updateYtdlpBinary();
    } else {
      const binaryInfo = await window.ytdlp.installYtdlpBinary(settings.ytdlpReleaseChannel);
      if (!binaryInfo.path) {
        throw new Error('После установки путь к yt-dlp не определён.');
      }
      await updateLocalSettings({ ytdlpPath: binaryInfo.path });
      ytdlpBinaryInfo = binaryInfo;
    }

    ytdlpLatestReleaseVersion = ytdlpBinaryInfo.version;
    ytdlpUpdateProgress = { stage: 'idle', percent: null, message: null };
    settingsMessage = `yt-dlp обновлён до версии ${ytdlpBinaryInfo.version || 'не определена'}.`;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Не удалось обновить yt-dlp.';
    ytdlpUpdateProgress = { stage: 'error', percent: null, message };
    settingsMessage = message;
  } finally {
    isYtdlpUpdateInProgress = false;
    render();
  }
}

/** Открывает секцию бинарника yt-dlp в настройках с опциональным сообщением. */
function openYtdlpBinarySettings(message: string | null): void {
  currentTab = 'settings';
  settingsMode = 'ui';
  settingsSearchQuery = 'Бинарник yt-dlp';
  settingsMessage = message;
  render();
  document.getElementById('settings-ytdlp-binary')?.scrollIntoView({ block: 'start' });
}

/** Открывает управление выбранным бинарником для обновления без изменения способа его установки. */
function openHttp403UpdateRecommendation(): void {
  openYtdlpBinarySettings('Выбери файл yt-dlp, обнови его и затем повтори задачу.');
}

/** Отменяет задачу через main-процесс и показывает её финальный статус в очереди. */
async function cancelDownload(taskId: string): Promise<void> {
  try {
    const task = await window.ytdlp.cancelDownload(taskId);
    // Отменённая задача неактивна: при включённом скрытии она исчезает из списка, выбирать её не нужно.
    if (!hideInactive) {
      selectedTaskId = task.id;
    }
    currentTab = 'queue';
    render();
  } catch (error) {
    addMessage = error instanceof Error ? error.message : 'Не удалось отменить задачу.';
    currentTab = 'queue';
    render();
  }
}

async function removeDownload(taskId: string): Promise<void> {
  try {
    queue = await window.ytdlp.removeDownload(taskId);
    if (selectedTaskId === taskId) {
      selectedTaskId = null;
    }
    render();
  } catch (error) {
    addMessage = error instanceof Error ? error.message : 'Не удалось удалить задачу.';
    currentTab = 'queue';
    render();
  }
}

/**
 * Применяет фоновое обновление очереди, сохраняя открытый лог пользователя.
 * Выбор закрывается только когда задача больше недоступна в текущем фильтре.
 */
function applyQueueUpdate(update: DownloadUpdate): void {
  queue = update.queue;
  if (selectedTaskId && !getVisibleQueue().some((task) => task.id === selectedTaskId)) {
    selectedTaskId = null;
  }
  refreshViewAfterQueueUpdate();
}

window.addEventListener('keydown', (event) => {
  if (folderPicker || isConfigModalOpen || isInstallUpdateModalOpen) {
    return;
  }

  const isFindShortcut =
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    (event.code === 'KeyF' || event.key.toLowerCase() === 'f');
  if (!isFindShortcut) {
    return;
  }

  if (currentTab === 'queue') {
    const searchInput = document.querySelector<HTMLInputElement>('#queue-search');
    if (searchInput) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    return;
  }

  if (currentTab === 'settings') {
    if (settingsMode !== 'ui') {
      settingsMode = 'ui';
      render();
    }
    const settingsSearch = document.querySelector<HTMLInputElement>('#settings-search');
    if (settingsSearch) {
      event.preventDefault();
      settingsSearch.focus();
      settingsSearch.select();
    }
  }
});

window.ytdlp.onQueueUpdate((update) => {
  applyQueueUpdate(update);
});

window.ytdlp.onApplicationUpdate((update) => {
  applicationUpdate = update;
  render();
});

window.ytdlp.onYtdlpUpdateProgress((progress) => {
  ytdlpUpdateProgress = progress;
  render();
});

applyTheme();
render();

async function initializeApp(): Promise<void> {
  try {
    const mainSettings = await window.ytdlp.getSettings();
    settings = {
      ...settings,
      ...mainSettings
    };
    if (!localStorage.getItem(COOKIES_SOURCE_KEY)) {
      cookiesSource = deriveCookiesSource(settings);
    }
    [effectiveOptionsPreview, effectiveConfigText] = await Promise.all([
      window.ytdlp.getEffectiveOptionsPreview(),
      window.ytdlp.getEffectiveConfigText()
    ]);
    await refreshYtdlpBinaryInfo();
    queue = await window.ytdlp.getQueue();
    applicationUpdate = await window.ytdlp.getApplicationUpdate();
    agentApiStatus = await window.ytdlp.getAgentApiStatus();
  } catch (error) {
    startupError =
      error instanceof Error ? error.message : 'Не удалось получить очередь скачивания.';
  }

  render();
  void checkYtdlpLatestReleaseInBackground();
}

void initializeApp();
