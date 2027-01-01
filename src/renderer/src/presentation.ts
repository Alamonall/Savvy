import type { DownloadTask } from '../../shared/types';
/** Принимает только одну веб-ссылку, оставляя прочий текст штатному обработчику вставки. */
export function pastedUrl(value?: string): string | null {
  const text = value?.trim();
  return text && /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? text : null;
}
interface TaskPresentation {
  site: string;
  thumbnail: string | null;
  speed?: string;
  size?: string;
  extension?: string;
}
/** Размер относится к последнему потоку yt-dlp, а не к файлу после объединения. */
export function taskPresentation(task: Pick<DownloadTask, 'url' | 'log'>): TaskPresentation {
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
  let extension: string | undefined;
  for (let i = task.log.length - 1; i >= 0; i--) {
    const line = task.log[i];
    if (!progress && line.includes('[download]') && line.includes('%')) progress = line;
    if (/Destination:|Merging formats into|has already been downloaded/.test(line)) {
      extension = line
        .match(
          /\.(mp4|webm|mov|mkv|mp3|m4a|opus|aac|flac|wav)"?(?: has already been downloaded)?$/i
        )?.[1]
        ?.toUpperCase();
      if (extension) break;
    }
  }
  const speed = progress?.match(/\bat\s+([\d.]+\s*[KMGT]?i?B\/s)/i)?.[1];
  const size = progress?.match(/\bof\s+~?\s*([\d.]+\s*[KMGT]?i?B)/i)?.[1];
  return { site, thumbnail, speed, size, extension };
}
