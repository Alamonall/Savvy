import type { DownloadTask } from './types';

type TaskLog = Pick<DownloadTask, 'log' | 'mediaExtension'>;

function mediaExtension(line: string): string | undefined {
  if (!/Destination:|Merging formats into|has already been downloaded/.test(line)) return undefined;
  return line
    .match(
      /\.(mp4|webm|mov|mkv|mp3|m4a|opus|aac|flac|wav)"?(?: has already been downloaded)?$/i
    )?.[1]
    ?.toUpperCase();
}

/** Строка Destination может покинуть ограниченный лог задолго до завершения загрузки. */
export function appendTaskLog(task: TaskLog, lines: string[]): void {
  for (const line of lines) {
    const extension = mediaExtension(line);
    if (extension) task.mediaExtension = extension;
  }
  task.log.push(...lines);
  task.log = task.log.slice(-300);
}

interface TaskPresentation {
  site: string;
  thumbnail: string | null;
  speed?: string;
  size?: string;
  extension?: string;
}
/** Размер относится к последнему потоку yt-dlp, а не к файлу после объединения. */
export function taskPresentation(task: TaskLog & Pick<DownloadTask, 'url'>): TaskPresentation {
  const url = URL.canParse(task.url) ? new URL(task.url) : null;
  const site = url?.hostname.replace(/^www\./, '') || 'Источник';
  const id =
    site === 'youtu.be'
      ? url?.pathname.split('/')[1]
      : /^(?:(?:m|music)\.)?youtube(?:-nocookie)?\.com$/.test(site)
        ? (url?.searchParams.get('v') ??
          url?.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1])
        : null;
  const thumbnail =
    id && /^[\w-]{11}$/.test(id) ? 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' : null;
  let progress: string | undefined;
  let extension = task.mediaExtension;
  for (let i = task.log.length - 1; i >= 0; i--) {
    const line = task.log[i];
    if (!progress && line.includes('[download]') && line.includes('%')) progress = line;
    extension ??= mediaExtension(line);
    if (extension && progress) break;
  }
  const speed = progress?.match(/\bat\s+([\d.]+\s*[KMGT]?i?B\/s)/i)?.[1];
  const size = progress?.match(/\bof\s+~?\s*([\d.]+\s*[KMGT]?i?B)/i)?.[1];
  return { site, thumbnail, speed, size, extension };
}
